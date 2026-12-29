import { Mail, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { EmptyDocuments } from "@/components/documents/document-list";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listClients } from "@/lib/clients/repo";

export const metadata = { title: "Clients · QuoteCraft AI" };

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";

export default async function Page() {
  const session = await requireSession();
  const clients = await listClients(getDb(), session.workspaceId);
  return (
    <>
      <PageHeader
        title="Clients"
        description="Your clients and the documents you have written for them."
        actions={can(session.role, "write") ? <ButtonLink href="/clients/new">+ New client</ButtonLink> : undefined}
      />
      {clients.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => (
            <li key={c.id} className="min-w-0">
              <Link
                href={`/clients/${c.id}`}
                className="group block h-full rounded-lg border border-border bg-surface p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-indigo/40 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0"
              >
                <div className="flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-lavender text-sm font-bold text-indigo-hover">
                    {initials(c.name)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold group-hover:text-indigo">{c.name}</span>
                    <span className="block text-xs text-ink-3">
                      {c.documentCount} {c.documentCount === 1 ? "document" : "documents"}
                    </span>
                  </span>
                </div>
                <dl className="mt-4 grid gap-1.5 text-xs text-ink-2">
                  {c.email && (
                    <div className="flex min-w-0 items-center gap-2"><Mail className="size-3.5 shrink-0 text-ink-3" aria-hidden /><dd className="truncate">{c.email}</dd></div>
                  )}
                  {c.phone && (
                    <div className="flex min-w-0 items-center gap-2"><Phone className="size-3.5 shrink-0 text-ink-3" aria-hidden /><dd className="truncate">{c.phone}</dd></div>
                  )}
                  {(c.city || c.state) && (
                    <div className="flex min-w-0 items-center gap-2"><MapPin className="size-3.5 shrink-0 text-ink-3" aria-hidden /><dd className="truncate">{[c.city, c.state].filter(Boolean).join(", ")}</dd></div>
                  )}
                  {!c.email && !c.phone && !c.city && !c.state && <dd className="text-ink-3">No contact details yet</dd>}
                </dl>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyDocuments title="No clients yet" body="Add a client once, then pick them whenever you write a quotation or proposal.">
          <ButtonLink href="/clients/new">Add your first client</ButtonLink>
        </EmptyDocuments>
      )}
    </>
  );
}
