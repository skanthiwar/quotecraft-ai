import { and, desc, eq, gt, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { invoiceContentSchema } from "@/lib/documents/schemas";
import { logEvent } from "@/lib/log";
import { hasRecentPendingClaim } from "@/lib/payments/claims";
import { formatMoney } from "@/lib/money";
import { loadPublicDocument } from "@/lib/share/public-document";
import { createOrRotateShare, findByToken, getShare } from "@/lib/share/repo";
import { DAILY_EMAIL_CAP, emailsSentToday } from "./document-mail-service";
import { reminderEmailMessage } from "./reminder-email";
import { FAILURE_MESSAGES, sendDocumentMail, type SendFailure } from "./send-document";

const { documentEmails: e, documents: d } = schema;

/** One reminder per invoice in this many days: a client should never be chased every day by a mis-click. */
export const REMINDER_COOLDOWN_DAYS = 3;

export interface SentReminder {
  toEmail: string;
  status: "sent" | "failed";
  createdAt: Date;
}

/** The latest reminders for one invoice, newest first. RULE: workspace-scoped. */
export async function listReminders(db: AppDb, workspaceId: string, documentId: string, limit = 5): Promise<SentReminder[]> {
  return db
    .select({ toEmail: e.toEmail, status: e.status, createdAt: e.createdAt })
    .from(e)
    .where(and(eq(e.workspaceId, workspaceId), eq(e.documentId, documentId), eq(e.kind, "reminder")))
    .orderBy(desc(e.createdAt))
    .limit(limit);
}

/** When the next reminder for this invoice is allowed, or null if one can go now. */
export async function nextReminderAllowedAt(db: AppDb, workspaceId: string, documentId: string): Promise<Date | null> {
  const [r] = await db
    .select({ at: sql<Date | null>`max(${e.createdAt})` })
    .from(e)
    .where(and(eq(e.workspaceId, workspaceId), eq(e.documentId, documentId), eq(e.kind, "reminder"), eq(e.status, "sent"), gt(e.createdAt, sql`now() - make_interval(days => ${REMINDER_COOLDOWN_DAYS})`)));
  if (!r?.at) return null;
  return new Date(new Date(r.at).getTime() + REMINDER_COOLDOWN_DAYS * 86_400_000);
}

const daysBetween = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

export type ReminderFailure = "not_found" | "not_invoice" | "not_open" | "paid" | "link_off" | "unavailable" | "daily_limit" | "too_soon" | "claimed" | SendFailure;
export type ReminderResult = { ok: true } | { ok: false; reason: ReminderFailure; message: string };

const MESSAGES: Record<Exclude<ReminderFailure, SendFailure | "too_soon">, string> = {
  claimed: "Your client says they have already paid. Check your account, then record the payment or dismiss their notice. Reminders resume when you do, or after a few days.",
  not_found: "Invoice not found",
  not_invoice: "A payment reminder can only be sent for an invoice.",
  not_open: "Only an invoice marked Sent can be chased. A draft or cancelled invoice has nothing to remind about.",
  paid: "Nothing is owed on this invoice, so there is nothing to remind about.",
  link_off: "The share link is turned off. Turn it back on first: the reminder carries that link.",
  unavailable: "We could not prepare this invoice. Open it, check the amounts and save it, then try again.",
  daily_limit: `You have reached today's limit of ${DAILY_EMAIL_CAP} emails. Please try again tomorrow.`,
};
const fail = (reason: Exclude<ReminderFailure, SendFailure | "too_soon">) => ({ ok: false as const, reason, message: MESSAGES[reason] });

/**
 * Emails a payment reminder for one unpaid invoice. Only a Sent invoice with money still owed; the balance, due date
 * and days late are read from what is SAVED (payments and credit notes included), never typed in the browser.
 * Counts toward the same daily email cap, and at most one reminder per invoice every few days. The share link is made
 * if missing but never switched back on behind the owner's back.
 */
export async function sendInvoiceReminder(
  db: AppDb,
  workspaceId: string,
  invoiceId: string,
  input: { to: string; replyTo: string; message: string; baseUrl: string; stage?: 1 | 2 | 3 },
): Promise<ReminderResult> {
  const [doc] = await db.select({ type: d.type, status: d.status, content: d.content }).from(d).where(and(eq(d.id, invoiceId), eq(d.workspaceId, workspaceId))).limit(1);
  if (!doc) return fail("not_found");
  if (doc.type !== "invoice") return fail("not_invoice");
  if (doc.status !== "sent") return doc.status === "paid" ? fail("paid") : fail("not_open");

  let link = await getShare(db, workspaceId, invoiceId);
  if (!link) {
    const made = await createOrRotateShare(db, workspaceId, invoiceId);
    if (!made.ok) return fail(made.reason === "not_found" ? "not_found" : "not_open");
    link = made.share;
  }
  if (!link.active) return fail("link_off");

  const shared = await findByToken(db, link.token);
  const pub = shared ? await loadPublicDocument(shared) : null;
  if (!pub || pub.kind !== "invoice" || pub.balanceMinor === null) return fail("unavailable");
  if (pub.balanceMinor <= 0n) return fail("paid");

  if (await hasRecentPendingClaim(db, workspaceId, invoiceId)) return fail("claimed");

  const next = await nextReminderAllowedAt(db, workspaceId, invoiceId);
  if (next) {
    return { ok: false, reason: "too_soon", message: `A reminder for this invoice was already sent. To avoid chasing your client too often, the next one can go on ${formatIsoDate(todayIst(next))}.` };
  }
  if ((await emailsSentToday(db, workspaceId)) >= DAILY_EMAIL_CAP) return fail("daily_limit");

  const p = pub.pdf;
  const parsed = invoiceContentSchema.safeParse(doc.content);
  const dueIso = parsed.success && parsed.data.dueDate ? parsed.data.dueDate : null;
  const daysOverdue = dueIso ? Math.max(0, daysBetween(dueIso, todayIst())) : 0;

  const url = `${input.baseUrl.replace(/\/+$/, "")}/share/${link.token}`;
  const mail = reminderEmailMessage({
    businessName: p.seller.name,
    accent: p.seller.accent,
    hasLogo: !!p.seller.logo,
    docLabel: p.docLabel ?? "Invoice",
    number: p.number ?? null,
    clientName: p.clientName,
    balance: formatMoney(pub.balanceMinor, p.currency),
    dueLabel: dueIso ? formatIsoDate(dueIso) : null,
    daysOverdue,
    message: input.message,
    stage: input.stage,
    url,
    replyTo: input.replyTo,
  });

  const sent = await sendDocumentMail({ to: input.to, replyTo: input.replyTo, fromName: p.seller.name, subject: mail.subject, text: mail.text, html: mail.html });
  if (sent.ok) {
    await db.insert(e).values({ workspaceId, documentId: invoiceId, kind: "reminder", toEmail: input.to, status: "sent" });
    return { ok: true };
  }
  // The provider's own words go to our logs, not to the screen or the database.
  logEvent("warn", "email.reminder_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
  await db.insert(e).values({ workspaceId, documentId: invoiceId, kind: "reminder", toEmail: input.to, status: "failed", error: FAILURE_MESSAGES[sent.reason] });
  return { ok: false, reason: sent.reason, message: FAILURE_MESSAGES[sent.reason] };
}
