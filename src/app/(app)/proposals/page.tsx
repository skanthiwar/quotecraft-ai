import { ButtonLink } from "@/components/ui/button";
import { ComingSoon, PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Proposals · QuoteCraft AI" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Proposals"
        description="Structured proposals for your clients."
        actions={
          <ButtonLink href="/proposals/new">+ New proposal</ButtonLink>
        }
      />
      <ComingSoon milestone="M6 (saved proposal list)" />
    </>
  );
}
