import { ClientResponsePanel } from "@/components/share/client-response-panel";
import { SharePanel } from "@/components/share/share-panel";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink } from "@/components/ui/button";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";
import { getDb } from "@/db";
import { getAiStatus } from "@/lib/ai/status";
import { ViewOnlyBanner } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { listClientOptions } from "@/lib/clients/repo";
import { addDays, todayIst } from "@/lib/dates";
import { SaveAsTemplate } from "@/components/templates/save-as-template";
import { StatusControl } from "@/components/documents/status-control";
import { getDocument } from "@/lib/documents/repo";
import { displayStatus } from "@/lib/documents/status";
import { quotationContentSchema } from "@/lib/documents/schemas";

export const metadata = { title: "Quotation · QuoteCraft AI" };

export default async function Page({ params }: PageProps<"/quotations/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const session = await requireSession();
  const db = getDb();
  const [doc, profile, clients] = await Promise.all([
    getDocument(db, session.workspaceId, id, "quotation"),
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
  ]);
  const content = doc ? quotationContentSchema.safeParse(doc.content) : null;
  if (!doc || !content?.success) notFound();

  // Quotations saved before dates were editable: show the day they were created, valid for 30 days.
  const created = todayIst(doc.createdAt);
  const defaultDates = { issueDate: created, validUntil: addDays(created, 30) };

  const shown = displayStatus(doc.status, content.data.validUntil ?? defaultDates.validUntil, todayIst());

  if (!can(session.role, "write")) {
    return (
      <>
        <PageHeader title={doc.title || "Untitled quotation"} description={doc.number ?? "Not numbered yet"} />
        <ViewOnlyBanner />
        <QuotationBuilder viewOnly profileName={profile.businessName} sellerGstin={profile.gstin} documentId={doc.id} number={doc.number} currencyLocked saved={{ ...content.data, clientId: doc.clientId }} clients={clients} defaultDates={defaultDates} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={doc.title || "Untitled quotation"}
        description={`${doc.number ?? "Not numbered yet"} · Changes are saved when you press Save.`}
        actions={
          <>
            <SaveAsTemplate documentId={doc.id} suggestedName={doc.title} />
            <ButtonLink href={`/quotations/new?copy=${doc.id}`} variant="secondary">Duplicate</ButtonLink>
            <ButtonLink href={`/invoices/new?from=${doc.id}`}>Create invoice</ButtonLink>
          </>
        }
      />
      <div className="mb-5">
        <StatusControl id={doc.id} type="quotation" status={doc.status} shown={shown} />
        <p className="mt-1.5 text-xs text-ink-3">You set this yourself. To send the quotation, use the share panel below: it can email your client the link and the PDF.</p>
      </div>
      <ClientResponsePanel workspaceId={session.workspaceId} documentId={doc.id} updatedAt={doc.updatedAt} />
      {doc.status !== "void" && <SharePanel workspaceId={session.workspaceId} documentId={doc.id} status={doc.status} clientId={doc.clientId} />}
      <QuotationBuilder
        ai={await getAiStatus(db, session.workspaceId, todayIst())}
        profileName={profile.businessName}
        sellerGstin={profile.gstin}
        documentId={doc.id}
        number={doc.number}
        currencyLocked={doc.status !== "draft"}
        saved={{ ...content.data, clientId: doc.clientId }}
        clients={clients}
        defaultDates={defaultDates}
      />
    </>
  );
}
