import { ComingSoon, PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Settings · QuoteCraft AI" };

export default function Page() {
  return (
    <>
      <PageHeader title="Settings" description="Business profile, branding and tax preferences." />
      <ComingSoon milestone="M4" />
    </>
  );
}
