import QRCode from "qrcode";
import type { AppDb } from "@/db";
import type { QuotationPdfData } from "@/lib/pdf/quotation-pdf";
import { getEinvoiceRecord } from "./record";

const stamp = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * The IRN, acknowledgement and QR code printed on the PDF of an invoice or credit note, once the portal's answer is recorded.
 * Only a live IRN prints: a cancelled one must never appear on a document. The QR code is the portal's own signed text, drawn as it was given.
 * RULE: workspace-scoped.
 */
export async function einvoicePdfBlock(db: AppDb, workspaceId: string, documentId: string): Promise<QuotationPdfData["einvoice"]> {
  const rec = await getEinvoiceRecord(db, workspaceId, documentId);
  if (!rec || rec.status !== "registered") return undefined;
  const png = await QRCode.toBuffer(rec.signedQr, { type: "png", margin: 1, width: 640, errorCorrectionLevel: "L" });
  return { png, irn: rec.irn, ackNo: rec.ackNo, ackDate: `${stamp.format(rec.ackDate)} IST` };
}
