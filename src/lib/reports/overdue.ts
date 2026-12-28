import { and, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";

const { documents: d } = schema;

export interface UnpaidInvoice {
  id: string;
  number: string;
  clientName: string;
  issueDate: string | null;
  dueDate: string | null;
  /** Whole days past the due date; 0 when not late (or no due date). */
  daysOverdue: number;
  overdue: boolean;
  /** Whole days until it is due (only when not yet late and a due date exists), else null. */
  dueInDays: number | null;
  totalMinor: bigint;
  /** Total less payments received and issued credit notes. Always above zero in this list. */
  balanceMinor: bigint;
  /** When the last payment reminder was accepted by the email service, or null. */
  lastReminderAt: Date | null;
}

export interface CurrencyBucket {
  currency: string;
  rows: UnpaidInvoice[];
  /** Everything still owed in this currency. */
  outstanding: bigint;
  /** The part of it that is past its due date. */
  overdue: bigint;
  overdueCount: number;
}

export interface UnpaidReport {
  today: string;
  /** One bucket per currency: amounts in different currencies are never added together. */
  currencies: CurrencyBucket[];
  totalCount: number;
  overdueCount: number;
}

const toDay = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
const isIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * Every invoice marked Sent that still has money owed, worked out from what is SAVED (payments and issued credit
 * notes included), grouped by currency and ordered with the most overdue first. Drafts, cancelled and Paid invoices
 * are not here. An invoice with no due date is listed but never counted as overdue. RULE: workspace-scoped.
 */
export async function unpaidInvoices(db: AppDb, workspaceId: string, today: string): Promise<UnpaidReport> {
  const rows = await db
    .select({
      id: d.id,
      number: d.number,
      clientName: d.clientName,
      currency: d.currency,
      totalMinor: d.totalMinor,
      issueDate: sql<string | null>`${d.content}->>'issueDate'`,
      dueDate: sql<string | null>`${d.content}->>'dueDate'`,
      paidMinor: sql<string>`(select coalesce(sum(payments.amount_minor), 0) from payments where payments.document_id = documents.id)`,
      creditedMinor: sql<string>`(select coalesce(sum(cn.total_minor), 0) from documents cn where cn.type = 'credit_note' and cn.status = 'sent' and cn.workspace_id = documents.workspace_id and cn.content->>'invoiceId' = documents.id::text)`,
      lastReminderAt: sql<Date | null>`(select max(document_emails.created_at) from document_emails where document_emails.document_id = documents.id and document_emails.workspace_id = documents.workspace_id and document_emails.kind = 'reminder' and document_emails.status = 'sent')`,
    })
    .from(d)
    .where(and(eq(d.workspaceId, workspaceId), eq(d.type, "invoice"), eq(d.status, "sent")));

  const byCurrency = new Map<string, CurrencyBucket>();
  let totalCount = 0;
  let overdueCount = 0;
  for (const r of rows) {
    if (r.totalMinor === null || !r.currency) continue;
    const balance = r.totalMinor - BigInt(r.paidMinor) - BigInt(r.creditedMinor);
    if (balance <= 0n) continue;
    const due = isIso(r.dueDate) ? r.dueDate : null;
    const late = due !== null && due < today;
    const diff = due ? toDay(today) - toDay(due) : 0;
    const row: UnpaidInvoice = {
      id: r.id,
      number: r.number ?? "",
      clientName: r.clientName,
      issueDate: isIso(r.issueDate) ? r.issueDate : null,
      dueDate: due,
      daysOverdue: late ? diff : 0,
      overdue: late,
      dueInDays: due && !late ? 0 - diff : null, // "0 - x", so a due-today invoice gives 0 and not -0
      totalMinor: r.totalMinor,
      balanceMinor: balance,
      lastReminderAt: r.lastReminderAt ? new Date(r.lastReminderAt) : null,
    };
    let b = byCurrency.get(r.currency);
    if (!b) byCurrency.set(r.currency, (b = { currency: r.currency, rows: [], outstanding: 0n, overdue: 0n, overdueCount: 0 }));
    b.rows.push(row);
    b.outstanding += balance;
    totalCount++;
    if (late) {
      b.overdue += balance;
      b.overdueCount++;
      overdueCount++;
    }
  }
  for (const b of byCurrency.values()) {
    // Most overdue first, then the ones due soonest, then no due date. Ties: bigger balance first.
    b.rows.sort((x, y) => {
      const rank = (r: UnpaidInvoice) => (r.overdue ? 0 : r.dueDate ? 1 : 2);
      if (rank(x) !== rank(y)) return rank(x) - rank(y);
      if (x.overdue) return y.daysOverdue - x.daysOverdue || Number(y.balanceMinor - x.balanceMinor);
      if (x.dueDate && y.dueDate && x.dueDate !== y.dueDate) return x.dueDate < y.dueDate ? -1 : 1;
      return Number(y.balanceMinor - x.balanceMinor);
    });
  }
  // INR first, then the rest alphabetically.
  const currencies = [...byCurrency.values()].sort((a, b) => (a.currency === "INR" ? -1 : b.currency === "INR" ? 1 : a.currency.localeCompare(b.currency)));
  return { today, currencies, totalCount, overdueCount };
}
