import Link from "next/link";
import { ComingSoon, PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Proposals · QuoteCraft AI" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Proposals"
        description="Structured proposals for your clients."
        actions={
          <Link
            href="/proposals/new"
            className="inline-flex h-10 items-center rounded-sm bg-indigo px-4 text-sm font-semibold text-white shadow-sm hover:bg-indigo-hover"
          >
            + New proposal
          </Link>
        }
      />
      <ComingSoon milestone="M6 (saved proposal list)" />
    </>
  );
}
