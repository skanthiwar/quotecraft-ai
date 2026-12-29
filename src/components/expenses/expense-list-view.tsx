import Link from "next/link";
import { Download, Paperclip, Repeat } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/app/page-header";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { inputClass } from "@/components/ui/text-field";
import { expenseCategories } from "@/db/schema/expenses";
import { addDays, formatIsoDate } from "@/lib/dates";
import { categoryLabels } from "@/lib/expenses/categories";
import { EXPENSE_LIST_CAP, type ExpenseFilter, type ExpenseRow, type ExpenseTotals } from "@/lib/expenses/repo";
import { formatMoney, toPlainDecimal } from "@/lib/money";
import { paymentMethodLabels } from "@/lib/payments/schemas";
import { financialYearRange, monthRange } from "@/lib/reports/gst-register";

const inr = (v: bigint) => formatMoney(v, "INR");

/** "Billed as USD 24.00": what the bill said in its own currency. A reference only; the rupee amount is what counts. */
const billedAs = (r: ExpenseRow) => (r.originalCurrency && r.originalMinor !== null ? `Billed as ${r.originalCurrency} ${toPlainDecimal(r.originalMinor, r.originalCurrency)}` : "");

/** Small marks: a paper clip when a bill is kept, and "Repeating" when it was added from a repeat schedule. */
function Marks({ r }: { r: ExpenseRow }) {
  return (
    <>
      {r.hasBill && <Paperclip aria-label="Has a bill" role="img" className="ml-1.5 inline size-3.5 align-text-bottom text-ink-3" />}
      {r.recurringId && (
        <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-lavender-soft px-1.5 py-0.5 align-text-bottom text-[10px] font-semibold text-ink-2">
          <Repeat aria-hidden className="size-2.5" /> Repeating
        </span>
      )}
    </>
  );
}

