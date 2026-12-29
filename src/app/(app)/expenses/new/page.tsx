import { PageHeader } from "@/components/app/page-header";
import { ExpenseForm } from "@/components/expenses/expense-form";
import { getDb } from "@/db";
import { NotAllowed } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { emptyExpense } from "@/lib/expenses/form-values";

export const metadata = { title: "New expense · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  if (!can(session.role, "write")) return <NotAllowed role={session.role} what="add expenses" />;
  const today = todayIst();
  const clients = await listClientOptions(getDb(), session.workspaceId);
  return (
    <>
      <PageHeader title="New expense" description="Record something you paid for the business." />
      <div className="max-w-3xl">
        <ExpenseForm initial={emptyExpense(today)} clients={clients.map((c) => ({ id: c.id, name: c.name }))} today={today} />
      </div>
    </>
  );
}
