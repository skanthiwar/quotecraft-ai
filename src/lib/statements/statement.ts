import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { PaymentMethod } from "@/db/schema/payments";
import { isValidIsoDate, todayIst } from "@/lib/dates";

const { documents: d, payments: p } = schema;

/**
 * A client statement: what one client was billed, credited and has paid, in date order with a running
 * balance, so both sides can agree what is still owed.
 *
 * Every figure is read from what the server already saved (an invoice's or credit note's `total_minor`, a
 * payment's amount). NOTHING is recalculated here and no AI is involved.
 *
 * Same rule as the GST register for what counts:
 *  - invoices marked Sent or Paid, by invoice date;
 *  - issued credit notes, by their own date;
 *  - cancelled invoices only when an issued credit note cancelled them (so both show and net to zero);
 *  - payments received against those invoices, by the date received.
 * Drafts and hand-cancelled invoices are left out. One statement covers ONE currency, never a mix.
 */

export type EntryKind = "invoice" | "credit_note" | "payment";

export interface StatementEntry {
  date: string; // YYYY-MM-DD
  kind: EntryKind;
  /** Invoice or credit note number, or the receipt number for a payment. */
  ref: string;
  /** For a payment: which invoice, and how it was paid. */
  detail: string;
  /** Invoice amounts add to what the client owes. */
  debit: bigint;
  /** Credit notes and payments reduce it. */
  credit: bigint;
  /** What the client owed straight after this line. */
  balance: bigint;
}

export interface OutstandingInvoice {
  id: string;
  number: string;
  issueDate: string;
  dueDate: string | null;
  /** What is still owed on it as of the end of the period (negative: more was received than billed). */
  balance: bigint;
  /** Whole days past the due date at the end of the period; 0 when not yet due or no due date. */
  daysOverdue: number;
}

export interface Aging {
  notDue: bigint;
  d1to30: bigint;
  d31to60: bigint;
  d61to90: bigint;
  over90: bigint;
}

export interface Statement {
  clientId: string;
  currency: string;
  from: string;
  to: string;
  /** What was owed when the period began. */
  opening: bigint;
  entries: StatementEntry[];
  invoiced: bigint;
  creditedNotes: bigint;
  received: bigint;
  closing: bigint;
  outstanding: OutstandingInvoice[];
  aging: Aging;
}

const KIND_ORDER: Record<EntryKind, number> = { invoice: 0, credit_note: 1, payment: 2 };

const content = (c: unknown) => (c ?? {}) as { issueDate?: unknown; dueDate?: unknown; invoiceId?: unknown };

const dateOf = (c: unknown, createdAt: Date): string => {
  const v = content(c).issueDate;
  return typeof v === "string" && isValidIsoDate(v) ? v : todayIst(createdAt);
};

/** Whole days from `a` to `b` (both YYYY-MM-DD). */
function daysBetween(a: string, b: string): number {
  const t = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((t(b) - t(a)) / 86_400_000);
}

