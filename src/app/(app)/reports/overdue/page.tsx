import { OverdueView } from "@/components/reports/overdue-view";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { todayIst } from "@/lib/dates";
import { unpaidInvoices } from "@/lib/reports/overdue";

export const metadata = { title: "Unpaid invoices · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/reports/overdue">) {
  const q = await searchParams;
  const session = await requireSession();
  return <OverdueView report={await unpaidInvoices(getDb(), session.workspaceId, todayIst())} onlyOverdue={q.show === "overdue"} />;
}
