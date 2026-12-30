import { and, asc, eq, gt, lte } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { recordAudit } from "@/lib/audit";
import { addDays, isValidIsoDate, todayIst } from "@/lib/dates";
import { seriesFullMessage } from "@/lib/documents/credit";
import { changeDocumentStatus, setDocumentStatus } from "@/lib/documents/repo";
import { logEvent } from "@/lib/log";
import { emailDocument } from "./document-mail-service";
import { emailConfigured, FAILURE_MESSAGES } from "./send-document";

const { sendSchedules: s, documents: d, documentEmails: e } = schema;

/** The furthest ahead a send can be scheduled. */
export const MAX_SCHEDULE_DAYS = 90;
const BATCH = 50;

export type SendSchedule = typeof s.$inferSelect;

/** RULE: workspace-scoped. */
export async function getSendSchedule(db: AppDb, workspaceId: string, documentId: string): Promise<SendSchedule | null> {
  const [row] = await db.select().from(s).where(and(eq(s.workspaceId, workspaceId), eq(s.documentId, documentId))).limit(1);
  return row ?? null;
}

export type ScheduleFailure = "not_found" | "not_open" | "no_total" | "bad_date" | "not_configured";
export type ScheduleResult = { ok: true; sendDate: string } | { ok: false; reason: ScheduleFailure; message: string };

const MESSAGES: Record<ScheduleFailure, string> = {
  not_found: "Invoice not found",
  not_open: "Only a draft or a Sent invoice can be scheduled. A paid or cancelled invoice has nothing left to send.",
  no_total: "This invoice has no total yet. Open it, check the amounts and save it first.",
  bad_date: `Choose a date from tomorrow up to ${MAX_SCHEDULE_DAYS} days ahead.`,
  not_configured: FAILURE_MESSAGES.not_configured,
};
const refuse = (reason: ScheduleFailure): ScheduleResult => ({ ok: false, reason, message: MESSAGES[reason] });

/**
 * Schedules ONE send of an invoice on a future date (replacing any earlier schedule for it). Nothing is sent now, and never
 * today: the daily job picks it up on that date. `baseUrl` is the site address the owner is using now, kept for the invoice
 * link in the email the job will send.
 */
export async function scheduleInvoiceSend(
  db: AppDb,
  workspaceId: string,
  invoiceId: string,
  input: { to: string; replyTo: string; message: string; sendDate: string; baseUrl: string },
  today = todayIst(),
): Promise<ScheduleResult> {
  if (!emailConfigured()) return refuse("not_configured");
  if (!isValidIsoDate(input.sendDate) || input.sendDate < addDays(today, 1) || input.sendDate > addDays(today, MAX_SCHEDULE_DAYS)) return refuse("bad_date");
  const [doc] = await db.select({ type: d.type, status: d.status, totalMinor: d.totalMinor, currency: d.currency }).from(d).where(and(eq(d.id, invoiceId), eq(d.workspaceId, workspaceId))).limit(1);
  if (!doc || doc.type !== "invoice") return refuse("not_found");
  if (doc.status !== "draft" && doc.status !== "sent") return refuse("not_open");
  if (doc.totalMinor === null || !doc.currency) return refuse("no_total");
  const values = { toEmail: input.to, replyTo: input.replyTo, baseUrl: new URL(input.baseUrl).origin, message: input.message.trim(), sendDate: input.sendDate, status: "scheduled" as const, note: null, sentAt: null, createdAt: new Date() };
  await db.insert(s).values({ workspaceId, documentId: invoiceId, ...values }).onConflictDoUpdate({ target: s.documentId, set: values });
  return { ok: true, sendDate: input.sendDate };
}

/** Cancels a waiting schedule. False when there was nothing waiting. A send that is already running cannot be cancelled. */
export async function cancelScheduledSend(db: AppDb, workspaceId: string, documentId: string): Promise<boolean> {
  const rows = await db.update(s).set({ status: "cancelled", note: "You cancelled the scheduled send." }).where(and(eq(s.workspaceId, workspaceId), eq(s.documentId, documentId), eq(s.status, "scheduled"))).returning({ id: s.id });
  return rows.length > 0;
}

export interface SendRunSummary {
  due: number;
  sent: number;
  /** Moved to tomorrow (the daily email limit was reached). */
  deferred: number;
  /** Cancelled by themselves: the invoice was paid, cancelled or deleted, or already emailed. */
  cancelled: number;
  failed: number;
  notConfigured?: boolean;
}

