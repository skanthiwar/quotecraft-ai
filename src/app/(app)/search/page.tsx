import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { SearchBox } from "@/components/app/search-box";
import { DocumentList } from "@/components/documents/document-list";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { matchPages, pagesForRole } from "@/lib/page-search";
import { cleanQuery, MAX_QUERY_LENGTH, searchWorkspace } from "@/lib/search";

export const metadata = { title: "Search · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/search">) {
  const q = cleanQuery((await searchParams).q);
  const session = await requireSession();
  const results = q ? await searchWorkspace(getDb(), session.workspaceId, q) : null;
  const allowedPages = pagesForRole(session.role);
  const pageMatches = q ? matchPages(allowedPages, q, 5) : [];
  const none = results && results.documents.length === 0 && results.clients.length === 0 && pageMatches.length === 0;

  return (
    <>
      <PageHeader title="Search" description="Find a quotation, proposal or client by name, title or number, or jump straight to a page." />
      <div className="mb-6 max-w-xl">
        <SearchBox pages={allowedPages} variant="page" defaultValue={q} maxLength={MAX_QUERY_LENGTH} />
      </div>

      {pageMatches.length > 0 && (
        <section aria-label="Go to" className="mb-8">
          <h2 className="mb-3 text-lg font-bold">Go to</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
            {pageMatches.map((p) => (
              <li key={p.href}>
                <Link href={p.href} className="group flex min-h-14 items-center gap-3 p-4 hover:bg-lavender-soft">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{p.label}</span>
                    <span className="block truncate text-xs text-ink-3">{p.hint}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-ink-3 group-hover:text-ink" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {none && (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          Nothing matches “{q}”. Try part of a client name, a document title, a number like QT-2026-0001, or a page name like invoices.
        </p>
      )}
      {results && results.documents.length > 0 && (
        <section aria-label="Documents" className="mb-8">
          <h2 className="mb-3 text-lg font-bold">Documents</h2>
          <DocumentList docs={results.documents} compact />
        </section>
      )}
      {results && results.clients.length > 0 && (
        <section aria-label="Clients">
          <h2 className="mb-3 text-lg font-bold">Clients</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
            {results.clients.map((cl) => (
              <li key={cl.id}>
                <Link href={`/clients/${cl.id}`} className="block p-4 hover:bg-lavender-soft">
                  <span className="block truncate text-sm font-semibold">{cl.name}</span>
                  <span className="block truncate text-xs text-ink-3">
                    {[cl.email, [cl.city, cl.state].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || "No contact details yet"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
