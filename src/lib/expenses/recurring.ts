import { and, asc, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { expenseFrequencies, type ExpenseFrequency } from "@/db/schema/expenses";
import { clientExists } from "@/lib/clients/repo";
import { addDays, isValidIsoDate, todayIst } from "@/lib/dates";
import { toPlainDecimal } from "@/lib/money";
import { firstOnOrAfter, occurrence } from "@/lib/recurring/schedule";
import { MAX_EXPENSES_PER_WORKSPACE } from "./repo";
import { parseExpense, type ExpenseTemplate } from "./schemas";

const { recurringExpenses: r, expenses: e, clients: c } = schema;

export const MAX_EXPENSE_SCHEDULES = 50;
/** The most due dates listed for one schedule at a time: more than a year of months, oldest first. */
export const MAX_DUE_LISTED = 12;
const EARLIEST = "2000-01-01";

export { expenseFrequencyLabels } from "./frequency-labels";

export interface SchedulePlan {
  frequency: ExpenseFrequency;
  startDate: string;
  endDate: string | null;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Checks the "when" part of a schedule. Plain-words messages per field. */
export function parseSchedulePlan(raw: unknown, today = todayIst()): { ok: true; plan: SchedulePlan } | { ok: false; fields: Record<string, string> } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  const frequency = text(b.frequency);
  if (!(expenseFrequencies as readonly string[]).includes(frequency)) fields.frequency = "Choose how often it repeats.";
  const startDate = text(b.startDate);
  if (!isValidIsoDate(startDate)) fields.startDate = "Enter a valid first date.";
  else if (startDate < EARLIEST) fields.startDate = "That date is too far back. Check the year.";
  else if (startDate > addDays(today, 366)) fields.startDate = "Start within the next year.";
  const endText = text(b.endDate);
  let endDate: string | null = null;
  if (endText) {
    if (!isValidIsoDate(endText)) fields.endDate = "Enter a valid last date, or leave it empty.";
    else if (!fields.startDate && endText < startDate) fields.endDate = "The last date cannot be before the first.";
    else endDate = endText;
  }
  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, plan: { frequency: frequency as ExpenseFrequency, startDate, endDate } };
}

export interface ScheduleRow extends ExpenseTemplate, SchedulePlan {
  id: string;
  nextDueDate: string;
  active: boolean;
  clientName: string | null;
}

const columns = {
  id: r.id,
  frequency: r.frequency,
  startDate: r.startDate,
  endDate: r.endDate,
  nextDueDate: r.nextDueDate,
  active: r.active,
  amountMinor: r.amountMinor,
  gstMinor: r.gstMinor,
  category: r.category,
  vendor: r.vendor,
  vendorGstin: r.vendorGstin,
  method: r.method,
  note: r.note,
  clientId: r.clientId,
  clientName: c.name,
};

// RULE: every query filters by workspace_id. A schedule id alone is never enough.

export async function createSchedule(
  db: AppDb,
  workspaceId: string,
  userId: string,
  template: ExpenseTemplate,
  plan: SchedulePlan,
): Promise<{ ok: true; id: string } | { ok: false; reason: "client" | "limit" }> {
  if (template.clientId && !(await clientExists(db, workspaceId, template.clientId))) return { ok: false, reason: "client" };
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(r).where(eq(r.workspaceId, workspaceId));
  if (n >= MAX_EXPENSE_SCHEDULES) return { ok: false, reason: "limit" };
  const [row] = await db
    .insert(r)
    .values({ workspaceId, createdByUserId: userId, ...template, ...plan, nextDueDate: plan.startDate })
    .returning({ id: r.id });
  return { ok: true, id: row.id };
}

export async function listSchedules(db: AppDb, workspaceId: string): Promise<ScheduleRow[]> {
  return db
    .select(columns)
    .from(r)
    .leftJoin(c, and(eq(c.id, r.clientId), eq(c.workspaceId, workspaceId)))
    .where(eq(r.workspaceId, workspaceId))
    .orderBy(asc(r.nextDueDate), asc(r.createdAt));
}

export async function updateSchedule(
  db: AppDb,
  workspaceId: string,
  id: string,
  template: ExpenseTemplate,
  plan: SchedulePlan,
  active: boolean,
): Promise<"ok" | "not_found" | "client"> {
  if (template.clientId && !(await clientExists(db, workspaceId, template.clientId))) return "client";
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ nextDueDate: r.nextDueDate }).from(r).where(and(eq(r.id, id), eq(r.workspaceId, workspaceId))).for("update").limit(1);
    if (!row) return "not_found" as const;
    // Dates already handled never come back: the next date is the first one on the new pattern at or after the old pointer.
    const nextDueDate = firstOnOrAfter(plan.startDate, plan.frequency, row.nextDueDate);
    await tx.update(r).set({ ...template, ...plan, nextDueDate, active }).where(and(eq(r.id, id), eq(r.workspaceId, workspaceId)));
    return "ok" as const;
  });
}

