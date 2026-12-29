import { NotAllowed } from "@/components/app/not-allowed";
import { PageHeader } from "@/components/app/page-header";
import { ClientForm } from "@/components/clients/client-form";
import { emptyClient } from "@/lib/clients/form-values";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";

export const metadata = { title: "New client · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  if (!can(session.role, "write")) return <NotAllowed role={session.role} what="add clients" />;
  return (
    <>
      <PageHeader title="New client" description="Save their details once and reuse them on every document." />
      <div className="max-w-3xl">
        <ClientForm initial={emptyClient} />
      </div>
    </>
  );
}
