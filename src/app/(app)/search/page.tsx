import { Search } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { DocumentList } from "@/components/documents/document-list";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { cleanQuery, MAX_QUERY_LENGTH, searchWorkspace } from "@/lib/search";

export const metadata = { title: "Search · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/search">) {
  const q = cleanQuery((await searchParams).q);
  const session = await requireSession();
  const results = q ? await searchWorkspace(getDb(), session.workspaceId, q) : null;
  const none = results && results.documents.length === 0 && results.clients.length === 0;

  return (
    <>
      <PageHeader title="Search" description="Find a quotation, proposal or client by name, title or number." />
      <form action="/search" role="search" className="relative mb-6 max-w-xl">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          type="search"
          name="q"
          defaultValue={q}
          maxLength={MAX_QUERY_LENGTH}
          aria-label="Search documents and clients"
          placeholder="e.g. Sample Retail, QT-2026-0001, website…"
          className="h-11 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm placeholder:text-ink-3"
        />
      </form>

      {none && (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          Nothing matches “{q}”. Try part of a client name, a document title or a number like QT-2026-0001.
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
