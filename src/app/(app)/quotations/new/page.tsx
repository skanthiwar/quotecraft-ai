import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { QuotationBuilder, type SavedQuotation } from "@/components/quotation/quotation-builder";
import { getDb } from "@/db";
import { getAiStatus } from "@/lib/ai/status";
import { NotAllowed } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { startingForm } from "@/lib/business/defaults";
import { getBusinessProfile, getDocumentDefaults } from "@/lib/business/profile";
import { listClientOptions } from "@/lib/clients/repo";
import { addDays, todayIst } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { quotationContentSchema } from "@/lib/documents/schemas";
import { withoutRate } from "@/lib/quotation/compute-form";
import type { Placeholders } from "@/lib/templates/builtin";
import { resolveTemplate } from "@/lib/templates/repo";

export const metadata = { title: "New quotation · QuoteCraft AI" };

export default async function NewQuotationPage({ searchParams }: PageProps<"/quotations/new">) {
  const session = await requireSession();
  if (!can(session.role, "write")) return <NotAllowed role={session.role} what="create quotations" />;
  const db = getDb();
  const [profile, clients, query, defaults] = await Promise.all([
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
    searchParams,
    getDocumentDefaults(db, session.workspaceId),
  ]);
  const uuid = (v: unknown) => (typeof v === "string" && z.uuid().safeParse(v).success ? v : null);

  // ?client=<id> (from a client's page) pre-selects them. Only accepted if they are in this workspace.
  const wanted = uuid(query.client);
  const initialClient = clients.find((c) => c.id === wanted);

  // ?copy=<id> starts a NEW quotation from an existing one (fresh number and dates when saved).
  const today = todayIst();
  const defaultDates = { issueDate: today, validUntil: addDays(today, 30) };
  let copyOf: SavedQuotation | undefined;
  const copyId = uuid(query.copy);
  if (copyId) {
    const source = await getDocument(db, session.workspaceId, copyId, "quotation");
    const content = source ? quotationContentSchema.safeParse(source.content) : null;
    if (source && content?.success) {
      copyOf = {
        ...content.data,
        form: withoutRate(content.data.form),
        clientId: source.clientId,
        title: content.data.title ? `Copy of ${content.data.title}`.slice(0, 160) : "",
        issueDate: defaultDates.issueDate,
        validUntil: defaultDates.validUntil,
      };
    }
  }

  // ?template=<builtin:id | uuid> starts from a template (no client, fresh dates). Unknown ids are ignored.
  let fromTemplate: { name: string; doc: SavedQuotation; placeholders: Placeholders } | undefined;
  if (!copyOf && typeof query.template === "string") {
    const tpl = await resolveTemplate(db, session.workspaceId, "quotation", query.template);
    if (tpl) fromTemplate = { name: tpl.name, placeholders: tpl.placeholders, doc: { ...tpl.content, form: withoutRate(tpl.content.form), clientName: "", clientId: null, ...defaultDates } };
  }
  const startedFrom = copyOf ?? fromTemplate?.doc;

  return (
    <>
      <PageHeader
        title="New quotation"
        description={fromTemplate ? `Started from the “${fromTemplate.name}” template. Fill in the rates and the client.` : copyOf ? "A copy of an earlier quotation. It gets its own number when you save it." : "Add line items and see exact GST totals as you type."}
      />
      <QuotationBuilder
        ai={await getAiStatus(db, session.workspaceId, todayIst())}
        profileName={profile.businessName}
        sellerGstin={profile.gstin}
        clients={clients}
        initialClient={copyOf ? undefined : initialClient}
        saved={startedFrom}
        placeholders={fromTemplate?.placeholders}
        defaultDates={defaultDates}
        startForm={startingForm(defaults)}
      />
    </>
  );
}
