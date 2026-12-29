import { DocumentList, EmptyDocuments } from "@/components/documents/document-list";
import { StatusFilter } from "@/components/documents/status-filter";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listDocuments } from "@/lib/documents/repo";
import { isStoredStatus } from "@/lib/documents/status";

export const metadata = { title: "Proposals · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/proposals">) {
  const { status: raw } = await searchParams;
  const status = isStoredStatus(raw) ? raw : null;
  const session = await requireSession();
  const docs = await listDocuments(getDb(), session.workspaceId, "proposal", 100, status);
  return (
    <>
      <PageHeader
        title="Proposals"
        description="Structured proposals for your clients."
        actions={can(session.role, "write") ? <ButtonLink href="/proposals/new">+ New proposal</ButtonLink> : undefined}
      />
      {(docs.length > 0 || status) && <StatusFilter base="/proposals" type="proposal" active={status} />}
      {docs.length ? (
        <DocumentList docs={docs} />
      ) : status ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          No proposals are marked this way yet.
        </p>
      ) : (
        <EmptyDocuments title="No saved proposals yet" body="Write a proposal and choose “Save to my account” to keep it here.">
          <ButtonLink href="/proposals/new">Write a proposal</ButtonLink>
        </EmptyDocuments>
      )}
    </>
  );
}
