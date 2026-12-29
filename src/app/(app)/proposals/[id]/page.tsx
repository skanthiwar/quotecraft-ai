import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { SharePanel } from "@/components/share/share-panel";
import { ButtonLink } from "@/components/ui/button";
import { ProposalEditor } from "@/components/proposal/proposal-editor";
import { getDb } from "@/db";
import { getAiStatus } from "@/lib/ai/status";
import { NotAllowed } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { getBusinessProfile } from "@/lib/business/profile";
import { proposalContentSchema } from "@/lib/documents/schemas";
import { SaveAsTemplate } from "@/components/templates/save-as-template";
import { StatusControl } from "@/components/documents/status-control";
import { todayIst } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";

export const metadata = { title: "Proposal · QuoteCraft AI" };

export default async function Page({ params }: PageProps<"/proposals/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const session = await requireSession();
  if (!can(session.role, "write")) return <NotAllowed role={session.role} what="open proposals" />;
  const db = getDb();
  const [doc, profile, clients] = await Promise.all([
    getDocument(db, session.workspaceId, id, "proposal"),
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
  ]);
  const content = doc ? proposalContentSchema.safeParse(doc.content) : null;
  if (!doc || !content?.success) notFound();

  return (
    <>
      <PageHeader title={doc.title || "Untitled proposal"} description="Changes are saved when you press Save."
        actions={
          <>
            <SaveAsTemplate documentId={doc.id} suggestedName={doc.title} />
            <ButtonLink href={`/proposals/new?copy=${doc.id}`} variant="secondary">Duplicate</ButtonLink>
          </>
        }
      />
      <div className="mb-5">
        <StatusControl id={doc.id} type="proposal" status={doc.status} shown={doc.status} />
        <p className="mt-1.5 text-xs text-ink-3">You set this yourself. Mark it Sent, then use the share panel below to send it. Your client sees the last version you saved, so press Save first if you changed anything.</p>
      </div>
      <SharePanel workspaceId={session.workspaceId} documentId={doc.id} status={doc.status} clientId={doc.clientId} />
      <ProposalEditor
        ai={await getAiStatus(db, session.workspaceId, todayIst())}
        profileName={profile.businessName}
        documentId={doc.id}
        saved={{ ...content.data, clientId: doc.clientId }}
        clients={clients}
      />
    </>
  );
}
