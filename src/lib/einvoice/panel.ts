import type { AppDb } from "@/db";
import type { EinvoicePanelState } from "@/components/einvoice/einvoice-panel";
import { todayIst } from "@/lib/dates";
import { buildEinvoice } from "./build";
import { CANCEL_WINDOW_MS, REPORT_WARN_DAYS, getEinvoiceEnabled, getEinvoiceRecord, loadEinvoiceInput } from "./record";

const stamp = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

/**
 * What the e-invoice section of an invoice or credit note shows. Null when it should not appear at all:
 * the tools are switched off, the document is a draft, or it was cancelled without ever having an IRN.
 * A sale to a client with no GSTIN gets a short "not needed" note instead of a list of problems.
 */
export async function einvoicePanelState(db: AppDb, workspaceId: string, documentId: string, canRecord: boolean, now: Date = new Date()): Promise<{ state: EinvoicePanelState; notApplicable: string | null } | null> {
  if (!(await getEinvoiceEnabled(db, workspaceId))) return null;
  const loaded = await loadEinvoiceInput(db, workspaceId, documentId);
  if (!loaded) return null;
  const rec = await getEinvoiceRecord(db, workspaceId, documentId);
  if (!rec && (loaded.status === "draft" || loaded.status === "void")) return null;
  const word = loaded.kind === "invoice" ? "invoice" : "credit note";

  if (!rec && !loaded.input.buyer.gstin) {
    return { state: { documentId, word, problems: [], record: null, lateWarning: null, canRecord }, notApplicable: "No IRN is needed for this document: the client has no GSTIN. E-invoices are only for sales to a business with a GSTIN." };
  }

  const built = rec ? null : buildEinvoice(loaded.input);
  const today = todayIst(now);
  const age = Math.round(dayNumber(today) - dayNumber(loaded.input.issueDate));
  const lateWarning = !rec && built && built.problems.length === 0 && age > REPORT_WARN_DAYS
    ? `This ${word} is dated ${age} days ago. Businesses with a turnover of ₹10 crore or more must report it to the portal within 30 days of its date.`
    : null;

  return {
    notApplicable: null,
    state: {
      documentId,
      word,
      problems: built?.problems ?? [],
      lateWarning,
      canRecord,
      record: rec
        ? {
            status: rec.status,
            irn: rec.irn,
            ackNo: rec.ackNo,
            ackDateLabel: `${stamp.format(rec.ackDate)} IST`,
            cancelledLabel: rec.cancelledAt ? `${stamp.format(rec.cancelledAt)} IST` : null,
            canCancel: rec.status === "registered" && now.getTime() - rec.ackDate.getTime() <= CANCEL_WINDOW_MS,
          }
        : null,
    },
  };
}
