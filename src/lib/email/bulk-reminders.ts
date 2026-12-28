import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { consume } from "@/lib/rate-limit";
import { DAILY_EMAIL_CAP, emailsSentToday } from "./document-mail-service";
import { REMINDER_COOLDOWN_DAYS, sendInvoiceReminder } from "./reminder-service";

const { documents: d, clients: c, shareLinks: s, documentEmails: e } = schema;

/** Most invoices one batch can remind. Equal to the hourly email limit, so a batch never needs more than one hour's allowance. */
export const BULK_MAX = 10;

export type BulkBlock = "no_email" | "link_off" | "recent_reminder";

export interface BulkCandidate {
  invoiceId: string;
  /** The client's SAVED email, or null. Never typed in the browser: a batch can only reach addresses the owner already saved. */
  email: string | null;
  /** Why this invoice cannot be reminded right now, or null when it can. */
  blocked: BulkBlock | null;
}

/**
 * For a list of invoices: the saved client email, and whether a reminder can go now (a client email exists, the share
 * link is not turned off, and no reminder was sent in the last few days). Three batched queries, workspace-scoped.
 * Whether the invoice is still Sent and owing money is re-checked at send time by `sendInvoiceReminder`.
 */
export async function bulkCandidates(db: AppDb, workspaceId: string, invoiceIds: string[]): Promise<Map<string, BulkCandidate>> {
  const out = new Map<string, BulkCandidate>();
  if (invoiceIds.length === 0) return out;
  const docs = await db
    .select({ id: d.id, email: c.email })
    .from(d)
    .leftJoin(c, and(eq(c.id, d.clientId), eq(c.workspaceId, d.workspaceId)))
    .where(and(eq(d.workspaceId, workspaceId), eq(d.type, "invoice"), inArray(d.id, invoiceIds)));
  const off = new Set(
    (await db.select({ id: s.documentId }).from(s).where(and(eq(s.workspaceId, workspaceId), eq(s.active, false), inArray(s.documentId, invoiceIds)))).map((r) => r.id),
  );
  const recent = new Set(
    (
      await db
        .select({ id: e.documentId })
        .from(e)
        .where(and(eq(e.workspaceId, workspaceId), eq(e.kind, "reminder"), eq(e.status, "sent"), inArray(e.documentId, invoiceIds), gt(e.createdAt, sql`now() - make_interval(days => ${REMINDER_COOLDOWN_DAYS})`)))
    ).map((r) => r.id),
  );
  for (const row of docs) {
    const email = row.email?.trim() || null;
    out.set(row.id, { invoiceId: row.id, email, blocked: !email ? "no_email" : off.has(row.id) ? "link_off" : recent.has(row.id) ? "recent_reminder" : null });
  }
  return out;
}

export type BulkOutcome =
  | { invoiceId: string; status: "sent"; to: string }
  | { invoiceId: string; status: "skipped" | "failed"; message: string }
  /** The batch stopped (daily or hourly limit) before reaching this one. */
  | { invoiceId: string; status: "not_attempted"; message: string };

export interface BulkResult {
  outcomes: BulkOutcome[];
  sent: number;
  /** Set when the batch stopped early, in plain words. */
  stoppedBecause: string | null;
}

const BLOCK_MESSAGES: Record<BulkBlock, string> = {
  no_email: "This client has no saved email address. Add one on the client page.",
  link_off: "The share link is turned off, and the reminder carries that link.",
  recent_reminder: "A reminder was sent recently, so it was not sent again.",
};

/**
 * Sends one payment reminder per invoice, one after another, to each client's SAVED email. Every send goes through
 * `sendInvoiceReminder`, so each invoice keeps all its own rules: it must be Sent and still owe money, the balance and
 * dates are read from saved records, a reminder is never repeated within a few days, and it counts toward the daily cap.
 * On top of that, a batch holds at most BULK_MAX invoices, each real send also uses one of the user's 10 emails an hour,
 * and the batch STOPS (it does not skip ahead) when the daily or hourly limit is reached. Results are per invoice.
 */
export async function sendBulkReminders(
  db: AppDb,
  workspaceId: string,
  userId: string,
  invoiceIds: string[],
  input: { replyTo: string; baseUrl: string },
): Promise<BulkResult> {
  const ids = [...new Set(invoiceIds)].slice(0, BULK_MAX);
  const info = await bulkCandidates(db, workspaceId, ids);
  const outcomes: BulkOutcome[] = [];
  let sent = 0;
  let stoppedBecause: string | null = null;

  for (const id of ids) {
    if (stoppedBecause) {
      outcomes.push({ invoiceId: id, status: "not_attempted", message: stoppedBecause });
      continue;
    }
    const cand = info.get(id);
    if (!cand) {
      outcomes.push({ invoiceId: id, status: "skipped", message: "Invoice not found" });
      continue;
    }
    if (cand.blocked || !cand.email) {
      outcomes.push({ invoiceId: id, status: "skipped", message: BLOCK_MESSAGES[cand.blocked ?? "no_email"] });
      continue;
    }
    if ((await emailsSentToday(db, workspaceId)) >= DAILY_EMAIL_CAP) {
      stoppedBecause = `You have reached today's limit of ${DAILY_EMAIL_CAP} emails. The rest were not sent. Please try again tomorrow.`;
      outcomes.push({ invoiceId: id, status: "not_attempted", message: stoppedBecause });
      continue;
    }
    const hourly = await consume(db, `email:${userId}`, { limit: 10, windowSec: 3600 });
    if (!hourly.allowed) {
      stoppedBecause = `You have sent a lot of emails in the last hour. The rest were not sent. Please wait ${Math.ceil(hourly.retryAfterSec / 60)} minutes.`;
      outcomes.push({ invoiceId: id, status: "not_attempted", message: stoppedBecause });
      continue;
    }
    const r = await sendInvoiceReminder(db, workspaceId, id, { to: cand.email, replyTo: input.replyTo, message: "", baseUrl: input.baseUrl });
    if (r.ok) {
      sent++;
      outcomes.push({ invoiceId: id, status: "sent", to: cand.email });
    } else if (r.reason === "daily_limit") {
      stoppedBecause = r.message;
      outcomes.push({ invoiceId: id, status: "not_attempted", message: r.message });
    } else if (["too_soon", "not_open", "paid", "link_off", "not_found", "not_invoice", "unavailable"].includes(r.reason)) {
      outcomes.push({ invoiceId: id, status: "skipped", message: r.message });
    } else {
      // The email service refused (not configured, sandbox, unverified domain...). Stop: every later one would fail the same way.
      stoppedBecause = r.reason === "not_configured" || r.reason === "domain_unverified" || r.reason === "sandbox_recipient" ? `${r.message} The rest were not sent.` : null;
      outcomes.push({ invoiceId: id, status: "failed", message: r.message });
    }
  }
  return { outcomes, sent, stoppedBecause };
}
