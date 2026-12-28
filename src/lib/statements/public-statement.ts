import { getDb } from "@/db";
import { getClient } from "@/lib/clients/repo";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { loadSeller, sellerDetails } from "@/lib/pdf/seller-data";
import type { StatementPdfData } from "@/lib/pdf/statement-pdf";
import type { SharedStatement } from "./share";
import { clientStatement, type Statement } from "./statement";

const KIND = { invoice: "Invoice", credit_note: "Credit note", payment: "Payment" } as const;

export interface PublicStatement {
  /** Everything the PDF needs; the web page shows the same figures from the same object. */
  pdf: StatementPdfData;
  statement: Statement;
}

/**
 * Builds a shared statement from what is SAVED, for the period fixed when the link was made. Nothing comes from the
 * browser and nothing is recalculated by hand: the same statement code as the owner's own page and PDF.
 * Null when the client or the business profile no longer exists.
 */
export async function loadPublicStatement(shared: SharedStatement): Promise<PublicStatement | null> {
  const db = getDb();
  const client = await getClient(db, shared.workspaceId, shared.clientId);
  if (!client) return null;
  const seller = await loadSeller(shared.workspaceId, undefined);
  if (!seller) return null;
  const statement = await clientStatement(db, shared.workspaceId, shared.clientId, shared.currency, shared.from, shared.to);
  return {
    statement,
    pdf: {
      seller,
      clientName: client.name,
      clientDetails: sellerDetails({ ...client, website: null }),
      statement,
      fromLabel: formatIsoDate(shared.from),
      toLabel: formatIsoDate(shared.to),
      generatedLabel: formatIsoDate(todayIst()),
      lines: statement.entries.map((e) => ({ dateLabel: formatIsoDate(e.date), ref: e.ref, detail: e.detail, kindLabel: KIND[e.kind], debit: e.debit, credit: e.credit, balance: e.balance })),
      outstanding: statement.outstanding.map((o) => ({ number: o.number, issueLabel: formatIsoDate(o.issueDate), dueLabel: o.dueDate ? formatIsoDate(o.dueDate) : "No due date", daysOverdue: o.daysOverdue, balance: o.balance })),
    },
  };
}
