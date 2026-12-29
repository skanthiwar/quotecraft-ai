import { ExpenseListView } from "@/components/expenses/expense-list-view";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { parseExpenseFilter } from "@/lib/expenses/csv";
import { categoryLabels } from "@/lib/expenses/categories";
import { listDue } from "@/lib/expenses/recurring";
import { expenseTotals, listExpenses } from "@/lib/expenses/repo";
import { formatMoney, toPlainDecimal } from "@/lib/money";
import { RecurringDueCard } from "@/components/expenses/recurring-due-card";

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
  const [rows, totals, clients, due] = await Promise.all([
    listExpenses(db, session.workspaceId, filter),
    expenseTotals(db, session.workspaceId, filter),
    listClientOptions(db, session.workspaceId),
    listDue(db, session.workspaceId, today),
  ]);
  const dueItems = due.map((d) => ({
    id: d.id,
    dueDate: d.dueDate,
    moreDue: d.moreDue,
    label: d.vendor || categoryLabels[d.category],
    category: categoryLabels[d.category],
    clientName: d.clientName,
    amount: toPlainDecimal(d.amountMinor, "INR"),
    gst: d.gstMinor > 0n ? toPlainDecimal(d.gstMinor, "INR") : "",
    amountText: formatMoney(d.amountMinor, "INR"),
  }));
  return (
    <ExpenseListView
      rows={rows}
      totals={totals}
      filter={filter}
      clients={clients.map((c) => ({ id: c.id, name: c.name }))}
      today={today}
      canWrite={can(session.role, "write")}
      dueCard={<RecurringDueCard items={dueItems} canWrite={can(session.role, "write")} />}
    />
  );
}
