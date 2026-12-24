import { DocumentList, EmptyDocuments } from "@/components/documents/document-list";
import { StatusFilter } from "@/components/documents/status-filter";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { listDocuments } from "@/lib/documents/repo";
import { isStatusFor, isStoredStatus } from "@/lib/documents/status";

export const metadata = { title: "Invoices · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/invoices">) {
  const { status: raw } = await searchParams;
  const status = isStoredStatus(raw) && isStatusFor("invoice", raw) ? raw : null;
  const session = await requireSession();
  const docs = await listDocuments(getDb(), session.workspaceId, "invoice", 100, status);
  return (
    <>
      <PageHeader
        title="Invoices"
        description="Bill your clients with GST-ready tax invoices. Start from an accepted quotation to carry over every line."
        actions={<ButtonLink href="/invoices/new">+ New invoice</ButtonLink>}
      />
      {(docs.length > 0 || status) && <StatusFilter base="/invoices" type="invoice" active={status} />}
      {docs.length ? (
        <DocumentList docs={docs} />
      ) : status ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          No invoices are marked this way yet.
        </p>
      ) : (
        <EmptyDocuments
          title="No invoices yet"
          body="Open a saved quotation and choose “Create invoice” to bill it in one click, or start a blank invoice."
        >
          <ButtonLink href="/invoices/new">Create an invoice</ButtonLink>
        </EmptyDocuments>
      )}
    </>
  );
}