/**
 * Sends the invoices scheduled for today or earlier. Safe to run twice or at once: each schedule is CLAIMED first (its status
 * moves from scheduled to sending in one atomic update that only one run can win), so an invoice is never emailed twice. If a
 * run dies after claiming, that one send is skipped, never doubled. At send time the invoice is checked again: still there,
 * not paid or cancelled, and not already emailed to this address since it was scheduled (so the client never gets it twice).
 * A draft is marked Sent only for the send, and put back to draft if the email does not go, so a failure leaves the invoice
 * as it was. Every send goes through `emailDocument`, so it keeps its share-link, hourly and daily-limit rules. Returns counts only.
 */
export async function runDueSends(db: AppDb, today = todayIst()): Promise<SendRunSummary> {
  const summary: SendRunSummary = { due: 0, sent: 0, deferred: 0, cancelled: 0, failed: 0 };
  if (!emailConfigured()) return { ...summary, notConfigured: true };

  const due = await db.select({ id: s.id }).from(s).where(and(eq(s.status, "scheduled"), lte(s.sendDate, today))).orderBy(asc(s.sendDate)).limit(BATCH);
  summary.due = due.length;

  for (const { id } of due) {
    const [row] = await db.update(s).set({ status: "sending" }).where(and(eq(s.id, id), eq(s.status, "scheduled"), lte(s.sendDate, today))).returning();
    if (!row) continue; // another run claimed it, or the owner cancelled it meanwhile

    const finish = (status: "sent" | "cancelled" | "failed", note: string | null) => db.update(s).set({ status, note, sentAt: status === "sent" ? new Date() : null }).where(eq(s.id, id));
    let flipped = false;
    try {
      const [doc] = await db.select({ type: d.type, status: d.status }).from(d).where(and(eq(d.id, row.documentId), eq(d.workspaceId, row.workspaceId))).limit(1);
      if (!doc || doc.type !== "invoice") {
        await finish("cancelled", "The invoice no longer exists, so nothing was sent.");
        summary.cancelled++;
        continue;
      }
      if (doc.status === "paid" || doc.status === "void") {
        await finish("cancelled", doc.status === "paid" ? "The invoice is already paid, so nothing was sent." : "The invoice was cancelled, so nothing was sent.");
        summary.cancelled++;
        continue;
      }
      const [already] = await db.select({ id: e.id }).from(e).where(and(eq(e.workspaceId, row.workspaceId), eq(e.documentId, row.documentId), eq(e.kind, "document"), eq(e.status, "sent"), eq(e.toEmail, row.toEmail), gt(e.createdAt, row.createdAt))).limit(1);
      if (already) {
        await finish("cancelled", "You already emailed this invoice to this address after scheduling it, so it was not sent again.");
        summary.cancelled++;
        continue;
      }

      if (doc.status === "draft") {
        // Marking it Sent also gives it its invoice number (see ensureNumber). A number given stays with the invoice even if the
        // email then fails and it goes back to draft, so a retry reuses it instead of using another.
        const flip = await changeDocumentStatus(db, row.workspaceId, row.documentId, "sent");
        if (flip === "series_full") {
          await finish("failed", `${seriesFullMessage} Nothing was sent.`);
          summary.failed++;
          continue;
        }
        if (typeof flip === "object") {
          await finish("failed", `${flip.incomplete} Nothing was sent.`);
          summary.failed++;
          continue;
        }
        flipped = flip === "ok";
      }
      const res = await emailDocument(db, row.workspaceId, row.documentId, { to: row.toEmail, replyTo: row.replyTo, message: row.message, baseUrl: row.baseUrl });
      if (res.ok) {
        await finish("sent", null);
        summary.sent++;
        await recordAudit(db, { workspaceId: row.workspaceId, userId: null, action: "invoice.send_run", targetId: row.documentId, summary: "A scheduled invoice was emailed to a client" });
        continue;
      }
      // It did not go: leave the invoice as it was.
      if (flipped) await setDocumentStatus(db, row.workspaceId, row.documentId, "draft");
      if (res.reason === "daily_limit") {
        await db.update(s).set({ status: "scheduled", sendDate: addDays(today, 1), note: `${res.message} It will be tried again tomorrow.` }).where(eq(s.id, id));
        summary.deferred++;
      } else {
        await finish("failed", `${res.message} Nothing was sent. You can schedule it again or send it yourself.`);
        summary.failed++;
      }
    } catch (err) {
      // Never let one schedule stop the others. Put a draft back, and say so.
      if (flipped) await setDocumentStatus(db, row.workspaceId, row.documentId, "draft").catch(() => false);
      await finish("failed", "Something went wrong, so nothing was sent. You can schedule it again or send it yourself.").catch(() => undefined);
      logEvent("warn", "scheduled_send.error", { message: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
      summary.failed++;
    }
  }
  return summary;
}

