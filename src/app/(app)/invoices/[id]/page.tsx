import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { StatusControl } from "@/components/documents/status-control";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { listClientOptions } from "@/lib/clients/repo";
import { addDays, todayIst } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { invoiceContentSchema } from "@/lib/documents/schemas";
import { invoiceDisplayStatus } from "@/lib/documents/status";

export const metadata = { title: "Invoice · QuoteCraft AI" };

export default async function Page({ params }: PageProps<"/invoices/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const session = await requireSession();
  const db = getDb();
  const [doc, profile, clients] = await Promise.all([
    getDocument(db, session.workspaceId, id, "invoice"),
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
  ]);
  const content = doc ? invoiceContentSchema.safeParse(doc.content) : null;
  if (!doc || !content?.success) notFound();

  const created = todayIst(doc.createdAt);
  const defaultDates = { issueDate: created, validUntil: addDays(created, 15) };
  const shown = invoiceDisplayStatus(doc.status, content.data.dueDate ?? null, todayIst());

  return (
    <>
      <PageHeader
        title={doc.title || "Untitled invoice"}
        description={`${doc.number ?? "Not numbered yet"} · Changes are saved when you press Save.`}
        actions={<ButtonLink href={`/invoices/new?copy=${doc.id}`} variant="secondary">Duplicate</ButtonLink>}
      />
      <div className="mb-5">
        <StatusControl id={doc.id} type="invoice" status={doc.status} shown={shown} />
        <p className="mt-1.5 text-xs text-ink-3">
          You set this yourself: mark it Paid when the money arrives. QuoteCraft does not send invoices or track payments yet.
        </p>
      </div>
      <QuotationBuilder
        kind="invoice"
        profileName={profile.businessName}
        sellerGstin={profile.gstin}
        documentId={doc.id}
        number={doc.number}
        saved={{ ...content.data, clientId: doc.clientId }}
        clients={clients}
        defaultDates={defaultDates}
      />
    </>
  );
}
