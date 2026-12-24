import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { getBusinessProfile } from "@/lib/business/profile";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";

export const metadata = { title: "New quotation · QuoteCraft AI" };

export default async function NewQuotationPage({ searchParams }: PageProps<"/quotations/new">) {
  const session = await requireSession();
  const db = getDb();
  const [profile, clients, query] = await Promise.all([
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
    searchParams,
  ]);
  // ?client=<id> (from a client's page) pre-selects them. Only accepted if they are in this workspace.
  const wanted = typeof query.client === "string" && z.uuid().safeParse(query.client).success ? query.client : null;
  const initialClient = clients.find((c) => c.id === wanted);
  return (
    <>
      <PageHeader
        title="New quotation"
        description="Add line items and see exact GST totals as you type."
      />
      <QuotationBuilder profileName={profile.businessName} clients={clients} initialClient={initialClient} />
    </>
  );
}