/** The currencies this client has been billed in, most documents first. Workspace-scoped. */
export async function clientCurrencies(db: AppDb, workspaceId: string, clientId: string): Promise<string[]> {
  const rows = await db
    .select({ currency: d.currency })
    .from(d)
    .where(and(eq(d.workspaceId, workspaceId), eq(d.clientId, clientId), inArray(d.type, ["invoice", "credit_note"]), isNotNull(d.currency)));
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.currency!, (counts.get(r.currency!) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
}

export async function clientStatement(db: AppDb, workspaceId: string, clientId: string, currency: string, from: string, to: string): Promise<Statement> {
  // RULE: workspace_id on every query. The client id alone is never enough.
  const docs = await db
    .select({ id: d.id, type: d.type, number: d.number, status: d.status, totalMinor: d.totalMinor, content: d.content, createdAt: d.createdAt })
    .from(d)
    .where(and(eq(d.workspaceId, workspaceId), eq(d.clientId, clientId), eq(d.currency, currency), inArray(d.type, ["invoice", "credit_note"])));

  // Invoices that an issued credit note points at.
  const credited = new Set<string>();
  for (const r of docs) {
    if (r.type === "credit_note" && r.status === "sent") {
      const id = content(r.content).invoiceId;
      if (typeof id === "string") credited.add(id);
    }
  }
  const invoices = docs.filter((r) => r.type === "invoice" && r.totalMinor !== null && (r.status === "sent" || r.status === "paid" || (r.status === "void" && credited.has(r.id))));
  const notes = docs.filter((r) => r.type === "credit_note" && r.status === "sent" && r.totalMinor !== null);
  const invoiceIds = invoices.map((i) => i.id);
  const pays = invoiceIds.length
    ? await db
        .select({ documentId: p.documentId, receiptNumber: p.receiptNumber, amountMinor: p.amountMinor, paidOn: p.paidOn, method: p.method, createdAt: p.createdAt })
        .from(p)
        .where(and(eq(p.workspaceId, workspaceId), inArray(p.documentId, invoiceIds)))
    : [];
  const numberOf = new Map(invoices.map((i) => [i.id, i.number ?? ""]));

  interface Raw extends Omit<StatementEntry, "balance"> {
    order: number;
    invoiceId: string | null;
  }
  const raw: Raw[] = [];
  for (const i of invoices) raw.push({ date: dateOf(i.content, i.createdAt), kind: "invoice", ref: i.number ?? "", detail: "", debit: i.totalMinor!, credit: 0n, order: i.createdAt.getTime(), invoiceId: i.id });
  for (const n of notes) {
    const target = content(n.content).invoiceId;
    raw.push({ date: dateOf(n.content, n.createdAt), kind: "credit_note", ref: n.number ?? "", detail: typeof target === "string" && numberOf.get(target) ? `Against ${numberOf.get(target)}` : "", debit: 0n, credit: n.totalMinor!, order: n.createdAt.getTime(), invoiceId: typeof target === "string" ? target : null });
  }
  for (const x of pays) {
    const method = (x.method as PaymentMethod).replace("_", " ");
    raw.push({ date: x.paidOn, kind: "payment", ref: x.receiptNumber, detail: `Against ${numberOf.get(x.documentId) || "invoice"}, ${method}`, debit: 0n, credit: x.amountMinor, order: x.createdAt.getTime(), invoiceId: x.documentId });
  }
  raw.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.order - b.order));

  // Running balance from the very first entry, so the opening balance is exactly what was owed on the day before `from`.
  let running = 0n;
  let opening = 0n;
  const entries: StatementEntry[] = [];
  let invoiced = 0n;
  let creditedNotes = 0n;
  let received = 0n;
  for (const r of raw) {
    if (r.date > to) continue;
    running += r.debit - r.credit;
    if (r.date < from) {
      opening = running;
      continue;
    }
    invoiced += r.debit;
    if (r.kind === "credit_note") creditedNotes += r.credit;
    if (r.kind === "payment") received += r.credit;
    entries.push({ date: r.date, kind: r.kind, ref: r.ref, detail: r.detail, debit: r.debit, credit: r.credit, balance: running });
  }

  // Invoice by invoice, as of the end of the period. How late an invoice is, though, is measured to today at the latest:
  // a period that ends in the future (e.g. the whole financial year) must not make an invoice look overdue before its due date.
  const ageAsOf = to < todayIst() ? to : todayIst();
  const outstanding: OutstandingInvoice[] = [];
  const aging: Aging = { notDue: 0n, d1to30: 0n, d31to60: 0n, d61to90: 0n, over90: 0n };
  for (const i of invoices) {
    const issueDate = dateOf(i.content, i.createdAt);
    if (issueDate > to) continue;
    let balance = i.totalMinor!;
    for (const r of raw) if (r.invoiceId === i.id && r.kind !== "invoice" && r.date <= to) balance -= r.credit;
    if (balance === 0n) continue;
    const due = content(i.content).dueDate;
    const dueDate = typeof due === "string" && isValidIsoDate(due) ? due : null;
    const daysOverdue = dueDate ? Math.max(0, daysBetween(dueDate, ageAsOf)) : 0;
    outstanding.push({ id: i.id, number: i.number ?? "", issueDate, dueDate, balance, daysOverdue });
    if (balance > 0n) {
      if (daysOverdue === 0) aging.notDue += balance;
      else if (daysOverdue <= 30) aging.d1to30 += balance;
      else if (daysOverdue <= 60) aging.d31to60 += balance;
      else if (daysOverdue <= 90) aging.d61to90 += balance;
      else aging.over90 += balance;
    }
  }
  outstanding.sort((a, b) => (a.issueDate === b.issueDate ? a.number.localeCompare(b.number) : a.issueDate < b.issueDate ? -1 : 1));

  return { clientId, currency, from, to, opening, entries, invoiced, creditedNotes, received, closing: running, outstanding, aging };
}
