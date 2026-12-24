import { PageHeader } from "@/components/app/page-header";
import { ClientForm, emptyClient } from "@/components/clients/client-form";

export const metadata = { title: "New client · QuoteCraft AI" };

export default function Page() {
  return (
    <>
      <PageHeader title="New client" description="Save their details once and reuse them on every document." />
      <div className="max-w-3xl">
        <ClientForm initial={emptyClient} />
      </div>
    </>
  );
}
