import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { ClientForm } from "@/components/clients/client-form";
import { ClientPortal } from "@/components/portal/client-portal";
import { ClientRemindersPanel } from "@/components/clients/client-reminders-panel";
import { DocumentList } from "@/components/documents/document-list";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { getClient } from "@/lib/clients/repo";
import { listDocumentsForClient } from "@/lib/documents/repo";

export const metadata = { title: "Client · QuoteCraft AI" };

export default async function Page({ params }: PageProps<"/clients/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const session = await requireSession();
  const db = getDb();
  const [client, docs] = await Promise.all([
    getClient(db, session.workspaceId, id),
    listDocumentsForClient(db, session.workspaceId, id),
  ]);
  if (!client) notFound();

  return (
    <>
      <PageHeader
        title={client.name}
        description="Edit their details, or write something new for them."
        actions={
          <>
            <ButtonLink href={`/clients/${client.id}/statement`} variant="secondary">Statement</ButtonLink>
            {can(session.role, "write") && <ButtonLink href={`/quotations/new?client=${client.id}`} variant="secondary">New quotation</ButtonLink>}
            {can(session.role, "write") && <ButtonLink href={`/proposals/new?client=${client.id}`}>New proposal</ButtonLink>}
          </>
        }
      />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <ClientForm
          clientId={client.id}
          viewOnly={!can(session.role, "write")}
          canDelete={can(session.role, "delete")}
          initial={{
            name: client.name,
            email: client.email ?? "",
            phone: client.phone ?? "",
            gstin: client.gstin ?? "",
            address: client.address ?? "",
            city: client.city ?? "",
            state: client.state ?? "",
            pincode: client.pincode ?? "",
            notes: client.notes ?? "",
            currency: client.currency ?? "",
          }}
        />
        <div className="min-w-0">
        {can(session.role, "write") && <ClientPortal workspaceId={session.workspaceId} clientId={client.id} />}
        {can(session.role, "automation") && <ClientRemindersPanel workspaceId={session.workspaceId} clientId={client.id} />}
        <section aria-label="Documents for this client" className="min-w-0">
          <h2 className="mb-3 text-lg font-bold">Documents</h2>
          {docs.length ? (
            <DocumentList docs={docs} compact />
          ) : (
            <p className="rounded-lg border border-dashed border-border bg-surface p-6 text-center text-sm text-ink-2">
              Nothing written for this client yet.
            </p>
          )}
        </section>
        </div>
      </div>
    </>
  );
}
