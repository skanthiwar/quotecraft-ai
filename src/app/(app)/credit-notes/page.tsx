import { DocumentList, EmptyDocuments } from "@/components/documents/document-list";
import { StatusFilter } from "@/components/documents/status-filter";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { listDocuments } from "@/lib/documents/repo";
import { irnBadges } from "@/lib/einvoice/record";
import { isStatusFor, isStoredStatus } from "@/lib/documents/status";

export const metadata = { title: "Credit notes · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/credit-notes">) {
  const { status: raw } = await searchParams;
  const status = isStoredStatus(raw) && isStatusFor("credit_note", raw) ? raw : null;
  const session = await requireSession();
  const docs = await listDocuments(getDb(), session.workspaceId, "credit_note", 100, status);
  const irn = await irnBadges(getDb(), session.workspaceId, docs);
  return (
    <>
      <PageHeader
        title="Credit notes"
        description="Reduce what a client owes after you have issued an invoice: a refund, a returned item or a discount agreed later."
        actions={<ButtonLink href="/invoices" variant="secondary">Go to invoices</ButtonLink>}
      />
      {(docs.length > 0 || status) && <StatusFilter base="/credit-notes" type="credit_note" active={status} />}
      {docs.length ? (
        <DocumentList docs={docs} irn={irn} />
      ) : status ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">No credit notes are marked this way yet.</p>
      ) : (
        <EmptyDocuments title="No credit notes yet" body="Open a saved invoice and choose “Create credit note” to adjust it. The lines carry over; keep only what you are crediting.">
          <ButtonLink href="/invoices">Open your invoices</ButtonLink>
        </EmptyDocuments>
      )}
    </>
  );
}
