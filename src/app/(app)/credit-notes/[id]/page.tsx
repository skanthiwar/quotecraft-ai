import Link from "next/link";
import { ShareLinkPanel } from "@/components/share/share-link-panel";
import { getShare } from "@/lib/share/repo";
import { toShareView } from "@/lib/share/view";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { StatusControl } from "@/components/documents/status-control";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";
import { getDb } from "@/db";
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

  return (
    <>
      <PageHeader
        title={doc.title || "Untitled credit note"}
        description={`${doc.number ?? "Not numbered yet"} · Changes are saved when you press Save.`}
      />
      <div className="mb-5">
        <StatusControl id={doc.id} type="credit_note" status={doc.status} shown={doc.status} />
        <p className="mt-1.5 text-xs text-ink-3">
          Only an <strong>issued</strong> credit note lowers what the client owes (shown as Sent). Drafts and cancelled ones do not.
          {invoice && (
            <>
              {" "}Against{" "}
              <Link href={`/invoices/${invoice.id}`} className="font-semibold text-indigo hover:underline">{invoice.number ?? "the invoice"}</Link>.
            </>
          )}
        </p>
      </div>
      {doc.status !== "void" && <ShareLinkPanel documentId={doc.id} issued={doc.status !== "draft"} share={toShareView(await getShare(db, session.workspaceId, doc.id))} />}
      <QuotationBuilder
        kind="credit_note"
        profileName={profile.businessName}
        sellerGstin={profile.gstin}
        documentId={doc.id}
        number={doc.number}
        saved={{ ...content.data, clientId: doc.clientId }}
        clients={clients}
        defaultDates={{ issueDate: today, validUntil: today }}
      />
    </>
  );
}
