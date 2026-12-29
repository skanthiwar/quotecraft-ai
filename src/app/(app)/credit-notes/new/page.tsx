import { z } from "zod";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";
import { getDb } from "@/db";
import { NotAllowed } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { invoiceContentSchema } from "@/lib/documents/schemas";

export const metadata = { title: "New credit note · QuoteCraft AI" };

export default async function NewCreditNotePage({ searchParams }: PageProps<"/credit-notes/new">) {
  const session = await requireSession();
  if (!can(session.role, "write")) return <NotAllowed role={session.role} what="create credit notes" />;
  const db = getDb();
  const query = await searchParams;
  // A credit note always belongs to an invoice, so it is only started from one.
  const from = typeof query.from === "string" && z.uuid().safeParse(query.from).success ? query.from : null;
  const source = from ? await getDocument(db, session.workspaceId, from, "invoice") : null;
  const content = source ? invoiceContentSchema.safeParse(source.content) : null;
  if (!source || !content?.success) redirect("/invoices");

  const [profile, clients] = await Promise.all([getBusinessProfile(db, session.workspaceId), listClientOptions(db, session.workspaceId)]);
  const today = todayIst();
  const saved = {
    invoiceId: source.id,
    clientId: source.clientId,
    clientName: content.data.clientName,
    title: content.data.title,
    notes: "",
    form: content.data.form,
    reference: source.number ? `Invoice ${source.number}` : undefined,
    issueDate: today,
  };
  return (
    <>
      <PageHeader
        title="New credit note"
        description={`Against ${source.number ?? "your invoice"}. The lines are copied from the invoice: remove or lower anything you are not crediting. The total cannot be more than the invoice.`}
      />
      <QuotationBuilder
        kind="credit_note"
        profileName={profile.businessName}
        sellerGstin={profile.gstin}
        clients={clients}
        saved={saved}
        defaultDates={{ issueDate: today, validUntil: today }}
      />
    </>
  );
}
