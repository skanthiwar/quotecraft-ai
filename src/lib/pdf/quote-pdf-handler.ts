import { renderToBuffer } from "@react-pdf/renderer";
import { z } from "zod";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { getDb } from "@/db";
import { getClient } from "@/lib/clients/repo";
import { addDays, formatIsoDate, isValidIsoDate, todayIst } from "@/lib/dates";
import { listPayments } from "@/lib/payments/repo";
import { creditedOn } from "@/lib/payments/settle";
import { stateCodeOf, stateName } from "@/lib/gst/states";
import { getDocument } from "@/lib/documents/repo";
import { quoteFormSchema } from "@/lib/documents/schemas";
import { MoneyError, rupeesInWords } from "@/lib/money";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { loadSeller, sellerDetails } from "@/lib/pdf/seller-data";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";
import { einvoicePdfBlock } from "@/lib/einvoice/pdf";
import { computeQuoteForm } from "@/lib/quotation/compute-form";
import { acceptedBlock } from "@/lib/share/accepted-block";
import { foreignLines } from "@/lib/quotation/fx-text";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";

const text = (max: number) => z.string().max(max);

export type QuoteKind = "quotation" | "invoice" | "credit_note";

const bodySchema = z.object({
  // Optional: the saved business profile wins. This is only a fallback for users who have none yet.
  businessName: text(120).trim().optional(),
  // When the quotation is saved, its number is read from the database (never from the browser).
  documentId: z.uuid().nullable().optional(),
  issueDate: z.string().refine(isValidIsoDate).optional(),
  validUntil: z.string().refine(isValidIsoDate).nullable().optional(),
  // Invoices: payment due date and an optional reference (a quotation number, a client's PO number).
  dueDate: z.string().refine(isValidIsoDate).nullable().optional(),
  reference: text(60).optional(),
  clientId: z.uuid().nullable().optional(),
  clientName: text(120).trim().min(1, "Client name is required"),
  title: text(160),
  notes: text(2000),
  form: quoteFormSchema,
});

function fileName(kind: QuoteKind, clientName: string, number?: string | null) {
  const safe = (number ?? clientName).replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client";
  return `${kind}-${safe}.pdf`;
}

/**
 * Builds the PDF of a quotation or an invoice. Requires a signed-in user, and is limited per user
 * (see lib/rate-limit.ts). The server recomputes every figure; nothing from the browser's own totals is used.
 */
export async function handleQuotePdf(request: Request, kind: QuoteKind) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "pdf");
  if (limited) return limited;

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Something in the form is not valid. Please check your entries and try again.", details: parsed.error.flatten() }, { status: 400 });
  }
  const { businessName, documentId, issueDate: issueIso = todayIst(), clientId, clientName, title, notes, form, reference } = parsed.data;
  const isInvoice = kind === "invoice";
  const isCredit = kind === "credit_note";
  // The second date: valid-until (quotation) or due date (invoice).
  // undefined = older client without the field: default (30 days for a quotation, 15 for an invoice). null = none.
  const dateIso = isInvoice ? parsed.data.dueDate : parsed.data.validUntil;
  // A credit note has no second date.
  const validUntilIso = isCredit ? null : dateIso === undefined ? addDays(issueIso, isInvoice ? 15 : 30) : dateIso;
  if (validUntilIso && validUntilIso < issueIso) {
    return Response.json({ error: isInvoice ? "The due date cannot be before the invoice date" : "“Valid until” cannot be before the issue date" }, { status: 422 });
  }

  const seller = await loadSeller(session.workspaceId, businessName);
  if (!seller) {
    return Response.json({ error: "Add your business name in Settings (or in the form) first." }, { status: 422 });
  }

  // Saved-client details come from the database, and only for a client in THIS workspace.
  const saved = clientId ? await getClient(getDb(), session.workspaceId, clientId) : null;
  const clientDetails = saved ? sellerDetails({ ...saved, website: null }) : [];

  const payments = documentId && kind === "invoice" ? await listPayments(getDb(), session.workspaceId, documentId) : [];
  const credited = documentId && kind === "invoice" ? await creditedOn(getDb(), session.workspaceId, documentId) : 0n;
  const savedDoc = documentId ? await getDocument(getDb(), session.workspaceId, documentId, kind) : null;

  // The server recomputes every figure. Nothing from the browser's own
  // totals is trusted or even accepted.
  const outcome = computeQuoteForm(form);
  if (!outcome.ok) {
    return Response.json({ error: "Some amounts are not valid. Please check the highlighted fields.", details: outcome.errors }, { status: 422 });
  }

  try {
    registerPdfFonts();
    const amounts = new Map(outcome.result.lines.map((l) => [l.id, l.amount]));
    const buffer = await renderToBuffer(
      QuotationPdf({
        data: {
          seller,
          clientName,
          clientDetails,
          title,
          notes,
          currency: form.currency,
          number: savedDoc?.number ?? undefined,
          issueDate: formatIsoDate(issueIso),
          validUntil: validUntilIso ? formatIsoDate(validUntilIso) : undefined,
          kind,
          docLabel: isCredit ? "Credit note" : isInvoice ? (seller.gstin && form.taxKind !== "none" ? "Tax invoice" : "Invoice") : "Quotation",
          reference: isInvoice || isCredit ? reference?.trim() || undefined : undefined,
          placeOfSupply: (isInvoice || isCredit) && saved?.gstin && stateCodeOf(saved.gstin) ? `${stateName(stateCodeOf(saved.gstin)!)} (${stateCodeOf(saved.gstin)})` : undefined,
          lines: outcome.input.lines.map((l, i) => ({
            description: form.lines[i].description,
            hsn: (form.lines[i].hsn ?? "").trim() || undefined,
            unit: (form.lines[i].unit ?? "").trim() || undefined,
            rateBps: l.rateBps ?? (outcome.input.tax.kind === "gst_intra" || outcome.input.tax.kind === "gst_inter" ? outcome.input.tax.rateBps : undefined),
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            amount: amounts.get(l.id) ?? 0n,
          })),
          amountInWords: (isInvoice || isCredit) && form.currency === "INR" ? rupeesInWords(outcome.result.total) : undefined,
          ...foreignLines(form, outcome.result.total),
          creditedMinor: credited,
          paidMinor: payments.reduce((sum, r) => sum + r.amountMinor, 0n),
          perLineRates: outcome.input.lines.some((l) => l.rateBps !== undefined),
          accepted: savedDoc ? await acceptedBlock(getDb(), session.workspaceId, savedDoc) : undefined,
          einvoice: savedDoc && kind !== "quotation" ? await einvoicePdfBlock(getDb(), session.workspaceId, savedDoc.id) : undefined,
          result: outcome.result,
        },
      }),
    );

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName(kind, clientName, savedDoc?.number)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("PDF generation failed", e instanceof MoneyError ? e.message : e);
    return Response.json({ error: "We could not create the PDF just now. Please try again." }, { status: 500 });
  }
}
