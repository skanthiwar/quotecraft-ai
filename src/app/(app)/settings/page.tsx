import { PageHeader } from "@/components/app/page-header";
import { BusinessProfileForm } from "@/components/settings/business-profile-form";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";

export const metadata = { title: "Settings · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  const p = await getBusinessProfile(getDb(), session.workspaceId);
  return (
    <>
      <PageHeader title="Settings" description="Your business profile and logo, used on every quotation and proposal." />
      <BusinessProfileForm
        initial={{
          businessName: p.businessName,
          gstin: p.gstin ?? "",
          address: p.address ?? "",
          city: p.city ?? "",
          state: p.state ?? "",
          pincode: p.pincode ?? "",
          email: p.email ?? "",
          phone: p.phone ?? "",
          website: p.website ?? "",
          paymentDetails: p.paymentDetails ?? "",
          defaultTerms: p.defaultTerms ?? "",
        }}
        hasLogo={p.hasLogo}
        logoVersion={p.logoUpdatedAt?.getTime() ?? 0}
      />
    </>
  );
}
