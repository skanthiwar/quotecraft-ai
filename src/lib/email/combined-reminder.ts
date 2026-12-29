import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { invoiceContentSchema } from "@/lib/documents/schemas";
import { logEvent } from "@/lib/log";
import { hasRecentPendingClaim } from "@/lib/payments/claims";
import { formatMoney } from "@/lib/money";
import { loadPublicDocument } from "@/lib/share/public-document";
import { createOrRotateShare, findByToken, getShare } from "@/lib/share/repo";
import { combinedReminderMessage, type CombinedReminderItem } from "./combined-reminder-email";
import { DAILY_EMAIL_CAP, emailsSentToday } from "./document-mail-service";
import { nextReminderAllowedAt } from "./reminder-service";
import { FAILURE_MESSAGES, sendDocumentMail, type SendFailure } from "./send-document";

const { documentEmails: e, documents: d } = schema;

const daysBetween = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

export type CombinedResult =
  | {
      ok: true;
      /** The invoices that were in the email. */
      sent: string[];
      /** Invoices left out, each with the reason. */
      skipped: { invoiceId: string; message: string }[];
    }
  | { ok: false; reason: "nothing_to_send" | "daily_limit" | SendFailure; message: string; skipped: { invoiceId: string; message: string }[] };

/**
 * Emails ONE reminder to a client that lists several of their unpaid invoices (all in one currency), each with its own
 * private link and the total owed. Every invoice is checked the same way as a single reminder: it must be Sent and still
 * owe money (balance and dates read from saved records), its share link must not be turned off, and it must not have been
 * reminded in the last few days. Invoices that fail a check are LEFT OUT and reported, never silently included. The total is
 * added up here from the saved balances. The caller supplies the client's SAVED address.
 *
 * Logging: one `document_emails` row per included invoice (so each invoice shows "last reminder" and has its own cooldown),
 * all sharing one `email_group` id, so the daily cap counts the email once (see `emailsSentToday`).
 */
export async function sendCombinedReminder(
  db: AppDb,
  workspaceId: string,
  invoiceIds: string[],
  input: { to: string; replyTo: string; baseUrl: string },
): Promise<CombinedResult> {
  const skipped: { invoiceId: string; message: string }[] = [];
  const items: (CombinedReminderItem & { invoiceId: string; balanceMinor: bigint })[] = [];
  let clientName = "";
  let businessName = "";
  let accent: string | undefined;
  let currency: string | null = null;
  let clientId: string | null | undefined;
  const base = input.baseUrl.replace(/\/+$/, "");

  for (const id of [...new Set(invoiceIds)]) {
    const [doc] = await db.select({ type: d.type, status: d.status, content: d.content, clientId: d.clientId, clientName: d.clientName, currency: d.currency }).from(d).where(and(eq(d.id, id), eq(d.workspaceId, workspaceId))).limit(1);
    if (!doc || doc.type !== "invoice") {
      skipped.push({ invoiceId: id, message: "Invoice not found" });
      continue;
    }
    if (doc.status !== "sent") {
      skipped.push({ invoiceId: id, message: doc.status === "paid" ? "Nothing is owed on this invoice." : "Only an invoice marked Sent can be chased." });
      continue;
    }
    // One email is for ONE client and ONE currency: amounts in different currencies are never added together.
    if (clientId === undefined) {
      clientId = doc.clientId;
      currency = doc.currency;
    }
    if (!doc.clientId || doc.clientId !== clientId || doc.currency !== currency) {
      skipped.push({ invoiceId: id, message: "This invoice belongs to a different client or currency, so it cannot go in the same email." });
      continue;
    }
    let link = await getShare(db, workspaceId, id);
    if (!link) {
      const made = await createOrRotateShare(db, workspaceId, id);
      if (!made.ok) {
        skipped.push({ invoiceId: id, message: "We could not make a share link for this invoice." });
        continue;
      }
      link = made.share;
    }
    if (!link.active) {
      skipped.push({ invoiceId: id, message: "The share link is turned off, and the reminder carries that link." });
      continue;
    }
    const shared = await findByToken(db, link.token);
    const pub = shared ? await loadPublicDocument(shared) : null;
    if (!pub || pub.kind !== "invoice" || pub.balanceMinor === null) {
      skipped.push({ invoiceId: id, message: "We could not prepare this invoice. Open it, check the amounts and save it." });
      continue;
    }
    if (pub.balanceMinor <= 0n) {
      skipped.push({ invoiceId: id, message: "Nothing is owed on this invoice." });
      continue;
    }
    if (await hasRecentPendingClaim(db, workspaceId, id)) {
      skipped.push({ invoiceId: id, message: "The client says they have already paid. Confirm or dismiss their notice first." });
      continue;
    }
    if (await nextReminderAllowedAt(db, workspaceId, id)) {
      skipped.push({ invoiceId: id, message: "A reminder was sent recently, so it was not included." });
      continue;
    }
    const parsed = invoiceContentSchema.safeParse(doc.content);
    const dueIso = parsed.success && parsed.data.dueDate ? parsed.data.dueDate : null;
    clientName = doc.clientName;
    businessName = pub.pdf.seller.name;
    accent = pub.pdf.seller.accent;
    items.push({
      invoiceId: id,
      balanceMinor: pub.balanceMinor,
      label: pub.pdf.number ?? "Invoice",
      balance: formatMoney(pub.balanceMinor, pub.pdf.currency),
      dueLabel: dueIso ? formatIsoDate(dueIso) : null,
      daysOverdue: dueIso ? Math.max(0, daysBetween(dueIso, todayIst())) : 0,
      url: `${base}/share/${link.token}`,
    });
  }

  if (items.length === 0) return { ok: false, reason: "nothing_to_send", message: "None of these invoices can be reminded right now.", skipped };
  if ((await emailsSentToday(db, workspaceId)) >= DAILY_EMAIL_CAP) {
    return { ok: false, reason: "daily_limit", message: `You have reached today's limit of ${DAILY_EMAIL_CAP} emails. Please try again tomorrow.`, skipped };
  }

  const total = items.reduce((sum, x) => sum + x.balanceMinor, 0n);
  const mail = combinedReminderMessage({ businessName, accent, clientName, items, total: formatMoney(total, currency!), replyTo: input.replyTo });
  const sent = await sendDocumentMail({ to: input.to, replyTo: input.replyTo, fromName: businessName, subject: mail.subject, text: mail.text, html: mail.html });

  const at = new Date();
  const emailGroup = randomUUID();
  const rows = items.map((x) => ({ workspaceId, documentId: x.invoiceId, kind: "reminder" as const, toEmail: input.to, createdAt: at, emailGroup }));
  if (sent.ok) {
    await db.insert(e).values(rows.map((r) => ({ ...r, status: "sent" as const })));
    return { ok: true, sent: items.map((x) => x.invoiceId), skipped };
  }
  // The provider's own words go to our logs, not to the screen or the database.
  logEvent("warn", "email.combined_reminder_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
  await db.insert(e).values(rows.map((r) => ({ ...r, status: "failed" as const, error: FAILURE_MESSAGES[sent.reason] })));
  return { ok: false, reason: sent.reason, message: FAILURE_MESSAGES[sent.reason], skipped };
}