export function ExpenseListView({
  rows,
  totals,
  filter,
  clients,
  today,
  canWrite = true,
  dueCard = null,
}: {
  rows: ExpenseRow[];
  totals: ExpenseTotals;
  filter: ExpenseFilter;
  clients: { id: string; name: string }[];
  today: string;
  canWrite?: boolean;
  /** The "repeating expenses are due" card, built by the page. */
  dueCard?: ReactNode;
}) {
  const { from, to, category, clientId } = filter;
  const thisMonth = monthRange(today);
  const lastMonth = monthRange(addDays(thisMonth.from, -1));
  const fy = financialYearRange(today);
  const presets = [
    { label: "This month", ...thisMonth },
    { label: "Last month", ...lastMonth },
    { ...fy, label: `FY ${fy.label}` },
  ];
  const extra = `${category ? `&category=${category}` : ""}${clientId ? `&client=${clientId}` : ""}`;
  const csvHref = `/api/expenses/export?from=${from}&to=${to}${extra}`;

  return (
    <>
      <PageHeader
        title="Expenses"
        description="What you spent on the business. Add each expense as it is paid, then see what you actually kept."
        actions={
          <>
            <ButtonLink href="/reports/profit" variant="secondary">Money in and out</ButtonLink>
            <ButtonLink href="/expenses/recurring" variant="secondary">Repeating</ButtonLink>
            <a href={csvHref} download className={buttonClasses("secondary")}>
              <Download aria-hidden className="size-4" /> Download CSV
            </a>
            {canWrite && <ButtonLink href="/expenses/new">+ New expense</ButtonLink>}
          </>
        }
      />

      {dueCard}

      <section aria-label="Choose a period" className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap gap-2">
          {presets.map((p) => (
            <Link
              key={p.label}
              href={`/expenses?from=${p.from}&to=${p.to}${extra}`}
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
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Category
            <select name="category" defaultValue={category ?? ""} className={`${inputClass} border-border font-normal`}>
              <option value="">All categories</option>
              {expenseCategories.map((c) => (
                <option key={c} value={c}>{categoryLabels[c]}</option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
            Client
            <select name="client" defaultValue={clientId ?? ""} className={`${inputClass} max-w-full border-border font-normal`}>
              <option value="">All</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="h-10 rounded-sm bg-indigo px-4 text-sm font-semibold text-white">Show</button>
        </form>
        <p className="mt-3 text-xs text-ink-2">Showing {formatIsoDate(from)} to {formatIsoDate(to)}.</p>
      </section>

      <section aria-label="Totals" className="mb-6 grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
        <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
          <p className="text-xs font-semibold text-ink-2">Spent</p>
          <p className="mt-1 break-words text-lg font-bold tabular-nums">{inr(totals.amount)}</p>
        </div>
        <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
          <p className="text-xs font-semibold text-ink-2">GST included (as typed)</p>
          <p className="mt-1 break-words text-lg font-bold tabular-nums">{inr(totals.gst)}</p>
        </div>
        <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
          <p className="text-xs font-semibold text-ink-2">Expenses</p>
          <p className="mt-1 text-lg font-bold tabular-nums">{totals.count}</p>
        </div>
      </section>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          No expenses in this period. Use &ldquo;New expense&rdquo; to add what you paid.
        </p>
      ) : (
        <>
          <ul className="grid gap-3 md:hidden">
            {rows.map((r) => (
              <li key={r.id} className="min-w-0">
                <Link href={`/expenses/${r.id}`} className="block rounded-lg border border-border bg-surface p-4 shadow-sm hover:border-indigo/40">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{r.vendor || categoryLabels[r.category]} <Marks r={r} /></span>
                      <span className="block text-xs text-ink-3">{formatIsoDate(r.spentOn)} · {categoryLabels[r.category]}</span>
                    </span>
                    <span className="shrink-0 font-bold tabular-nums">{inr(r.amountMinor)}</span>
                  </div>
                  {(r.clientName || r.billNumber || r.originalCurrency) && (
                    <p className="mt-2 break-words text-xs text-ink-2">{[r.clientName, r.billNumber && `Bill ${r.billNumber}`, billedAs(r)].filter(Boolean).join(" · ")}</p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-lg border border-border bg-surface shadow-sm md:block">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-border bg-lavender-soft/50">
                <tr>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-ink-2">Date</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-ink-2">Vendor</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-ink-2">Category</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-ink-2">Client</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-ink-2">Paid by</th>
                  <th className="px-3 py-2 text-right text-xs font-semibold text-ink-2">GST</th>
                  <th className="px-3 py-2 text-right text-xs font-semibold text-ink-2">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-border last:border-0">
                    <td className="whitespace-nowrap px-3 py-2">{formatIsoDate(r.spentOn)}</td>
                    <td className="max-w-[220px] truncate px-3 py-2">
                      <Link href={`/expenses/${r.id}`} className="font-semibold text-link hover:text-link-hover hover:underline">{r.vendor || "Open"}</Link>
                      {r.billNumber && <span className="ml-1.5 text-xs text-ink-2">Bill {r.billNumber}</span>}
                      <Marks r={r} />
                      {billedAs(r) && <span className="ml-1.5 text-xs text-ink-2">{billedAs(r)}</span>}
                    </td>
                    <td className="px-3 py-2">{categoryLabels[r.category]}</td>
                    <td className="max-w-[160px] truncate px-3 py-2">{r.clientName ?? "–"}</td>
                    <td className="px-3 py-2">{paymentMethodLabels[r.method]}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{r.gstMinor > 0n ? inr(r.gstMinor) : "–"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{inr(r.amountMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totals.count > rows.length && (
            <p className="mt-3 text-xs text-ink-2">
              Showing the newest {EXPENSE_LIST_CAP} of {totals.count}. The totals above cover all of them. Narrow the dates to see the rest, or download the CSV.
            </p>
          )}
        </>
      )}
    </>
  );
}
