import { PageHeader } from "@/components/app/page-header";
import { ProposalEditor } from "@/components/proposal/proposal-editor";

export const metadata = { title: "New proposal · QuoteCraft AI" };

export default function NewProposalPage() {
  return (
    <>
      <PageHeader
        title="New proposal"
        description="Write each section, reorder them, preview the document and export a PDF."
      />
      <ProposalEditor />
    </>
  );
}
