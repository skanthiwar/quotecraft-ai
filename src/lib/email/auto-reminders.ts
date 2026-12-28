import { and, asc, eq, lte, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { recordAudit } from "@/lib/audit";
import { addDays, todayIst } from "@/lib/dates";
import { logEvent } from "@/lib/log";
import { unpaidInvoices } from "@/lib/reports/overdue";
import { applyAllClientRules } from "./client-reminder-rules";
import { DEFAULT_PLAN, firstRunDate, stageFor, type ReminderPlan } from "./reminder-plan";
import { nextReminderAllowedAt, sendInvoiceReminder } from "./reminder-service";
import { emailConfigured, FAILURE_MESSAGES } from "./send-document";

const { reminderSchedules: r } = schema;

/** The default plan: first reminder the day after the due date, then weekly, 3 in all. The owner can choose another within the limits in reminder-plan.ts. */
export const AUTO_FIRST_AFTER_DAYS = DEFAULT_PLAN.firstAfterDays;
export const AUTO_EVERY_DAYS = DEFAULT_PLAN.everyDays;
export const AUTO_MAX = DEFAULT_PLAN.max;
const BATCH = 50;
/** Stop after this many sends in a row that the email service refused. */
const MAX_FAILS = 3;

export type ReminderSchedule = typeof r.$inferSelect;

/** RULE: workspace-scoped. */
export async function getReminderSchedule(db: AppDb, workspaceId: string, documentId: string): Promise<ReminderSchedule | null> {
  const [row] = await db.select().from(r).where(and(eq(r.workspaceId, workspaceId), eq(r.documentId, documentId))).limit(1);
  return row ?? null;
}

export type EnableFailure = "not_found" | "not_open" | "paid" | "no_due_date" | "not_configured";
export type EnableResult = { ok: true; nextRunDate: string } | { ok: false; reason: EnableFailure; message: string };

const ENABLE_MESSAGES: Record<EnableFailure, string> = {
  not_found: "Invoice not found",
  not_open: "Only an invoice marked Sent can have automatic reminders.",
  paid: "Nothing is owed on this invoice, so there is nothing to remind about.",
  no_due_date: "Add a due date to this invoice first. Automatic reminders count from the due date.",
  not_configured: FAILURE_MESSAGES.not_configured,
};
const refuse = (reason: EnableFailure): EnableResult => ({ ok: false, reason, message: ENABLE_MESSAGES[reason] });

/**
 * Switches automatic reminders on for one invoice (or restarts them), following the chosen plan (default: weekly, 3 in all). The first one goes the planned days after the due date,
 * but never today: switching it on never sends anything at once. `baseUrl` is the site address the owner is using now,
 * kept for the invoice link in the emails the daily job will send.
 */
export async function enableAutoReminders(
  db: AppDb,
  workspaceId: string,
  documentId: string,
  input: { to: string; replyTo: string; baseUrl: string; plan?: ReminderPlan },
  today = todayIst(),
): Promise<EnableResult> {
  if (!emailConfigured()) return refuse("not_configured");
  const [doc] = await db.select({ type: schema.documents.type, status: schema.documents.status, dueDate: sql<string | null>`${schema.documents.content}->>'dueDate'` }).from(schema.documents).where(and(eq(schema.documents.id, documentId), eq(schema.documents.workspaceId, workspaceId))).limit(1);
  if (!doc || doc.type !== "invoice") return refuse("not_found");
  if (doc.status === "paid") return refuse("paid");
  if (doc.status !== "sent") return refuse("not_open");
  const owed = (await unpaidInvoices(db, workspaceId, today)).currencies.flatMap((c) => c.rows).find((x) => x.id === documentId);
  if (!owed) return refuse("paid");
  if (!owed.dueDate) return refuse("no_due_date");

  const plan = input.plan ?? DEFAULT_PLAN;
  const nextRunDate = firstRunDate(owed.dueDate, plan.firstAfterDays, today);
  // Switching it on by hand means the owner has taken this invoice over from any client rule.
  const values = { toEmail: input.to, replyTo: input.replyTo, baseUrl: new URL(input.baseUrl).origin, active: true, nextRunDate, everyDays: plan.everyDays, maxCount: plan.max, fromClientRule: false, sentCount: 0, failCount: 0, note: null };
  await db.insert(r).values({ workspaceId, documentId, ...values }).onConflictDoUpdate({ target: r.documentId, set: values });
  return { ok: true, nextRunDate };
}

/** Switches it off. False when there was nothing to switch off. */
export async function disableAutoReminders(db: AppDb, workspaceId: string, documentId: string): Promise<boolean> {
  const rows = await db.update(r).set({ active: false, note: "You turned automatic reminders off." }).where(and(eq(r.workspaceId, workspaceId), eq(r.documentId, documentId), eq(r.active, true))).returning({ id: r.id });
  return rows.length > 0;
}

export interface AutoRunSummary {
  due: number;
  sent: number;
  /** Not sent today, will try again (too soon after a manual reminder, daily cap). */
  deferred: number;
  /** New schedules the daily job made from client rules today. */
  newFromRules: number;
  /** Switched off by themselves: paid, cancelled, link off, limit reached, or refused three times. */
  stopped: number;
  failed: number;
  notConfigured?: boolean;
}

/**
 * Sends the automatic reminders that are due today. Safe to run twice or at once: each schedule is CLAIMED first
 * (its next date moves a week on in one atomic update that only one run can win), so the same reminder is never
 * sent twice. If a run dies after claiming, that one reminder is skipped, never doubled. Every send goes through
 * `sendInvoiceReminder`, so it still needs a Sent invoice with money owed, an active link, the 3-day gap since any
 * earlier reminder and the daily email cap. Returns counts only.
 */
export async function runDueReminders(db: AppDb, today = todayIst()): Promise<AutoRunSummary> {
  const summary: AutoRunSummary = { due: 0, sent: 0, deferred: 0, stopped: 0, failed: 0, newFromRules: 0 };
  if (!emailConfigured()) return { ...summary, notConfigured: true };

  // Client rules first: they give each covered invoice its own schedule, which the loop below then handles like any other.
  try {
    summary.newFromRules = await applyAllClientRules(db, today);
  } catch (err) {
    logEvent("warn", "reminder.client_rules_failed", { message: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
  }

  const due = await db.select({ id: r.id }).from(r).where(and(eq(r.active, true), lte(r.nextRunDate, today))).orderBy(asc(r.nextRunDate)).limit(BATCH);
  summary.due = due.length;

  for (const { id } of due) {
    const [row] = await db.update(r).set({ nextRunDate: sql`(${today}::date + ${r.everyDays})` }).where(and(eq(r.id, id), eq(r.active, true), lte(r.nextRunDate, today))).returning();
    if (!row) continue; // another run claimed it, or it was switched off meanwhile

    const stop = async (note: string) => {
      await db.update(r).set({ active: false, note }).where(eq(r.id, id));
      summary.stopped++;
    };
    const retryOn = (date: string) => db.update(r).set({ nextRunDate: date }).where(eq(r.id, id));

    try {
      const res = await sendInvoiceReminder(db, row.workspaceId, row.documentId, { to: row.toEmail, replyTo: row.replyTo, message: "", baseUrl: row.baseUrl, stage: stageFor(row.sentCount + 1, row.maxCount) });
      if (res.ok) {
        summary.sent++;
        const count = row.sentCount + 1;
        await db.update(r).set({ sentCount: count, failCount: 0, lastSentAt: new Date(), note: null }).where(eq(r.id, id));
        if (count >= row.maxCount) await stop(`All ${row.maxCount} automatic reminders have been sent.`);
        await recordAudit(db, { workspaceId: row.workspaceId, userId: null, action: "reminder.auto_run", targetId: row.documentId, summary: "An automatic payment reminder was sent to a client" });
        continue;
      }
      switch (res.reason) {
        case "paid":
          await stop("Paid in full, so the reminders stopped.");
          break;
        case "not_found":
        case "not_invoice":
        case "not_open":
          await stop("The invoice is no longer marked Sent, so the reminders stopped.");
          break;
        case "link_off":
          await stop("The share link is turned off, so the reminders stopped. Turn the link on and restart them.");
          break;
        case "too_soon": {
          const next = await nextReminderAllowedAt(db, row.workspaceId, row.documentId);
          await retryOn(next ? todayIst(next) : addDays(today, 1));
          summary.deferred++;
          break;
        }
        case "claimed": // the client says they paid: wait for the owner to confirm or dismiss it, then try again
        case "daily_limit":
          await retryOn(addDays(today, 1));
          summary.deferred++;
          break;
        default: {
          // The email service refused it, or the invoice could not be prepared. Try again tomorrow, up to MAX_FAILS in a row.
          summary.failed++;
          const fails = row.failCount + 1;
          await db.update(r).set({ failCount: fails, note: res.message }).where(eq(r.id, id));
          if (fails >= MAX_FAILS) await stop(`Stopped after ${MAX_FAILS} tries in a row. ${res.message}`);
          else await retryOn(addDays(today, 1));
        }
      }
    } catch {
      // Never let one schedule stop the others. It was claimed, so it tries again on its next date.
      summary.failed++;
    }
  }
  return summary;
}
