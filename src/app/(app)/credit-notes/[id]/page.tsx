import Link from "next/link";
import { EinvoicePanel } from "@/components/einvoice/einvoice-panel";
import { einvoicePanelState } from "@/lib/einvoice/panel";
import { SharePanel } from "@/components/share/share-panel";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { StatusControl } from "@/components/documents/status-control";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";
import { getDb } from "@/db";
import { ViewOnlyBanner } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { creditNoteContentSchema } from "@/lib/documents/schemas";

export const metadata = { title: "Credit note · QuoteCraft AI" };

export default async function Page({ params }: PageProps<"/credit-notes/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const session = await requireSession();
  const db = getDb();
  const [doc, profile, clients] = await Promise.all([
    getDocument(db, session.workspaceId, id, "credit_note"),
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
  ]);
  const content = doc ? creditNoteContentSchema.safeParse(doc.content) : null;
  if (!doc || !content?.success) notFound();
  const invoice = await getDocument(db, session.workspaceId, content.data.invoiceId, "invoice");
  const today = todayIst(doc.createdAt);
  const einv = await einvoicePanelState(db, session.workspaceId, doc.id, can(session.role, "write"));
  const locked = !!einv?.state.record;

  if (!can(session.role, "write")) {
    return (
      <>
        <PageHeader title={doc.title || "Untitled credit note"} description={doc.number ?? "No number yet"} />
        <ViewOnlyBanner />
        {einv && <EinvoicePanel state={{ ...einv.state, canRecord: false }} notApplicable={einv.notApplicable} />}
        <QuotationBuilder kind="credit_note" viewOnly profileName={profile.businessName} sellerGstin={profile.gstin} documentId={doc.id} number={doc.number} currencyLocked saved={{ ...content.data, clientId: doc.clientId }} clients={clients} defaultDates={{ issueDate: today, validUntil: today }} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={doc.title || "Untitled credit note"}
        description={`${doc.number ?? (doc.status === "draft" ? "No number yet: it gets one when you mark it Sent" : "Not numbered yet")} · Changes are saved when you press Save.`}
      />
      <div className="mb-5">
        <StatusControl id={doc.id} type="credit_note" status={doc.status} shown={doc.status} />
        <p className="mt-1.5 text-xs text-ink-3">
          Only an <strong>issued</strong> credit note lowers what the client owes (shown as Sent). Drafts and cancelled ones do not.
          {invoice && (
            <>
              {" "}Against{" "}
              <Link href={`/invoices/${invoice.id}`} className="font-semibold text-link hover:text-link-hover hover:underline">{invoice.number ?? "the invoice"}</Link>.
            </>
          )}
        </p>
      </div>
      {einv && <EinvoicePanel state={einv.state} notApplicable={einv.notApplicable} />}
      {doc.status !== "void" && <SharePanel workspaceId={session.workspaceId} documentId={doc.id} status={doc.status} clientId={doc.clientId} />}
      <QuotationBuilder
        kind="credit_note"
        profileName={profile.businessName}
        sellerGstin={profile.gstin}
        documentId={doc.id}
        number={doc.number}
        viewOnly={locked}
        saved={{ ...content.data, clientId: doc.clientId }}
        clients={clients}
        defaultDates={{ issueDate: today, validUntil: today }}
      />
    </>
  );
}
