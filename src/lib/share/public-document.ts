import { getDb } from "@/db";
import { getClient } from "@/lib/clients/repo";
import { addDays, formatIsoDate, todayIst } from "@/lib/dates";
import { creditNoteContentSchema, invoiceContentSchema, quotationContentSchema } from "@/lib/documents/schemas";
import { displayStatus, invoiceDisplayStatus, type DisplayStatus } from "@/lib/documents/status";
import { stateCodeOf, stateName } from "@/lib/gst/states";
import { rupeesInWords, toPlainDecimal } from "@/lib/money";
import { getBusinessProfile } from "@/lib/business/profile";
import { hasRecentPendingClaim } from "@/lib/payments/claims";
import { gatewayAcceptsPayments } from "@/lib/payments/gateway";
import { upiPayLink, upiQrDataUri, upiQrPng } from "@/lib/payments/upi";
import { listPayments } from "@/lib/payments/repo";
import { creditedOn } from "@/lib/payments/settle";
import { acceptedBlock } from "./accepted-block";
import { einvoicePdfBlock } from "@/lib/einvoice/pdf";
import { listResponses } from "./respond";
import { loadSeller, sellerDetails } from "@/lib/pdf/seller-data";
import type { QuotationPdfData } from "@/lib/pdf/quotation-pdf";
import { computeQuoteForm } from "@/lib/quotation/compute-form";
import { foreignLines } from "@/lib/quotation/fx-text";
import type { SharedDocument } from "./repo";

export interface PublicDocument {
  /** Everything the PDF needs; the web page shows the same figures from the same object. */
  pdf: QuotationPdfData;
  kind: "quotation" | "invoice" | "credit_note";
  status: DisplayStatus;
  /** Invoices: what is still owed, in minor units. */
  balanceMinor: bigint | null;
  /** "Valid until" (quotation) or "Due date" (invoice); null when none. */
  secondDate: { label: string; value: string } | null;
  /** Quotations only: whether the client can accept or decline it here, and any answer already given. */
  /** Unpaid INR invoices whose owner saved a UPI ID: the address, the upi:// link for phones and the same link as a QR image. */
  upi?: { id: string; link: string; qr: string };
  /** Sent invoices with money owed: lets the client say they paid. `waiting` is true while an earlier notice has not been dealt with. */
  /** The owner connected their own Razorpay and this is an unpaid INR invoice: show "Pay now". The amount is worked out on the server when pressed. */
  payNow?: boolean;
  paidNotice?: { balanceInput: string; today: string; waiting: boolean };
  respond?: {
    /** Sent, and not past its valid-until date. */
    open: boolean;
    expired: boolean;
    answer: { action: "accepted" | "declined"; name: string; at: string } | null;
  };
}

/**
 * Builds a shared document from what is SAVED. Nothing comes from the browser and nothing is recalculated by hand:
 * the lines and totals are produced by the same money engine as the owner's own PDF.
 * Null when the saved content cannot be read or calculated (the page then says the document is unavailable).
 */
