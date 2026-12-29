import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { ExpenseCategory } from "@/db/schema/expenses";
import { clientExists } from "@/lib/clients/repo";
import type { ExpenseData } from "./schemas";

const { expenses: e, clients: c } = schema;

/** Safety cap per workspace, checked on the server. */
export const MAX_EXPENSES_PER_WORKSPACE = 20000;
/** The most rows one list page shows. The totals above it always cover every matching row. */
export const EXPENSE_LIST_CAP = 500;

export interface ExpenseRow extends ExpenseData {
  id: string;
  clientName: string | null;
  /** True when a bill (photo or PDF) is kept with this expense. */
  hasBill: boolean;
  /** Set when this expense was added from a repeat schedule. */
  recurringId: string | null;
}

export interface ExpenseFilter {
  from: string;
  to: string;
  category?: ExpenseCategory | null;
  clientId?: string | null;
}

// RULE: every query below filters by workspace_id. An expense id alone is never enough.

const columns = {
  id: e.id,
  spentOn: e.spentOn,
  amountMinor: e.amountMinor,
  gstMinor: e.gstMinor,
  category: e.category,
  vendor: e.vendor,
  vendorGstin: e.vendorGstin,
  billNumber: e.billNumber,
  method: e.method,
  note: e.note,
  clientId: e.clientId,
  clientName: c.name,
  originalCurrency: e.originalCurrency,
  originalMinor: e.originalMinor,
  recurringId: e.recurringId,
  hasBill: sql<boolean>`exists (select 1 from expense_bills where expense_bills.expense_id = ${e.id})`,
};

const filterWhere = (workspaceId: string, f: ExpenseFilter) =>
  and(
    eq(e.workspaceId, workspaceId),
    gte(e.spentOn, f.from),
    lte(e.spentOn, f.to),
    f.category ? eq(e.category, f.category) : undefined,
    f.clientId ? eq(e.clientId, f.clientId) : undefined,
  );

export async function createExpense(
  db: AppDb,
  workspaceId: string,
  userId: string,
  data: ExpenseData,
): Promise<{ ok: true; id: string } | { ok: false; reason: "client" | "limit" }> {
  if (data.clientId && !(await clientExists(db, workspaceId, data.clientId))) return { ok: false, reason: "client" };
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(e).where(eq(e.workspaceId, workspaceId));
  if (n >= MAX_EXPENSES_PER_WORKSPACE) return { ok: false, reason: "limit" };
  const [row] = await db
    .insert(e)
    .values({ workspaceId, createdByUserId: userId, ...data })
    .returning({ id: e.id });
  return { ok: true, id: row.id };
}

export async function getExpense(db: AppDb, workspaceId: string, id: string): Promise<ExpenseRow | null> {
  const [row] = await db
    .select(columns)
    .from(e)
    .leftJoin(c, and(eq(c.id, e.clientId), eq(c.workspaceId, workspaceId)))
    .where(and(eq(e.id, id), eq(e.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

export async function updateExpense(
  db: AppDb,
  workspaceId: string,
  id: string,
  data: ExpenseData,
): Promise<"ok" | "not_found" | "client"> {
  if (data.clientId && !(await clientExists(db, workspaceId, data.clientId))) return "client";
  const rows = await db
    .update(e)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(e.id, id), eq(e.workspaceId, workspaceId)))
    .returning({ id: e.id });
  return rows.length ? "ok" : "not_found";
}

export async function deleteExpense(db: AppDb, workspaceId: string, id: string): Promise<boolean> {
  const rows = await db.delete(e).where(and(eq(e.id, id), eq(e.workspaceId, workspaceId))).returning({ id: e.id });
  return rows.length > 0;
}

/** Newest first. `limit` is applied after sorting; the totals are separate and cover every matching row. */
export async function listExpenses(db: AppDb, workspaceId: string, f: ExpenseFilter, limit = EXPENSE_LIST_CAP): Promise<ExpenseRow[]> {
  return db
    .select(columns)
    .from(e)
    .leftJoin(c, and(eq(c.id, e.clientId), eq(c.workspaceId, workspaceId)))
    .where(filterWhere(workspaceId, f))
    .orderBy(desc(e.spentOn), desc(e.createdAt))
    .limit(limit);
}

export interface ExpenseTotals {
  count: number;
  amount: bigint;
  gst: bigint;
}

/** Sums every matching row in the database, so the total never depends on how many rows the page shows. */
export async function expenseTotals(db: AppDb, workspaceId: string, f: ExpenseFilter): Promise<ExpenseTotals> {
  const [r] = await db
    .select({
      count: sql<number>`count(*)::int`,
      amount: sql<string>`coalesce(sum(${e.amountMinor}), 0)::text`,
      gst: sql<string>`coalesce(sum(${e.gstMinor}), 0)::text`,
    })
    .from(e)
    .where(filterWhere(workspaceId, f));
  return { count: r.count, amount: BigInt(r.amount), gst: BigInt(r.gst) };
}

export interface CategoryTotal {
  category: ExpenseCategory;
  amount: bigint;
  gst: bigint;
}

export async function expenseTotalsByCategory(db: AppDb, workspaceId: string, from: string, to: string): Promise<CategoryTotal[]> {
  const rows = await db
    .select({
      category: e.category,
      amount: sql<string>`sum(${e.amountMinor})::text`,
      gst: sql<string>`sum(${e.gstMinor})::text`,
    })
    .from(e)
    .where(filterWhere(workspaceId, { from, to }))
    .groupBy(e.category);
  return rows.map((r) => ({ category: r.category, amount: BigInt(r.amount), gst: BigInt(r.gst) })).sort((a, b) => (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1));
}

export async function expenseTotalsByMonth(db: AppDb, workspaceId: string, from: string, to: string): Promise<Map<string, bigint>> {
  const rows = await db
    .select({ month: sql<string>`to_char(${e.spentOn}, 'YYYY-MM')`, amount: sql<string>`sum(${e.amountMinor})::text` })
    .from(e)
    .where(filterWhere(workspaceId, { from, to }))
    .groupBy(sql`to_char(${e.spentOn}, 'YYYY-MM')`);
  return new Map(rows.map((r) => [r.month, BigInt(r.amount)]));
}
