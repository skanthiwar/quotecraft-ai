import type { AppDb } from "@/db";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { QuotationPdfData } from "@/lib/pdf/quotation-pdf";
import { listResponses } from "./respond";

/**
 * The "Accepted by ..." record printed on a quotation's PDF once the client has accepted it online. Built only from the
 * SAVED answer (never from the browser), and only while the quotation is still Accepted: a declined, reopened or
 * never-answered quotation prints exactly as before. If the quotation was edited after the answer, the block says so
 * and shows the total the client actually accepted.
 */
export async function acceptedBlock(db: AppDb, workspaceId: string, doc: { id: string; type: string; status: string; updatedAt: Date }): Promise<QuotationPdfData["accepted"]> {
  if (doc.type !== "quotation" || doc.status !== "accepted") return undefined;
  const [last] = await listResponses(db, workspaceId, doc.id, 1);
  if (!last || last.action !== "accepted") return undefined;
  return {
    name: last.responderName,
    date: formatIsoDate(todayIst(last.createdAt)),
    total: last.totalMinor !== null && last.currency ? formatMoney(last.totalMinor, last.currency) : undefined,
    editedAfter: doc.updatedAt.getTime() > last.documentUpdatedAt.getTime() + 1000,
  };
}
