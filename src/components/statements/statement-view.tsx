import Link from "next/link";
import type { ReactNode } from "react";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { buttonClasses } from "@/components/ui/button";
import { inputClass } from "@/components/ui/text-field";
import { addDays, formatIsoDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { financialYearRange, monthRange } from "@/lib/reports/gst-register";
import type { Statement } from "@/lib/statements/statement";

const KIND = { invoice: "Invoice", credit_note: "Credit note", payment: "Payment" } as const;

export function StatementView({ clientId, clientName, statement: st, currencies, today, shareSlot }: { clientId: string; clientName: string; statement: Statement; currencies: string[]; today: string; /** The share panel, shown under the period chooser. */ shareSlot?: ReactNode }) {
  const money = (v: bigint) => formatMoney(v, st.currency);
  const base = `/clients/${clientId}/statement`;
  const q = (from: string, to: string, currency = st.currency) => `from=${from}&to=${to}&currency=${currency}`;
  const thisMonth = monthRange(today);
  const lastMonth = monthRange(addDays(thisMonth.from, -1));
  const fy = financialYearRange(today);
  const lastFy = financialYearRange(addDays(fy.from, -1));
  const presets = [
    { label: "This month", ...thisMonth },
    { label: "Last month", ...lastMonth },
    { label: `FY ${fy.label}`, from: fy.from, to: fy.to },
    { label: `FY ${lastFy.label}`, from: lastFy.from, to: lastFy.to },
  ];
  const a = st.aging;
  const cards: [string, bigint, boolean][] = [
    ["Opening balance", st.opening, false],
    ["Invoiced", st.invoiced, false],
    ["Credit notes", st.creditedNotes, false],
    ["Payments received", st.received, false],
    ["Balance due", st.closing, true],
  ];
  const aging: [string, bigint][] = [["Not yet due", a.notDue], ["1 to 30 days", a.d1to30], ["31 to 60 days", a.d31to60], ["61 to 90 days", a.d61to90], ["Over 90 days", a.over90]];
  const th = "px-3 py-2 text-left text-xs font-semibold text-ink-2";
  const num = "whitespace-nowrap px-3 py-2 text-right tabular-nums";

  return (
    <>
      <PageHeader
        title={`Statement: ${clientName}`}
        description="What this client has been billed, credited and has paid, with the balance still due. Send it as a PDF to agree the figures."
        actions={
          <>
            <Link href={`/clients/${clientId}`} className={buttonClasses("secondary")}>Back to client</Link>
            <a href={`/api/clients/${clientId}/statement/pdf?${q(st.from, st.to)}`} download className={buttonClasses("primary")}>
              <Download aria-hidden className="size-4" /> Download PDF
            </a>
          </>
        }
      />

      <section aria-label="Choose a period" className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap gap-2">
          {presets.map((p) => (
            <Link key={p.label} href={`${base}?${q(p.from, p.to)}`} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${p.from === st.from && p.to === st.to ? "border-indigo bg-lavender-soft text-ink" : "border-border text-ink-2 hover:bg-lavender-soft"}`}>
              {p.label}
            </Link>
          ))}
        </div>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="currency" value={st.currency} />
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
            From
            <input type="date" name="from" defaultValue={st.from} className={inputClass} />
          </label>
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
            To
            <input type="date" name="to" defaultValue={st.to} className={inputClass} />
          </label>
          <button type="submit" className="h-10 rounded-sm bg-indigo px-4 text-sm font-semibold text-white">Show</button>
        </form>
        {currencies.length > 1 && (
          <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-2">
            This client is billed in more than one currency. A statement shows one at a time:
            {currencies.map((c) => (
              <Link key={c} href={`${base}?${q(st.from, st.to, c)}`} className={`rounded-full border px-2.5 py-1 font-semibold ${c === st.currency ? "border-indigo bg-lavender-soft text-ink" : "border-border hover:bg-lavender-soft"}`}>{c}</Link>
            ))}
          </p>
        )}
        <p className="mt-3 text-xs text-ink-2">Showing {formatIsoDate(st.from)} to {formatIsoDate(st.to)} in {st.currency}. Drafts and cancelled invoices are left out.</p>
      </section>

      {shareSlot}

      <section aria-label="Summary" className="mb-6 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map(([label, v, strong]) => (
          <div key={label} className={`min-w-0 rounded-lg border p-4 shadow-sm ${strong ? "border-indigo bg-lavender-soft" : "border-border bg-surface"}`}>
            <p className="text-xs font-semibold text-ink-2">{label}</p>
            <p className="mt-1 break-words text-lg font-bold tabular-nums">{money(v)}</p>
          </div>
        ))}
      </section>

      <h2 className="mb-2 text-base font-bold">Transactions</h2>
      <div className="mb-6 overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-border bg-lavender-soft/50">
            <tr>
              <th className={th}>Date</th>
              <th className={th}>Document</th>
              <th className={th}>Details</th>
              <th className={`${th} text-right`}>Billed</th>
              <th className={`${th} text-right`}>Paid or credited</th>
              <th className={`${th} text-right`}>Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border text-ink-2">
              <td className="whitespace-nowrap px-3 py-2">{formatIsoDate(st.from)}</td>
              <td className="px-3 py-2" colSpan={4}>Opening balance</td>
              <td className={num}>{money(st.opening)}</td>
            </tr>
            {st.entries.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-ink-2">Nothing was billed, credited or paid in this period.</td></tr>
            )}
            {st.entries.map((e, i) => (
              <tr key={i} className="border-b border-border last:border-0">
                <td className="whitespace-nowrap px-3 py-2">{formatIsoDate(e.date)}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  <span className="font-semibold">{e.ref || "No number"}</span>
                  <span className="ml-1.5 text-xs text-ink-2">{KIND[e.kind]}</span>
                </td>
                <td className="px-3 py-2 text-ink-2">{e.detail}</td>
                <td className={num}>{e.debit > 0n ? money(e.debit) : ""}</td>
                <td className={num}>{e.credit > 0n ? money(e.credit) : ""}</td>
                <td className={`${num} font-semibold`}>{money(e.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {st.outstanding.length > 0 && (
        <>
          <h2 className="mb-2 text-base font-bold">Unpaid invoices on {formatIsoDate(st.to)}</h2>
          <div className="mb-4 overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="border-b border-border bg-lavender-soft/50">
                <tr>
                  <th className={th}>Invoice</th>
                  <th className={th}>Dated</th>
                  <th className={th}>Due</th>
                  <th className={th}>Days late</th>
                  <th className={`${th} text-right`}>Owed</th>
                </tr>
              </thead>
              <tbody>
                {st.outstanding.map((o) => (
                  <tr key={o.id} className="border-b border-border last:border-0">
                    <td className="whitespace-nowrap px-3 py-2">
                      <Link href={`/invoices/${o.id}`} className="font-semibold text-link hover:text-link-hover hover:underline">{o.number || "No number"}</Link>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{formatIsoDate(o.issueDate)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{o.dueDate ? formatIsoDate(o.dueDate) : "No due date"}</td>
                    <td className={`whitespace-nowrap px-3 py-2 ${o.daysOverdue > 0 ? "font-semibold text-danger-ink" : "text-ink-2"}`}>{o.daysOverdue > 0 ? `${o.daysOverdue} days` : "–"}</td>
                    <td className={num}>{money(o.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {aging.map(([label, v]) => (
              <div key={label} className="min-w-0 rounded-lg border border-border bg-surface p-3">
                <p className="text-xs font-semibold text-ink-2">{label}</p>
                <p className="mt-1 break-words text-sm font-bold tabular-nums">{money(v)}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