export async function deleteSchedule(db: AppDb, workspaceId: string, id: string): Promise<boolean> {
  const rows = await db.delete(r).where(and(eq(r.id, id), eq(r.workspaceId, workspaceId))).returning({ id: r.id });
  return rows.length > 0;
}

export interface DueItem extends ScheduleRow {
  /** The oldest date not yet added or skipped. Add and Skip work on this one. */
  dueDate: string;
  /** More dates due after this one (up to the listing limit). */
  moreDue: number;
}

/** Due dates counted from `from` while on or before `today` and the end date. Bounded. */
function dueDates(s: { startDate: string; frequency: ExpenseFrequency; endDate: string | null }, from: string, today: string): string[] {
  const out: string[] = [];
  let d = from;
  for (let i = 0; i < MAX_DUE_LISTED + 1; i++) {
    if (d > today || (s.endDate && d > s.endDate)) break;
    out.push(d);
    d = firstOnOrAfter(s.startDate, s.frequency, addDays(d, 1));
  }
  return out;
}

/** What is due today or earlier, oldest first. Nothing here is counted anywhere until the owner adds it. */
export async function listDue(db: AppDb, workspaceId: string, today = todayIst()): Promise<DueItem[]> {
  const all = await listSchedules(db, workspaceId);
  const items: DueItem[] = [];
  for (const s of all) {
    if (!s.active) continue;
    const dates = dueDates(s, s.nextDueDate, today);
    if (dates.length) items.push({ ...s, dueDate: dates[0], moreDue: Math.min(dates.length, MAX_DUE_LISTED) - 1 });
  }
  return items.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
}

export type ActResult =
  | { ok: true; id?: string }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "stale" }
  | { ok: false; reason: "limit" }
  | { ok: false; reason: "fields"; fields: Record<string, string> };

/**
 * Handles the OLDEST due date of one schedule: adds it as a real expense (`add`) or drops it (`skip`). The schedule row is locked, and the
 * date must still be the schedule's current one, so a double tap, two tabs or two people cannot add the same date twice (a unique
 * index on the schedule and date backs this up).
 */
async function act(
  db: AppDb,
  workspaceId: string,
  userId: string,
  id: string,
  dueDate: string,
  mode: "add" | "skip",
  overrides: { amount?: unknown; gst?: unknown },
  today: string,
): Promise<ActResult> {
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(r).where(and(eq(r.id, id), eq(r.workspaceId, workspaceId))).for("update").limit(1);
    if (!s) return { ok: false as const, reason: "not_found" as const };
    if (!s.active || s.nextDueDate !== dueDate || dueDate > today || (s.endDate && dueDate > s.endDate)) return { ok: false as const, reason: "stale" as const };
    let newId: string | undefined;
    if (mode === "add") {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(e).where(eq(e.workspaceId, workspaceId));
      if (n >= MAX_EXPENSES_PER_WORKSPACE) return { ok: false as const, reason: "limit" as const };
      const amount = typeof overrides.amount === "string" && overrides.amount.trim() ? overrides.amount : toPlainDecimal(s.amountMinor, "INR");
      const gst = overrides.gst !== undefined ? overrides.gst : s.gstMinor > 0n ? toPlainDecimal(s.gstMinor, "INR") : "";
      const parsed = parseExpense({
        spentOn: dueDate,
        amount,
        gst,
        category: s.category,
        vendor: s.vendor,
        vendorGstin: s.vendorGstin ?? "",
        billNumber: "",
        method: s.method,
        note: s.note,
        clientId: s.clientId ?? "",
      });
      if (!parsed.ok) return { ok: false as const, reason: "fields" as const, fields: parsed.fields };
      const [row] = await tx
        .insert(e)
        .values({ workspaceId, createdByUserId: userId, ...parsed.data, recurringId: s.id, recurringFor: dueDate })
        .returning({ id: e.id });
      newId = row.id;
    }
    const next = firstOnOrAfter(s.startDate, s.frequency, addDays(dueDate, 1));
    await tx.update(r).set({ nextDueDate: next }).where(eq(r.id, s.id));
    return { ok: true as const, id: newId };
  });
}

export const addDue = (db: AppDb, workspaceId: string, userId: string, id: string, dueDate: string, overrides: { amount?: unknown; gst?: unknown } = {}, today = todayIst()) =>
  act(db, workspaceId, userId, id, dueDate, "add", overrides, today);

export const skipDue = (db: AppDb, workspaceId: string, userId: string, id: string, dueDate: string, today = todayIst()) =>
  act(db, workspaceId, userId, id, dueDate, "skip", {}, today);

export { occurrence };
