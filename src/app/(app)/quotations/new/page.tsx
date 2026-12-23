import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { PageHeader } from "@/components/app/page-header";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";

export const metadata = { title: "New quotation · QuoteCraft AI" };

export default async function NewQuotationPage() {
  const session = await requireSession();
  const profile = await getBusinessProfile(getDb(), session.workspaceId);
  return (
    <>
      <PageHeader
        title="New quotation"
        description="Add line items and see exact GST totals as you type."
      />
      <QuotationBuilder profileName={profile.businessName} />
    </>
  );
}
