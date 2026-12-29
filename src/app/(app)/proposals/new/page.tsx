import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { ProposalEditor, type SavedProposal } from "@/components/proposal/proposal-editor";
import { getDb } from "@/db";
import { getAiStatus } from "@/lib/ai/status";
import { NotAllowed } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { proposalContentSchema } from "@/lib/documents/schemas";
import { resolveTemplate } from "@/lib/templates/repo";

export const metadata = { title: "New proposal · QuoteCraft AI" };

export default async function NewProposalPage({ searchParams }: PageProps<"/proposals/new">) {
  const session = await requireSession();
  if (!can(session.role, "write")) return <NotAllowed role={session.role} what="write proposals" />;
  const db = getDb();
  const [profile, clients, query] = await Promise.all([
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
    searchParams,
  ]);
  const uuid = (v: unknown) => (typeof v === "string" && z.uuid().safeParse(v).success ? v : null);

  // ?client=<id> (from a client's page) pre-selects them. Only accepted if they are in this workspace.
  const wanted = uuid(query.client);
  const initialClient = clients.find((c) => c.id === wanted);

  // ?copy=<id> starts a NEW proposal from an existing one.
  let copyOf: SavedProposal | undefined;
  const copyId = uuid(query.copy);
  if (copyId) {
    const source = await getDocument(db, session.workspaceId, copyId, "proposal");
    const content = source ? proposalContentSchema.safeParse(source.content) : null;
    if (source && content?.success) {
      copyOf = {
        ...content.data,
        clientId: source.clientId,
        title: content.data.title ? `Copy of ${content.data.title}`.slice(0, 160) : "",
      };
    }
  }

  // ?template=<builtin:id | uuid> starts from a template (no client). Unknown ids are ignored.
  let fromTemplate: { name: string; doc: SavedProposal } | undefined;
  if (!copyOf && typeof query.template === "string") {
    const tpl = await resolveTemplate(db, session.workspaceId, "proposal", query.template);
    if (tpl) {
      const hints = tpl.placeholders.sections ?? {};
      fromTemplate = {
        name: tpl.name,
        doc: { ...tpl.content, clientName: "", clientId: null, sections: tpl.content.sections.map((x) => ({ ...x, hint: hints[x.id] })) },
      };
    }
  }

  return (
    <>
      <PageHeader
        title="New proposal"
        description={fromTemplate ? `Started from the “${fromTemplate.name}” template. Edit each section for this client.` : copyOf ? "A copy of an earlier proposal. Save it to keep it as a new document." : "Write each section, reorder them, preview the document and export a PDF."}
      />
      <ProposalEditor
        ai={await getAiStatus(db, session.workspaceId, todayIst())}
        profileName={profile.businessName}
        clients={clients}
        initialClient={copyOf ? undefined : initialClient}
        saved={copyOf ?? fromTemplate?.doc}
      />
    </>
  );
}
