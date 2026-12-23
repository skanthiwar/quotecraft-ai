import { DocumentList, EmptyDocuments } from "@/components/documents/document-list";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { listDocuments } from "@/lib/documents/repo";

export const metadata = { title: "Proposals · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  const docs = await listDocuments(getDb(), session.workspaceId, "proposal");
  return (
    <>
      <PageHeader
        title="Proposals"
        description="Structured proposals for your clients."
        actions={<ButtonLink href="/proposals/new">+ New proposal</ButtonLink>}
      />
      {docs.length ? (
        <DocumentList docs={docs} />
      ) : (
        <EmptyDocuments title="No saved proposals yet" body="Write a proposal and choose “Save to my account” to keep it here.">
          <ButtonLink href="/proposals/new">Write a proposal</ButtonLink>
        </EmptyDocuments>
      )}
    </>
  );
}
