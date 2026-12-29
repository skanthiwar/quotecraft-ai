import { ExpenseListView } from "@/components/expenses/expense-list-view";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { parseExpenseFilter } from "@/lib/expenses/csv";
import { expenseTotals, listExpenses } from "@/lib/expenses/repo";

export const metadata = { title: "Expenses · QuoteCraft AI" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const session = await requireSession();
  const today = todayIst();
  const params = new URLSearchParams();
  for (const k of ["from", "to", "category", "client"]) {
    const v = q[k];
    if (typeof v === "string") params.set(k, v);
  }
  const filter = parseExpenseFilter(params, today);
  const db = getDb();
  const [rows, totals, clients] = await Promise.all([
    listExpenses(db, session.workspaceId, filter),
    expenseTotals(db, session.workspaceId, filter),
    listClientOptions(db, session.workspaceId),
  ]);
  return <ExpenseListView rows={rows} totals={totals} filter={filter} clients={clients.map((c) => ({ id: c.id, name: c.name }))} today={today} canWrite={can(session.role, "write")} />;
}
