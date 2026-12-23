import { ComingSoon, PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Templates · QuoteCraft AI" };

export default function Page() {
  return (
    <>
      <PageHeader title="Templates" description="Reusable document templates." />
      <ComingSoon milestone="M7-M8" />
    </>
  );
}
