import { createHash } from "node:crypto";
import { financialYearStart } from "@/lib/dates";

export type EinvoiceKind = "invoice" | "credit_note";

/** The portal's document type codes. We have no debit notes, so only these two. */
export const docTypeCode = (kind: EinvoiceKind): "INV" | "CRN" => (kind === "invoice" ? "INV" : "CRN");

/** "2026-27": the financial year (1 April to 31 March) an invoice date falls in, as the portal writes it. */
export function einvoiceFinancialYear(isoDate: string): string {
  const start = financialYearStart(isoDate);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * The IRN is the SHA-256 hash (64 hex characters) of the seller's GSTIN, the financial year, the document type and the document number,
 * written one after another with nothing between them. The portal's own documentation gives the example
 * "01AAAAA9999A19N" + "2019-20" + "INV" + "ABC01234". That makes a pasted IRN checkable here without the portal.
 */
export function computeIrn(sellerGstin: string, financialYear: string, typ: "INV" | "CRN", documentNumber: string): string {
  return createHash("sha256").update(`${sellerGstin}${financialYear}${typ}${documentNumber}`).digest("hex");
}

export const IRN_SHAPE = /^[0-9a-f]{64}$/;
