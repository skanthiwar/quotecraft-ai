import type { AppDb } from "@/db";
import { getClient } from "@/lib/clients/repo";
import { formatIsoDate } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { rupeesInWords } from "@/lib/money";
import { loadSeller, sellerDetails } from "@/lib/pdf/seller-data";
import type { ReceiptPdfData } from "@/lib/pdf/receipt-pdf";
import { balanceMinor, getPayment, listPayments } from "./repo";
import { paymentMethodLabels } from "./schemas";

export type ReceiptLoad = { ok: true; data: ReceiptPdfData; status: string } | { ok: false; reason: "not_found" | "no_business" };

/**
 * Everything on one payment's receipt, read from SAVED records only (nothing from the browser). Shared by the receipt
 * PDF download and the receipt email, so the two can never show different figures. The balance is as it stood right
 * after THIS payment: payments up to and including it, in the order received.
 */
export async function loadReceiptData(db: AppDb, workspaceId: string, invoiceId: string, paymentId: string): Promise<ReceiptLoad> {
  const [doc, payment, all] = await Promise.all([getDocument(db, workspaceId, invoiceId, "invoice"), getPayment(db, workspaceId, invoiceId, paymentId), listPayments(db, workspaceId, invoiceId)]);
  if (!doc || !payment || !doc.currency || doc.totalMinor === null) return { ok: false, reason: "not_found" };
  const seller = await loadSeller(workspaceId, undefined);
  if (!seller) return { ok: false, reason: "no_business" };
  const client = doc.clientId ? await getClient(db, workspaceId, doc.clientId) : null;
  const upTo = all.slice(0, all.findIndex((r) => r.id === payment.id) + 1).reduce((sum, r) => sum + r.amountMinor, 0n);
  return {
    ok: true,
    status: doc.status,
    data: {
      seller,
      clientName: doc.clientName,
      clientDetails: client ? sellerDetails({ ...client, website: null }) : [],
      receiptNumber: payment.receiptNumber,
      paidOn: formatIsoDate(payment.paidOn),
      methodLabel: paymentMethodLabels[payment.method],
      note: payment.note || undefined,
      currency: doc.currency,
      amount: payment.amountMinor,
      amountInWords: doc.currency === "INR" ? rupeesInWords(payment.amountMinor) : undefined,
      invoiceNumber: doc.number,
      invoiceTotal: doc.totalMinor,
      balanceAfter: balanceMinor(doc.totalMinor, upTo),
    },
  };
}
