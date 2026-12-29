import { DocumentList, EmptyDocuments } from "@/components/documents/document-list";
import { StatusFilter } from "@/components/documents/status-filter";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listDocuments } from "@/lib/documents/repo";
import { isStoredStatus } from "@/lib/documents/status";

export const metadata = { title: "Quotations · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/quotations">) {
  const { status: raw } = await searchParams;
  const status = isStoredStatus(raw) ? raw : null;
  const session = await requireSession();
  const docs = await listDocuments(getDb(), session.workspaceId, "quotation", 100, status);
  return (
    <>
      <PageHeader
        title="Quotations"
        description="Line items, GST and exact totals."
        actions={can(session.role, "write") ? <ButtonLink href="/quotations/new">+ New quotation</ButtonLink> : undefined}
      />
      {(docs.length > 0 || status) && <StatusFilter base="/quotations" type="quotation" active={status} />}
      {docs.length ? (
        <DocumentList docs={docs} />
      ) : status ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          No quotations are marked this way yet.
        </p>
      ) : (
        <EmptyDocuments title="No saved quotations yet" body="Create a quotation and choose “Save to my account” to keep it here.">
          <ButtonLink href="/quotations/new">Create a quotation</ButtonLink>
        </EmptyDocuments>
      )}
    </>
  );
}
