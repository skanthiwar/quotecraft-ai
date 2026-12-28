import { BulkReminderPanel } from "@/components/reports/bulk-reminder-panel";
import { OverdueView } from "@/components/reports/overdue-view";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { todayIst } from "@/lib/dates";
import { unpaidInvoices } from "@/lib/reports/overdue";

export const metadata = { title: "Unpaid invoices · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/reports/overdue">) {
  const q = await searchParams;
  const session = await requireSession();
  const report = await unpaidInvoices(getDb(), session.workspaceId, todayIst());
  const onlyOverdue = q.show === "overdue";
  return <OverdueView report={report} onlyOverdue={onlyOverdue} bulk={<BulkReminderPanel workspaceId={session.workspaceId} report={report} onlyOverdue={onlyOverdue} />} />;
}
