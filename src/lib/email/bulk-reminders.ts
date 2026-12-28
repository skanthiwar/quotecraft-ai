import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { consume } from "@/lib/rate-limit";
import { DAILY_EMAIL_CAP, emailsSentToday } from "./document-mail-service";
import { sendCombinedReminder } from "./combined-reminder";
import { REMINDER_COOLDOWN_DAYS, sendInvoiceReminder } from "./reminder-service";

const { documents: d, clients: c, shareLinks: s, documentEmails: e } = schema;

/** Most invoices one batch can remind. Equal to the hourly email limit, so a batch never needs more than one hour's allowance. */
export const BULK_MAX = 10;

export type BulkBlock = "no_email" | "link_off" | "recent_reminder";

export interface BulkCandidate {
  invoiceId: string;
  /** The saved client this invoice belongs to, or null. Used to put one client's invoices in one email. */
  clientId: string | null;
  currency: string | null;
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
    .select({ id: d.id, email: c.email, clientId: d.clientId, currency: d.currency })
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
    out.set(row.id, { invoiceId: row.id, clientId: row.clientId, currency: row.currency, email, blocked: !email ? "no_email" : off.has(row.id) ? "link_off" : recent.has(row.id) ? "recent_reminder" : null });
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
  /** Invoices that were reminded. */
  sent: number;
  /** Emails that went out (fewer than `sent` when invoices were combined). */
  emails: number;
  /** Set when the batch stopped early, in plain words. */
  stoppedBecause: string | null;
}

const BLOCK_MESSAGES: Record<BulkBlock, string> = {
  no_email: "This client has no saved email address. Add one on the client page.",
  link_off: "The share link is turned off, and the reminder carries that link.",
  recent_reminder: "A reminder was sent recently, so it was not sent again.",
};

const SETUP_FAILURES = ["not_configured", "domain_unverified", "sandbox_recipient"];
const SKIP_REASONS = ["claimed", "too_soon", "not_open", "paid", "link_off", "not_found", "not_invoice", "unavailable"];

/**
 * Sends payment reminders for several invoices, one after another, to each client's SAVED email. By default one email per
 * invoice, through `sendInvoiceReminder`. With `combine`, invoices of the same saved client in the same currency go in ONE
 * email (`sendCombinedReminder`); a client with a single chosen invoice, or an invoice with no saved client, is sent the
 * normal way. Either way each invoice keeps all its own rules (Sent and owing, balance from saved records, never repeated within
 * a few days, share link not turned off), a batch holds at most BULK_MAX invoices, each real EMAIL uses one of the user's 10 an
 * hour and one of the daily cap, and the batch STOPS (it does not skip ahead) when a limit or a sender-setup problem is hit.
 * Results are per invoice.
 */
export async function sendBulkReminders(
  db: AppDb,
  workspaceId: string,
  userId: string,
  invoiceIds: string[],
  input: { replyTo: string; baseUrl: string; combine?: boolean },
): Promise<BulkResult> {
  const ids = [...new Set(invoiceIds)].slice(0, BULK_MAX);
  const info = await bulkCandidates(db, workspaceId, ids);
  const done = new Map<string, BulkOutcome>();
  let emails = 0;
  let stoppedBecause: string | null = null;

  // Work out what cannot be sent at all, then group what can.
  const ready: BulkCandidate[] = [];
  for (const id of ids) {
    const cand = info.get(id);
    if (!cand) done.set(id, { invoiceId: id, status: "skipped", message: "Invoice not found" });
    else if (cand.blocked || !cand.email) done.set(id, { invoiceId: id, status: "skipped", message: BLOCK_MESSAGES[cand.blocked ?? "no_email"] });
    else ready.push(cand);
  }
  const units: BulkCandidate[][] = [];
  if (input.combine) {
    const groups = new Map<string, BulkCandidate[]>();
    for (const c of ready) {
      if (!c.clientId) {
        units.push([c]);
        continue;
      }
      const key = `${c.clientId}|${c.currency}`;
      const g = groups.get(key);
      if (g) g.push(c);
      else {
        const created = [c];
        groups.set(key, created);
        units.push(created);
      }
    }
  } else for (const c of ready) units.push([c]);

  const stopAll = (unit: BulkCandidate[], message: string) => unit.forEach((c) => done.set(c.invoiceId, { invoiceId: c.invoiceId, status: "not_attempted", message }));

  for (const unit of units) {
    if (stoppedBecause) {
      stopAll(unit, stoppedBecause);
      continue;
    }
    if ((await emailsSentToday(db, workspaceId)) >= DAILY_EMAIL_CAP) {
      stoppedBecause = `You have reached today's limit of ${DAILY_EMAIL_CAP} emails. The rest were not sent. Please try again tomorrow.`;
      stopAll(unit, stoppedBecause);
      continue;
    }
    const hourly = await consume(db, `email:${userId}`, { limit: 10, windowSec: 3600 });
    if (!hourly.allowed) {
      stoppedBecause = `You have sent a lot of emails in the last hour. The rest were not sent. Please wait ${Math.ceil(hourly.retryAfterSec / 60)} minutes.`;
      stopAll(unit, stoppedBecause);
      continue;
    }
    const to = unit[0].email!;

    if (unit.length === 1) {
      const id = unit[0].invoiceId;
      const r = await sendInvoiceReminder(db, workspaceId, id, { to, replyTo: input.replyTo, message: "", baseUrl: input.baseUrl });
      if (r.ok) {
        emails++;
        done.set(id, { invoiceId: id, status: "sent", to });
      } else if (r.reason === "daily_limit") {
        stoppedBecause = r.message;
        done.set(id, { invoiceId: id, status: "not_attempted", message: r.message });
      } else if (SKIP_REASONS.includes(r.reason)) {
        done.set(id, { invoiceId: id, status: "skipped", message: r.message });
      } else {
        // The email service refused. A sender-setup problem would fail every later one the same way, so stop.
        if (SETUP_FAILURES.includes(r.reason)) stoppedBecause = `${r.message} The rest were not sent.`;
        done.set(id, { invoiceId: id, status: "failed", message: r.message });
      }
      continue;
    }

    const r = await sendCombinedReminder(db, workspaceId, unit.map((c) => c.invoiceId), { to, replyTo: input.replyTo, baseUrl: input.baseUrl });
    const skippedBy = new Map(r.skipped.map((x) => [x.invoiceId, x.message]));
    for (const c of unit) {
      const why = skippedBy.get(c.invoiceId);
      if (why) done.set(c.invoiceId, { invoiceId: c.invoiceId, status: "skipped", message: why });
      else if (r.ok) done.set(c.invoiceId, { invoiceId: c.invoiceId, status: "sent", to });
      else if (r.reason === "daily_limit") done.set(c.invoiceId, { invoiceId: c.invoiceId, status: "not_attempted", message: r.message });
      else done.set(c.invoiceId, { invoiceId: c.invoiceId, status: "failed", message: r.message });
    }
    if (r.ok) emails++;
    else if (r.reason === "daily_limit") stoppedBecause = r.message;
    else if (SETUP_FAILURES.includes(r.reason)) stoppedBecause = `${r.message} The rest were not sent.`;
  }

  const outcomes = ids.map((id) => done.get(id)!).filter(Boolean);
  return { outcomes, sent: outcomes.filter((o) => o.status === "sent").length, emails, stoppedBecause };
}
