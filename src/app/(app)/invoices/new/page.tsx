import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { QuotationBuilder, type SavedQuotation } from "@/components/quotation/quotation-builder";
import { getDb } from "@/db";
import { NotAllowed } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { startingDueDate, startingForm } from "@/lib/business/defaults";
import { getBusinessProfile, getDocumentDefaults } from "@/lib/business/profile";
import { listClientOptions } from "@/lib/clients/repo";
import { addDays, todayIst } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { invoiceContentSchema, quotationContentSchema } from "@/lib/documents/schemas";
import { withoutRate } from "@/lib/quotation/compute-form";

export const metadata = { title: "New invoice · QuoteCraft AI" };

export default async function NewInvoicePage({ searchParams }: PageProps<"/invoices/new">) {
  const session = await requireSession();
  if (!can(session.role, "write")) return <NotAllowed role={session.role} what="create invoices" />;
  const db = getDb();
  const [profile, clients, query, defaults] = await Promise.all([
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
    searchParams,
    getDocumentDefaults(db, session.workspaceId),
  ]);
  const uuid = (v: unknown) => (typeof v === "string" && z.uuid().safeParse(v).success ? v : null);
  const today = todayIst();
  // For an invoice the builder's second date is the due date.
  const defaultDates = { issueDate: today, validUntil: startingDueDate(today, defaults, addDays) };

  let start: SavedQuotation | undefined;
  let note: string | null = null;

  // ?from=<quotation id>: bill a saved quotation. Lines, GST, discount, notes and client carry over; the
  // numbers are recomputed by the server when saved, exactly like any other invoice.
  const fromId = uuid(query.from);
  if (fromId) {
    const source = await getDocument(db, session.workspaceId, fromId, "quotation");
    const content = source ? quotationContentSchema.safeParse(source.content) : null;
    if (source && content?.success) {
      start = {
        clientId: source.clientId,
        clientName: content.data.clientName,
        title: content.data.title,
        notes: content.data.notes,
        form: withoutRate(content.data.form),
        reference: source.number ? `Quotation ${source.number}` : undefined,
        issueDate: today,
        dueDate: defaultDates.validUntil,
      };
      note = `Created from ${source.number ?? "your quotation"}. Check the lines, then save it as a draft. It gets its invoice number when you mark it Sent.`;
    }
  }

  // ?copy=<invoice id>: a new invoice from an earlier one (fresh number and dates when saved).
  const copyId = uuid(query.copy);
  if (!start && copyId) {
    const source = await getDocument(db, session.workspaceId, copyId, "invoice");
    const content = source ? invoiceContentSchema.safeParse(source.content) : null;
    if (source && content?.success) {
      start = {
        ...content.data,
        form: withoutRate(content.data.form),
        clientId: source.clientId,
        title: content.data.title ? `Copy of ${content.data.title}`.slice(0, 160) : "",
        reference: undefined,
        issueDate: today,
        dueDate: defaultDates.validUntil,
      };
      note = "A copy of an earlier invoice. It gets its own number when you mark it Sent.";
    }
  }

  // A client picked from their page (?client=<id>), only if they are in this workspace.
  const wanted = uuid(query.client);
  const initialClient = start ? undefined : clients.find((c) => c.id === wanted);

  return (
    <>
      <PageHeader
        title="New invoice"
        description={note ?? "Add line items and see exact GST totals as you type. It gets an invoice number when you mark it Sent."}
      />
      <QuotationBuilder
        kind="invoice"
        profileName={profile.businessName}
        sellerGstin={profile.gstin}
        clients={clients}
        initialClient={initialClient}
        saved={start}
        defaultDates={defaultDates}
        startForm={startingForm(defaults)}
      />
    </>
  );
}
