import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/app/page-header";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { UnpaidInvoice, UnpaidReport } from "@/lib/reports/overdue";

const th = "px-3 py-2 text-left text-xs font-semibold text-ink-2";
const num = "px-3 py-2 text-right tabular-nums whitespace-nowrap";

function dueCell(r: UnpaidInvoice) {
  if (r.overdue) return <span className="font-semibold text-danger-ink">{r.daysOverdue} day{r.daysOverdue === 1 ? "" : "s"} overdue</span>;
  if (r.dueInDays === null) return <span className="text-ink-3">No due date</span>;
  if (r.dueInDays === 0) return <span className="font-semibold text-warning-ink">Due today</span>;
  return <span className="text-ink-2">Due in {r.dueInDays} day{r.dueInDays === 1 ? "" : "s"}</span>;
}

/** Everything clients still owe, most overdue first. Each row opens the invoice, where the payment reminder lives. */
export function OverdueView({ report, onlyOverdue, bulk }: { report: UnpaidReport; onlyOverdue: boolean; bulk?: ReactNode }) {
  const filters = [
    { label: "All unpaid", href: "/reports/overdue", active: !onlyOverdue },
    { label: "Overdue only", href: "/reports/overdue?show=overdue", active: onlyOverdue },
  ];
  const buckets = report.currencies
    .map((b) => ({ ...b, shown: onlyOverdue ? b.rows.filter((r) => r.overdue) : b.rows }))
    .filter((b) => b.shown.length > 0);

  return (
    <>
      <PageHeader title="Unpaid invoices" description="Invoices you have sent that clients still owe money on, with the most overdue first. Open one to send a payment reminder or record a payment." />

      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter">
        {filters.map((f) => (
          <Link
            key={f.label}
            href={f.href}
            aria-current={f.active ? "page" : undefined}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${f.active ? "border-indigo bg-lavender-soft text-ink" : "border-border text-ink-2 hover:bg-lavender-soft"}`}
          >
            {f.label}
          </Link>
        ))}
      </div>

      {bulk}

      {report.totalCount === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          Nothing is owed right now. An invoice appears here once it is marked Sent and until its balance is paid.
        </p>
      ) : buckets.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          No invoice is past its due date. {report.totalCount} unpaid invoice{report.totalCount === 1 ? " is" : "s are"} still within the time allowed.
        </p>
      ) : (
        buckets.map((b) => (
          <section key={b.currency} aria-label={`Unpaid invoices in ${b.currency}`} className="mb-8">
            <div className="mb-3 grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
              <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
                <p className="text-xs font-semibold text-ink-2">Total owed ({b.currency})</p>
                <p className="mt-1 break-words text-lg font-bold tabular-nums">{formatMoney(b.outstanding, b.currency)}</p>
              </div>
              <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
                <p className="text-xs font-semibold text-ink-2">Of which overdue</p>
                <p className={`mt-1 break-words text-lg font-bold tabular-nums ${b.overdue > 0n ? "text-danger-ink" : ""}`}>{formatMoney(b.overdue, b.currency)}</p>
              </div>
              <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
                <p className="text-xs font-semibold text-ink-2">Invoices</p>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {b.rows.length} unpaid{b.overdueCount > 0 && <span className="text-sm font-semibold text-danger-ink"> · {b.overdueCount} overdue</span>}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="border-b border-border bg-lavender-soft/50">
                  <tr>
                    <th className={th}>Invoice</th>
                    <th className={th}>Client</th>
                    <th className={th}>Due</th>
                    <th className={th}>Status</th>
                    <th className={`${th} text-right`}>Balance</th>
                    <th className={th}>Last reminder</th>
                  </tr>
                </thead>
                <tbody>
                  {b.shown.map((r) => (
                    <tr key={r.id} className="border-b border-border last:border-0">
                      <td className="whitespace-nowrap px-3 py-2">
                        <Link href={`/invoices/${r.id}`} className="font-semibold text-link hover:text-link-hover hover:underline">
                          {r.number || "No number"}
                        </Link>
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-2">{r.clientName}</td>
                      <td className="whitespace-nowrap px-3 py-2">{r.dueDate ? formatIsoDate(r.dueDate) : "–"}</td>
                      <td className="whitespace-nowrap px-3 py-2">{dueCell(r)}</td>
                      <td className={`${num} font-semibold`}>{formatMoney(r.balanceMinor, b.currency)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-ink-2">{r.lastReminderAt ? formatIsoDate(todayIst(r.lastReminderAt)) : "None sent"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
      <p className="text-xs text-ink-3">The balance is the invoice total less payments you recorded and credit notes you issued. QuoteCraft does not see your bank, so record each payment yourself. &quot;Last reminder&quot; is the last reminder the email service accepted.</p>
    </>
  );
}
