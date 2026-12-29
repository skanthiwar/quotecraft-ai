import Link from "next/link";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { buttonClasses } from "@/components/ui/button";
import { inputClass } from "@/components/ui/text-field";
import { addDays, formatIsoDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { financialYearRange, monthRange } from "@/lib/reports/gst-register";
import type { ProfitReport } from "@/lib/reports/profit";

const inr = (v: bigint) => formatMoney(v, "INR");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

export function ProfitView({ r, today }: { r: ProfitReport; today: string }) {
  const { from, to } = r;
  const thisMonth = monthRange(today);
  const lastMonth = monthRange(addDays(thisMonth.from, -1));
  const fy = financialYearRange(today);
  const lastFy = financialYearRange(addDays(fy.from, -1));
  const presets = [
    { label: "This month", ...thisMonth },
    { label: "Last month", ...lastMonth },
    { ...fy, label: `FY ${fy.label}` },
    { ...lastFy, label: `FY ${lastFy.label}` },
  ];
  const th = "px-3 py-2 text-left text-xs font-semibold text-ink-2";
  const num = "px-3 py-2 text-right tabular-nums whitespace-nowrap";
  const cards = [
    { label: "Received", value: inr(r.received), note: `${r.paymentCount} payment${r.paymentCount === 1 ? "" : "s"}` },
    { label: "Spent", value: inr(r.spent), note: `${r.expenseCount} expense${r.expenseCount === 1 ? "" : "s"}` },
    { label: "Kept", value: inr(r.kept), note: "Received less spent", hero: true },
  ];

  return (
    <>
      <PageHeader
        title="Money in and out"
        description="What you actually received, less what you spent, for a period. Cash basis: each amount counts on the day the money moved."
        actions={
          <>
            <Link href="/expenses" className={buttonClasses("secondary")}>Expenses</Link>
            <a href={`/api/reports/profit?from=${from}&to=${to}`} download className={buttonClasses("secondary")}>
              <Download aria-hidden className="size-4" /> Download CSV
            </a>
          </>
        }
      />

      <section aria-label="Choose a period" className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap gap-2">
          {presets.map((p) => (
            <Link
              key={p.label}
              href={`/reports/profit?from=${p.from}&to=${p.to}`}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${p.from === from && p.to === to ? "border-indigo bg-lavender-soft text-ink" : "border-border text-ink-2 hover:bg-lavender-soft"}`}
            >
              {p.label}
            </Link>
          ))}
        </div>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
            From
            <input type="date" name="from" defaultValue={from} className={inputClass} />
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
            To
            <input type="date" name="to" defaultValue={to} className={inputClass} />
          </label>
          <button type="submit" className="h-10 rounded-sm bg-indigo px-4 text-sm font-semibold text-white">Show</button>
        </form>
        <p className="mt-3 text-xs text-ink-2">Showing {formatIsoDate(from)} to {formatIsoDate(to)}.</p>
      </section>

      <section aria-label="Totals" className="mb-4 grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className={`min-w-0 rounded-lg border p-4 shadow-sm ${c.hero ? "border-ink bg-ink text-white" : "border-border bg-surface"}`}>
            <p className={`text-xs font-semibold ${c.hero ? "text-white/70" : "text-ink-2"}`}>{c.label}</p>
            <p className="mt-1 break-words text-lg font-bold tabular-nums">{c.value}</p>
            <p className={`mt-1 text-xs ${c.hero ? "text-white/70" : "text-ink-3"}`}>{c.note}</p>
          </div>
        ))}
      </section>

      {r.receivedNotCounted > 0 && (
        <p className="mb-4 rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning-ink">
          {r.receivedNotCounted} payment{r.receivedNotCounted === 1 ? "" : "s"} on invoices in another currency {r.receivedNotCounted === 1 ? "is" : "are"} not counted because that invoice has no rupee rate. Add a rate on the invoice and it will be included.
        </p>
      )}

      <section aria-label="Billed" className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
        <p className="text-xs font-semibold text-ink-2">Billed in this period (for comparison)</p>
        <p className="mt-1 break-words text-lg font-bold tabular-nums">{inr(r.billed)}</p>
        <p className="mt-1 text-xs text-ink-3">
          Rupee invoices marked Sent or Paid, less credit notes, by invoice date. Billing and receiving usually fall in different months, so this can differ from Received.
          {r.billedOtherCurrency > 0 ? ` ${r.billedOtherCurrency} document${r.billedOtherCurrency === 1 ? "" : "s"} in other currencies ${r.billedOtherCurrency === 1 ? "is" : "are"} not in this figure.` : ""}
        </p>
      </section>

      <h2 className="mb-2 text-base font-bold">By month</h2>
      {r.byMonth.length === 0 ? (
        <p className="mb-6 rounded-lg border border-dashed border-border bg-surface p-6 text-center text-sm text-ink-2">No payments received and no expenses in this period.</p>
      ) : (
        <>
        <ul className="mb-6 grid gap-3 md:hidden">
          {r.byMonth.map((m) => (
            <li key={m.month} className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
              <p className="font-semibold">{monthLabel(m.month)}</p>
              <dl className="mt-2 grid gap-1 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-ink-2">Received</dt><dd className="tabular-nums">{inr(m.received)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-2">Spent</dt><dd className="tabular-nums">{inr(m.spent)}</dd></div>
                <div className="flex justify-between gap-3 border-t border-border pt-1 font-semibold"><dt>Kept</dt><dd className="tabular-nums">{inr(m.kept)}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
        <div className="mb-6 hidden overflow-x-auto rounded-lg border border-border bg-surface shadow-sm md:block">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-lavender-soft/50">
              <tr>
                <th className={th}>Month</th>
                <th className={`${th} text-right`}>Received</th>
                <th className={`${th} text-right`}>Spent</th>
                <th className={`${th} text-right`}>Kept</th>
              </tr>
            </thead>
            <tbody>
              {r.byMonth.map((m) => (
                <tr key={m.month} className="border-b border-border last:border-0">
                  <td className="px-3 py-2">{monthLabel(m.month)}</td>
                  <td className={num}>{inr(m.received)}</td>
                  <td className={num}>{inr(m.spent)}</td>
                  <td className={`${num} font-semibold`}>{inr(m.kept)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      <h2 className="mb-2 text-base font-bold">Spent by category</h2>
      {r.byCategory.length === 0 ? (
        <p className="mb-6 rounded-lg border border-dashed border-border bg-surface p-6 text-center text-sm text-ink-2">
          No expenses in this period. <Link href="/expenses/new" className="font-semibold text-link hover:text-link-hover hover:underline">Add one</Link>.
        </p>
      ) : (
        <div className="mb-6 overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
          <table className="w-full min-w-[360px] text-sm">
            <thead className="border-b border-border bg-lavender-soft/50">
              <tr>
                <th className={th}>Category</th>
                <th className={`${th} text-right`}>Spent</th>
                <th className={`${th} text-right`}>GST included</th>
              </tr>
            </thead>
            <tbody>
              {r.byCategory.map((c) => (
                <tr key={c.category} className="border-b border-border last:border-0">
                  <td className="px-3 py-2">{c.label}</td>
                  <td className={num}>{inr(c.amount)}</td>
                  <td className={num}>{c.gst > 0n ? inr(c.gst) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="mb-2 text-base font-bold">GST position (rough)</h2>
      <div className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
        <dl className="grid gap-2 text-sm">
          <div className="flex justify-between gap-4"><dt className="text-ink-2">GST charged on your invoices</dt><dd className="tabular-nums">{inr(r.gstCharged)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-ink-2">GST on your expenses (as you typed it)</dt><dd className="tabular-nums">{inr(r.gstOnExpenses)}</dd></div>
          <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold"><dt>Difference</dt><dd className="tabular-nums">{inr(r.gstNet)}</dd></div>
        </dl>
        <p className="mt-3 text-xs text-ink-3">For your accountant, not a return. Whether GST on an expense can be claimed depends on the rules and on the vendor, which QuoteCraft does not check.</p>
      </div>
    </>
  );
}
