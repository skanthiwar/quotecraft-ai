import { getDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { formatIsoDate } from "@/lib/dates";
import { DAILY_EMAIL_CAP, emailsSentToday } from "@/lib/email/document-mail-service";
import { emailConfigured, isSandboxSender } from "@/lib/email/send-document";
import { listStatementEmails } from "@/lib/email/statement-mail-service";
import { getStatementShare } from "@/lib/statements/share";
import { StatementSharePanel } from "./statement-share-panel";

/**
 * The "Share with your client" panel for the statement on screen, with everything it needs loaded on the server: the
 * saved link (if any), the client's email, the business email for replies, and the recent emails for this statement.
 */
export async function StatementShare({ workspaceId, clientId, currency, from, to }: { workspaceId: string; clientId: string; currency: string; from: string; to: string }) {
  const db = getDb();
  const period = { clientId, currency, from, to };
  const [s, client, profile, recent, sentToday] = await Promise.all([
    getStatementShare(db, workspaceId, period),
    getClient(db, workspaceId, clientId),
    getBusinessProfile(db, workspaceId),
    listStatementEmails(db, workspaceId, period),
    emailsSentToday(db, workspaceId),
  ]);
  return (
    <StatementSharePanel
      clientId={clientId}
      currency={currency}
      from={from}
      to={to}
      periodLabel={`${formatIsoDate(from)} to ${formatIsoDate(to)}`}
      share={s && { active: s.active, token: s.token, viewCount: s.viewCount, firstViewedAt: s.firstViewedAt?.toISOString() ?? null, lastViewedAt: s.lastViewedAt?.toISOString() ?? null }}
      email={{
        configured: emailConfigured(),
        sandbox: isSandboxSender(process.env.EMAIL_FROM),
        defaultTo: client?.email ?? "",
        defaultReplyTo: profile.email ?? "",
        sentToday,
        cap: DAILY_EMAIL_CAP,
        recent: recent.map((r) => ({ to: r.toEmail, status: r.status, at: r.createdAt.toISOString() })),
      }}
    />
  );
}
