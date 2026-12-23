import { ButtonLink } from "@/components/ui/button";
import { ComingSoon, PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Quotations · QuoteCraft AI" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Quotations"
        description="Line items, GST and exact totals."
        actions={
          <ButtonLink href="/quotations/new">+ New quotation</ButtonLink>
        }
      />
      <ComingSoon milestone="M6 (saved quotation list)" />
    </>
  );
}
