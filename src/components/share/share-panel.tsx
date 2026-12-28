import { getDb } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { DAILY_EMAIL_CAP, emailsSentToday, listDocumentEmails } from "@/lib/email/document-mail-service";
import { emailConfigured, isSandboxSender } from "@/lib/email/send-document";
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
  return (
    <ShareLinkPanel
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
