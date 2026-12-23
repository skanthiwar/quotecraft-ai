import { DocumentList, EmptyDocuments } from "@/components/documents/document-list";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { listDocuments } from "@/lib/documents/repo";

export const metadata = { title: "Quotations · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  const docs = await listDocuments(getDb(), session.workspaceId, "quotation");
  return (
    <>
      <PageHeader
        title="Quotations"
        description="Line items, GST and exact totals."
        actions={<ButtonLink href="/quotations/new">+ New quotation</ButtonLink>}
      />
      {docs.length ? (
        <DocumentList docs={docs} />
      ) : (
        <EmptyDocuments title="No saved quotations yet" body="Create a quotation and choose “Save to my account” to keep it here.">
          <ButtonLink href="/quotations/new">Create a quotation</ButtonLink>
        </EmptyDocuments>
      )}
    </>
  );
}
