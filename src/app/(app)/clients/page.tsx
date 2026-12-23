import { ComingSoon, PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Clients · QuoteCraft AI" };

export default function Page() {
  return (
    <>
      <PageHeader title="Clients" description="Your clients and their document history." />
      <ComingSoon milestone="M6" />
    </>
  );
}
