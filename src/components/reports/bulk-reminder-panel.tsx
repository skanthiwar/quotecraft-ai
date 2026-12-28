import { getDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { BULK_MAX, bulkCandidates } from "@/lib/email/bulk-reminders";
import { DAILY_EMAIL_CAP, emailsSentToday } from "@/lib/email/document-mail-service";
import { emailConfigured, isSandboxSender } from "@/lib/email/send-document";
import { formatMoney } from "@/lib/money";
import type { UnpaidReport } from "@/lib/reports/overdue";
import { BulkReminderForm } from "./bulk-reminder-form";

/**
 * "Remind several clients at once" on the unpaid invoices page. Loads on the server: each invoice's saved client email,
 * whether a reminder can go now, the business email for replies, and how many emails are left today. The browser is only
 * ever given ids to send, never addresses to choose.
 */
export async function BulkReminderPanel({ workspaceId, report, onlyOverdue }: { workspaceId: string; report: UnpaidReport; onlyOverdue: boolean }) {
  const db = getDb();
  const rows = report.currencies.flatMap((b) => b.rows.filter((r) => !onlyOverdue || r.overdue).map((r) => ({ r, currency: b.currency })));
  if (rows.length === 0) return null;
  const [cands, profile, sentToday] = await Promise.all([bulkCandidates(db, workspaceId, rows.map((x) => x.r.id)), getBusinessProfile(db, workspaceId), emailsSentToday(db, workspaceId)]);
  return (
    <BulkReminderForm
      configured={emailConfigured()}
      sandbox={isSandboxSender(process.env.EMAIL_FROM)}
      defaultReplyTo={profile.email ?? ""}
      left={Math.max(0, DAILY_EMAIL_CAP - sentToday)}
      max={BULK_MAX}
      items={rows.slice(0, 100).map(({ r, currency }) => {
        const c = cands.get(r.id);
        return {
          id: r.id,
          number: r.number || "No number",
          clientName: r.clientName,
          email: c?.email ?? null,
          clientId: c?.clientId ?? null,
          currency,
          blocked: c?.blocked ?? "no_email",
          balance: formatMoney(r.balanceMinor, currency),
          overdue: r.overdue,
          daysOverdue: r.daysOverdue,
        };
      })}
    />
  );
}