export async function loadPublicDocument(shared: SharedDocument): Promise<PublicDocument | null> {
  const db = getDb();
  const { document: doc, workspaceId } = shared;
  if (doc.type === "proposal") return null; // proposals have their own loader: loadPublicProposal
  const schemaFor = doc.type === "invoice" ? invoiceContentSchema : doc.type === "credit_note" ? creditNoteContentSchema : quotationContentSchema;
  const parsed = schemaFor.safeParse(doc.content);
  if (!parsed.success) return null;
  const c = parsed.data as Record<string, unknown> & { form: ReturnType<typeof quotationContentSchema.parse>["form"]; title: string; notes: string; clientName: string };
  const outcome = computeQuoteForm(c.form);
  if (!outcome.ok || !doc.currency) return null;

  const seller = await loadSeller(workspaceId, undefined);
  if (!seller) return null;
  const saved = doc.clientId ? await getClient(db, workspaceId, doc.clientId) : null;
  const isInvoice = doc.type === "invoice";
  const isCredit = doc.type === "credit_note";

  const created = todayIst(doc.createdAt);
  const issueIso = (c.issueDate as string | undefined) ?? created;
  const second = isInvoice ? (c.dueDate as string | null | undefined) : isCredit ? null : (c.validUntil as string | null | undefined);
  const secondIso = second === undefined ? addDays(issueIso, isInvoice ? 15 : 30) : second;

  const payments = isInvoice ? await listPayments(db, workspaceId, doc.id) : [];
  const paid = payments.reduce((sum, r) => sum + r.amountMinor, 0n);
  const credited = isInvoice ? await creditedOn(db, workspaceId, doc.id) : 0n;
  const total = outcome.result.total;
  const today = todayIst();
  const status = isInvoice
    ? invoiceDisplayStatus(doc.status, secondIso, today, { paid, credited, total })
    : displayStatus(doc.status, secondIso, today);

  const amounts = new Map(outcome.result.lines.map((l) => [l.id, l.amount]));
  const accepted = await acceptedBlock(db, workspaceId, doc);
  const einvoice = isInvoice || doc.type === "credit_note" ? await einvoicePdfBlock(db, workspaceId, doc.id) : undefined;
  const pdf: QuotationPdfData = {
    einvoice,
    seller,
    clientName: c.clientName,
    clientDetails: saved ? sellerDetails({ ...saved, website: null }) : [],
    title: c.title,
    notes: c.notes,
    currency: c.form.currency,
    number: doc.number ?? undefined,
    issueDate: formatIsoDate(issueIso),
    validUntil: secondIso ? formatIsoDate(secondIso) : undefined,
    kind: doc.type,
    docLabel: isCredit ? "Credit note" : isInvoice ? (seller.gstin && c.form.taxKind !== "none" ? "Tax invoice" : "Invoice") : "Quotation",
    reference: isInvoice || isCredit ? ((c.reference as string | undefined)?.trim() || undefined) : undefined,
    placeOfSupply: (isInvoice || isCredit) && saved?.gstin && stateCodeOf(saved.gstin) ? `${stateName(stateCodeOf(saved.gstin)!)} (${stateCodeOf(saved.gstin)})` : undefined,
    lines: outcome.input.lines.map((l, i) => ({
      description: c.form.lines[i].description,
      hsn: (c.form.lines[i].hsn ?? "").trim() || undefined,
      unit: (c.form.lines[i].unit ?? "").trim() || undefined,
      rateBps: l.rateBps ?? (outcome.input.tax.kind === "gst_intra" || outcome.input.tax.kind === "gst_inter" ? outcome.input.tax.rateBps : undefined),
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      amount: amounts.get(l.id) ?? 0n,
    })),
    amountInWords: (isInvoice || isCredit) && c.form.currency === "INR" ? rupeesInWords(total) : undefined,
    ...foreignLines(c.form, total),
    creditedMinor: credited,
    paidMinor: paid,
    perLineRates: outcome.input.lines.some((l) => l.rateBps !== undefined),
    accepted,
    result: outcome.result,
  };
  let respond: PublicDocument["respond"];
  if (doc.type === "quotation") {
    const expired = secondIso !== null && secondIso < today;
    const last = doc.status === "accepted" || doc.status === "rejected" ? (await listResponses(db, workspaceId, doc.id, 1))[0] : undefined;
    respond = {
      open: doc.status === "sent" && !expired,
      expired: doc.status === "sent" && expired,
      answer: last ? { action: last.action, name: last.responderName, at: formatIsoDate(todayIst(last.createdAt)) } : null,
    };
  }
  // "Pay by UPI": only an unpaid INR invoice whose owner saved a UPI ID. The amount is the saved balance, from the same
  // figures as the page. QuoteCraft cannot see a UPI payment: the owner records it themselves.
  let upi: PublicDocument["upi"];
  const balance = total - paid - credited;
  if (isInvoice && doc.status === "sent" && balance > 0n && c.form.currency === "INR") {
    const upiId = (await getBusinessProfile(db, workspaceId)).upiId;
    if (upiId) {
      const link = upiPayLink({ upiId, payeeName: seller.name, amountMinor: balance, note: doc.number ? `Invoice ${doc.number}` : "Invoice" });
      upi = { id: upiId, link, qr: await upiQrDataUri(link) };
      // The printed/attached PDF carries the same code, with the amount it was made for.
      pdf.upiPay = { png: await upiQrPng(link), upiId, amountMinor: balance, asOf: formatIsoDate(today) };
    }
  }
  const payNow = isInvoice && doc.status === "sent" && balance > 0n && c.form.currency === "INR" && (await gatewayAcceptsPayments(db, workspaceId)) ? true : undefined;
  let paidNotice: PublicDocument["paidNotice"];
  if (isInvoice && doc.status === "sent" && balance > 0n) {
    paidNotice = { balanceInput: toPlainDecimal(balance, c.form.currency), today, waiting: await hasRecentPendingClaim(db, workspaceId, doc.id) };
  }
  return {
    pdf,
    kind: doc.type,
    status,
    respond,
    upi,
    payNow,
    paidNotice,
    balanceMinor: isInvoice ? total - paid - credited : null,
    secondDate: secondIso ? { label: isInvoice ? "Due date" : "Valid until", value: formatIsoDate(secondIso) } : null,
  };
}
