import { getDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { DAILY_EMAIL_CAP, emailsSentToday, listDocumentEmails } from "@/lib/email/document-mail-service";
import { emailConfigured, isSandboxSender } from "@/lib/email/send-document";
import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { unpaidInvoices } from "@/lib/reports/overdue";
import type { ShareMessageSeed } from "@/lib/share/share-message";
import { getShare } from "@/lib/share/repo";
import { toShareView } from "@/lib/share/view";
import { ShareLinkPanel } from "./share-link-panel";

/**
 * The "Share with your client" panel for one saved document, with everything it needs loaded on the server: the
 * link and its open count, the client's email, the business email for replies, and the recent emails.
 */
export async function SharePanel({ workspaceId, documentId, status, clientId }: { workspaceId: string; documentId: string; status: string; clientId: string | null }) {
  const db = getDb();
  const [share, client, profile, recent, sentToday] = await Promise.all([
    getShare(db, workspaceId, documentId),
    clientId ? getClient(db, workspaceId, clientId) : null,
    getBusinessProfile(db, workspaceId),
    listDocumentEmails(db, workspaceId, documentId),
    emailsSentToday(db, workspaceId),
  ]);
  // The wording for "copy message": every figure comes from saved records.
  const [doc] = await db
    .select({ type: schema.documents.type, number: schema.documents.number, clientName: schema.documents.clientName, totalMinor: schema.documents.totalMinor, currency: schema.documents.currency, content: schema.documents.content })
    .from(schema.documents)
    .where(and(eq(schema.documents.id, documentId), eq(schema.documents.workspaceId, workspaceId)))
    .limit(1);
  let message: ShareMessageSeed | undefined;
  if (doc) {
    const c = (doc.content ?? {}) as { dueDate?: string | null; validUntil?: string | null };
    const owed = doc.type === "invoice" ? (await unpaidInvoices(db, workspaceId, todayIst())).currencies.flatMap((b) => b.rows).find((x) => x.id === documentId) : undefined;
    const second = doc.type === "invoice" ? c.dueDate : doc.type === "quotation" ? c.validUntil : null;
    message = {
      kind: doc.type,
      number: doc.number,
      clientName: doc.clientName,
      business: profile.businessName,
      amount: doc.type === "proposal" ? null : doc.currency ? formatMoney(owed ? owed.balanceMinor : (doc.totalMinor ?? 0n), doc.currency) : null,
      date: second ? formatIsoDate(second) : null,
      overdueDays: owed?.daysOverdue ?? 0,
      canRemind: !!owed && owed.balanceMinor > 0n,
    };
  }
  return (
    <ShareLinkPanel
      message={message}
      documentId={documentId}
      issued={status !== "draft"}
      share={toShareView(share)}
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
