import Link from "next/link";
import { ComingSoon, PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Quotations · QuoteCraft AI" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Quotations"
        description="Line items, GST and exact totals."
        actions={
          <Link
            href="/quotations/new"
            className="inline-flex h-10 items-center rounded-sm bg-indigo px-4 text-sm font-semibold text-white shadow-sm hover:bg-indigo-hover"
          >
            + New quotation
          </Link>
        }
      />
      <ComingSoon milestone="M6 (saved quotation list)" />
    </>
  );
}
