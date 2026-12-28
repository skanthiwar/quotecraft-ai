import { and, eq, inArray, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { todayIst } from "@/lib/dates";
import { unpaidInvoices } from "@/lib/reports/overdue";
import { DEFAULT_PLAN, firstRunDate, type ReminderPlan } from "./reminder-plan";
import { emailConfigured, FAILURE_MESSAGES } from "./send-document";

const { clientReminderRules: cr, reminderSchedules: rs, documents: d } = schema;

export type ClientRule = typeof cr.$inferSelect;

/** RULE: workspace-scoped. */
export async function getClientRule(db: AppDb, workspaceId: string, clientId: string): Promise<ClientRule | null> {
  const [row] = await db.select().from(cr).where(and(eq(cr.workspaceId, workspaceId), eq(cr.clientId, clientId))).limit(1);
  return row ?? null;
}

/**
 * The invoices a rule covers today: this client's Sent invoices that still have money owed and a due date. Worked out from saved
 * records (payments and issued credit notes included). `covered` have no schedule yet, `already` have one (on or off) and are left
 * as the owner set them. RULE: workspace-scoped.
 */
export async function clientRuleCoverage(db: AppDb, workspaceId: string, clientId: string, today = todayIst()) {
  const ids = (await db.select({ id: d.id }).from(d).where(and(eq(d.workspaceId, workspaceId), eq(d.clientId, clientId), eq(d.type, "invoice"), eq(d.status, "sent")))).map((x) => x.id);
  if (!ids.length) return { covered: [] as { id: string; dueDate: string; overdue: boolean }[], already: 0, noDueDate: 0 };
  const idSet = new Set(ids);
  const owed = (await unpaidInvoices(db, workspaceId, today)).currencies.flatMap((c) => c.rows).filter((x) => idSet.has(x.id));
  const have = new Set((await db.select({ id: rs.documentId }).from(rs).where(and(eq(rs.workspaceId, workspaceId), inArray(rs.documentId, owed.map((x) => x.id))))).map((x) => x.id));
  const covered: { id: string; dueDate: string; overdue: boolean }[] = [];
  let already = 0;
  let noDueDate = 0;
  for (const x of owed) {
    if (have.has(x.id)) already++;
    else if (!x.dueDate) noDueDate++;
    else covered.push({ id: x.id, dueDate: x.dueDate, overdue: x.overdue });
  }
  return { covered, already, noDueDate };
}

export type RuleFailure = "not_found" | "not_configured";
export type RuleResult = { ok: true; created: number } | { ok: false; reason: RuleFailure; message: string };

/**
 * Gives each covered invoice its own reminder schedule following the rule's plan. The first reminder goes the planned days after
 * the due date but never today, so nothing is sent by this call. An invoice that already has a schedule, on or off, is never
 * touched: an owner who turned one off by hand keeps it off. Safe to run twice (one schedule per invoice is enforced by the database).
 */
async function applyRule(db: AppDb, rule: ClientRule, today: string): Promise<number> {
  const { covered } = await clientRuleCoverage(db, rule.workspaceId, rule.clientId, today);
  let created = 0;
  for (const c of covered) {
    const rows = await db
      .insert(rs)
      .values({ workspaceId: rule.workspaceId, documentId: c.id, toEmail: rule.toEmail, replyTo: rule.replyTo, baseUrl: rule.baseUrl, active: true, nextRunDate: firstRunDate(c.dueDate, rule.firstAfterDays, today), everyDays: rule.everyDays, maxCount: rule.maxCount, fromClientRule: true })
      .onConflictDoNothing({ target: rs.documentId })
      .returning({ id: rs.id });
    created += rows.length;
  }
  return created;
}

/** The daily job's part: applies every active rule. Returns how many new schedules it made. */
export async function applyAllClientRules(db: AppDb, today = todayIst()): Promise<number> {
  const rules = await db.select().from(cr).where(eq(cr.active, true));
  let created = 0;
  for (const rule of rules) created += await applyRule(db, rule, today);
  return created;
}

/** Switches the rule on for one client and gives today's covered invoices their schedules. Sends nothing now. RULE: workspace-scoped. */
export async function enableClientRule(
  db: AppDb,
  workspaceId: string,
  clientId: string,
  input: { to: string; replyTo: string; baseUrl: string; plan?: ReminderPlan },
  today = todayIst(),
): Promise<RuleResult> {
  if (!emailConfigured()) return { ok: false, reason: "not_configured", message: FAILURE_MESSAGES.not_configured };
  const [client] = await db.select({ id: schema.clients.id }).from(schema.clients).where(and(eq(schema.clients.id, clientId), eq(schema.clients.workspaceId, workspaceId))).limit(1);
  if (!client) return { ok: false, reason: "not_found", message: "Client not found" };
  const plan = input.plan ?? DEFAULT_PLAN;
  const values = { toEmail: input.to, replyTo: input.replyTo, baseUrl: new URL(input.baseUrl).origin, firstAfterDays: plan.firstAfterDays, everyDays: plan.everyDays, maxCount: plan.max, active: true };
  const [rule] = await db
    .insert(cr)
    .values({ clientId, workspaceId, ...values })
    .onConflictDoUpdate({ target: cr.clientId, set: { ...values, updatedAt: new Date() } })
    .returning();
  return { ok: true, created: await applyRule(db, rule, today) };
}

/** Switches the rule off AND stops the schedules it created. Schedules the owner set up by hand are not touched. False if there was no rule on. */
export async function disableClientRule(db: AppDb, workspaceId: string, clientId: string): Promise<boolean> {
  const off = await db.update(cr).set({ active: false, updatedAt: new Date() }).where(and(eq(cr.workspaceId, workspaceId), eq(cr.clientId, clientId), eq(cr.active, true))).returning({ id: cr.clientId });
  if (!off.length) return false;
  await db
    .update(rs)
    .set({ active: false, note: "You turned off automatic reminders for this client." })
    .where(and(eq(rs.workspaceId, workspaceId), eq(rs.fromClientRule, true), eq(rs.active, true), sql`${rs.documentId} in (select id from documents where client_id = ${clientId} and workspace_id = ${workspaceId})`));
  return true;
}
