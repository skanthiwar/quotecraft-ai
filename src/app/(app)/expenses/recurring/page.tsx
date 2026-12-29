import { PageHeader } from "@/components/app/page-header";
import { RecurringManager, type ScheduleView } from "@/components/expenses/recurring-manager";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { listSchedules } from "@/lib/expenses/recurring";
import { formatMoney, toPlainDecimal } from "@/lib/money";

export const metadata = { title: "Repeating expenses · QuoteCraft AI" };

export default async function Page() {
  const session = await requireSession();
  const db = getDb();
  const [rows, clients] = await Promise.all([listSchedules(db, session.workspaceId), listClientOptions(db, session.workspaceId)]);
  const schedules: ScheduleView[] = rows.map((s) => ({
    id: s.id,
    active: s.active,
    frequency: s.frequency,
    startDate: s.startDate,
    endDate: s.endDate ?? "",
    nextDueDate: s.nextDueDate,
    amount: toPlainDecimal(s.amountMinor, "INR"),
    amountText: formatMoney(s.amountMinor, "INR"),
    gst: s.gstMinor > 0n ? toPlainDecimal(s.gstMinor, "INR") : "",
    category: s.category,
    vendor: s.vendor,
    vendorGstin: s.vendorGstin ?? "",
    method: s.method,
    note: s.note,
    clientId: s.clientId ?? "",
    clientName: s.clientName,
    ended: !!s.endDate && s.nextDueDate > s.endDate,
  }));
  return (
    <>
      <PageHeader
        title="Repeating expenses"
        description="Rent, subscriptions and bills that come round again. When one is due it is listed on the Expenses page; nothing is counted until you add it."
        actions={<ButtonLink href="/expenses" variant="secondary">Back to expenses</ButtonLink>}
      />
      <div className="max-w-3xl">
        <RecurringManager schedules={schedules} clients={clients.map((c) => ({ id: c.id, name: c.name }))} today={todayIst()} canWrite={can(session.role, "write")} canDelete={can(session.role, "delete")} />
      </div>
    </>
  );
}
