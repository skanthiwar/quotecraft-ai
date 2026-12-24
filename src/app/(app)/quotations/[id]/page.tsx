import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { getBusinessProfile } from "@/lib/business/profile";
import { quotationContentSchema } from "@/lib/documents/schemas";
import { getDocument } from "@/lib/documents/repo";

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

  return (
    <>
      <PageHeader title={doc.title || "Untitled quotation"} description="Edit your quotation. Changes are saved when you press Save." />
      <QuotationBuilder
        profileName={profile.businessName}
        documentId={doc.id}
        saved={{ ...content.data, clientId: doc.clientId }}
        clients={clients}
      />
    </>
  );
}
