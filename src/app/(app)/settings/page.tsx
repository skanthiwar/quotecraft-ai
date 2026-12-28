import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { GatewayForm } from "@/components/settings/gateway-form";
import { OwnerDigestForm } from "@/components/settings/owner-digest-form";
import { BusinessProfileForm } from "@/components/settings/business-profile-form";
import { getDb } from "@/db";
import { ActivityLog } from "@/components/settings/activity-log";
import { YourData } from "@/components/settings/your-data";
import { listAudit } from "@/lib/audit";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { formatIsoDate } from "@/lib/dates";
import { getGatewayStatus } from "@/lib/payments/gateway";
import { getDigestSetting } from "@/lib/email/owner-digest";
import { emailConfigured } from "@/lib/email/send-document";

export const metadata = { title: "Settings · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  const [p, activity, digest, gateway] = await Promise.all([
    getBusinessProfile(getDb(), session.workspaceId),
    listAudit(getDb(), session.workspaceId, 30),
    getDigestSetting(getDb(), session.workspaceId),
    getGatewayStatus(getDb(), session.workspaceId),
  ]);
  return (
    <>
      <PageHeader title="Settings" description="Your business profile and logo, used on every quotation and proposal." />
      <p className="mb-4 text-sm text-ink-2">
        Your plan, usage and payments: <Link href="/settings/billing" className="font-semibold text-indigo hover:underline">Plan &amp; billing</Link>
      </p>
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
          upiId: p.upiId ?? "",
          defaultTerms: p.defaultTerms ?? "",
        }}
        hasLogo={p.hasLogo}
        logoVersion={p.logoUpdatedAt?.getTime() ?? 0}
      />
      <GatewayForm status={gateway} />
      <OwnerDigestForm enabled={digest.enabled} configured={emailConfigured()} email={session.user.email} lastSentLabel={digest.lastSentOn ? formatIsoDate(digest.lastSentOn) : null} />
      <ActivityLog rows={activity} />
      <YourData />
    </>
  );
}
