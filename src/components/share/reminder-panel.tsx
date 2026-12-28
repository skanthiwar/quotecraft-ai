import { getDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { DAILY_EMAIL_CAP, emailsSentToday } from "@/lib/email/document-mail-service";
import { getReminderSchedule } from "@/lib/email/auto-reminders";
import { DEFAULT_PLAN } from "@/lib/email/reminder-plan";
import { listReminders, nextReminderAllowedAt } from "@/lib/email/reminder-service";
import { emailConfigured, isSandboxSender } from "@/lib/email/send-document";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { AutoReminderForm } from "./auto-reminder-form";
import { ReminderForm } from "./reminder-form";

const daysBetween = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);

/**
 * "Payment reminder" for one invoice that is Sent and still has a balance. Loads everything on the server: the client's
 * email, the business email for replies, earlier reminders, and when the next one is allowed. The caller only renders it
 * for an invoice with money owed; the server checks that again when a reminder is sent.
 */
export async function ReminderPanel({ workspaceId, documentId, clientId, currency, balanceMinor, dueDate, today }: { workspaceId: string; documentId: string; clientId: string | null; currency: string; balanceMinor: string; dueDate: string | null; today: string }) {
  const db = getDb();
  const [client, profile, recent, nextAt, sentToday, auto] = await Promise.all([
    clientId ? getClient(db, workspaceId, clientId) : null,
    getBusinessProfile(db, workspaceId),
    listReminders(db, workspaceId, documentId),
    nextReminderAllowedAt(db, workspaceId, documentId),
    emailsSentToday(db, workspaceId),
    getReminderSchedule(db, workspaceId, documentId),
  ]);
  const daysOverdue = dueDate ? Math.max(0, daysBetween(dueDate, today)) : 0;
  const owed = formatMoney(BigInt(balanceMinor), currency);
  const headline = daysOverdue > 0 ? `${owed} is ${daysOverdue} day${daysOverdue === 1 ? "" : "s"} overdue` : dueDate ? `${owed} is due on ${formatIsoDate(dueDate)}` : `${owed} is still owed`;
  return (
    <>
    <ReminderForm
      documentId={documentId}
      headline={headline}
      overdue={daysOverdue > 0}
      configured={emailConfigured()}
      sandbox={isSandboxSender(process.env.EMAIL_FROM)}
      defaultTo={client?.email ?? ""}
      defaultReplyTo={profile.email ?? ""}
      left={Math.max(0, DAILY_EMAIL_CAP - sentToday)}
      nextAllowedAt={nextAt ? nextAt.toISOString() : null}
      recent={recent.map((r) => ({ to: r.toEmail, status: r.status, at: r.createdAt.toISOString() }))}
    />
    <AutoReminderForm
      documentId={documentId}
      configured={emailConfigured()}
      hasDueDate={dueDate !== null}
      defaultTo={auto?.toEmail ?? client?.email ?? ""}
      defaultReplyTo={auto?.replyTo ?? profile.email ?? ""}
      firstAfterDays={DEFAULT_PLAN.firstAfterDays}
      everyDays={auto?.everyDays ?? DEFAULT_PLAN.everyDays}
      max={auto?.maxCount ?? DEFAULT_PLAN.max}
      auto={auto ? { active: auto.active, nextLabel: formatIsoDate(auto.nextRunDate), sentCount: auto.sentCount, max: auto.maxCount, fromClient: auto.fromClientRule, to: auto.toEmail, note: auto.note, lastSentLabel: auto.lastSentAt ? formatIsoDate(todayIst(auto.lastSentAt)) : null } : null}
    />
    </>
  );
}
