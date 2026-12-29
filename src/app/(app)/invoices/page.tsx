import { DocumentList, EmptyDocuments } from "@/components/documents/document-list";
import { StatusFilter } from "@/components/documents/status-filter";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listDocuments } from "@/lib/documents/repo";
import { irnBadges } from "@/lib/einvoice/record";
import { listSchedules } from "@/lib/recurring/repo";
import { frequencyLabels } from "@/lib/recurring/schedule";
import Link from "next/link";
import { formatIsoDate } from "@/lib/dates";
import { isStatusFor, isStoredStatus } from "@/lib/documents/status";

export const metadata = { title: "Invoices · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/invoices">) {
  const { status: raw } = await searchParams;
  const status = isStoredStatus(raw) && isStatusFor("invoice", raw) ? raw : null;
  const session = await requireSession();
  const [docs, schedules] = await Promise.all([listDocuments(getDb(), session.workspaceId, "invoice", 100, status), listSchedules(getDb(), session.workspaceId)]);
  const irn = await irnBadges(getDb(), session.workspaceId, docs);
  return (
    <>
      <PageHeader
        title="Invoices"
        description="Bill your clients with GST-ready tax invoices. Start from an accepted quotation to carry over every line."
        actions={
          <>
            <ButtonLink href="/reports/overdue" variant="secondary">Unpaid invoices</ButtonLink>
            <ButtonLink href="/reports/gst" variant="secondary">GST sales register</ButtonLink>
            <ButtonLink href="/reports/gstr1" variant="secondary">GSTR-1 preparation</ButtonLink>
            <ButtonLink href="/reports/profit" variant="secondary">Money in and out</ButtonLink>
            {can(session.role, "write") && <ButtonLink href="/invoices/new">+ New invoice</ButtonLink>}
          </>
        }
      />
      {(docs.length > 0 || status) && <StatusFilter base="/invoices" type="invoice" active={status} />}
      {docs.length ? (
        <DocumentList docs={docs} irn={irn} />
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
      {schedules.length > 0 && !status && (
        <section aria-label="Repeating invoices" className="mt-8">
          <h2 className="text-lg font-bold">Repeating invoices</h2>
          <p className="mt-1 text-xs text-ink-3">Each one creates a draft on its dates. Open the invoice to pause or stop it.</p>
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-surface">
            {schedules.map(({ schedule: s, number, title, clientName }) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <Link href={`/invoices/${s.sourceDocumentId}`} className="min-w-0 flex-1 basis-48 font-semibold hover:text-indigo">
                  <span className="block truncate">{title || clientName || "Untitled invoice"}</span>
                  <span className="num block truncate text-xs font-normal text-ink-3">{number ?? "No number yet"} · {clientName}</span>
                </Link>
                <span className="text-xs text-ink-2">{frequencyLabels[s.frequency]}</span>
                <span className="text-xs text-ink-3">{s.active ? `Next ${formatIsoDate(s.nextRunDate)}` : "Paused or finished"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
