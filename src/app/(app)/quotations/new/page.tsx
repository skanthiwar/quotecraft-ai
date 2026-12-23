import { PageHeader } from "@/components/app/page-header";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";

export const metadata = { title: "New quotation · QuoteCraft AI" };

export default function NewQuotationPage() {
  return (
    <>
      <PageHeader
        title="New quotation"
        description="Add line items and see exact GST totals as you type."
      />
      <QuotationBuilder />
    </>
  );
}
