import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { PageHeader } from "@/components/app/page-header";
import { ProposalEditor } from "@/components/proposal/proposal-editor";

export const metadata = { title: "New proposal · QuoteCraft AI" };

export default async function NewProposalPage() {
  const session = await requireSession();
  const profile = await getBusinessProfile(getDb(), session.workspaceId);
  return (
    <>
      <PageHeader
        title="New proposal"
        description="Write each section, reorder them, preview the document and export a PDF."
      />
      <ProposalEditor profileName={profile.businessName} />
    </>
  );
}
