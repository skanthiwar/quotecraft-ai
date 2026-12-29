import { PageHeader } from "@/components/app/page-header";
import { ExpenseForm, emptyExpense } from "@/components/expenses/expense-form";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";

export const metadata = { title: "New expense · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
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
