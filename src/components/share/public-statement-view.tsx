import { accentStyle } from "@/lib/brand/accent";
import { Download } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { formatIsoDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { PublicStatement } from "@/lib/statements/public-statement";
import { PublicLogo } from "./public-logo";
import { ViewBeacon } from "./view-beacon";

const th = "px-3 py-2 text-left text-xs font-semibold text-ink-2";
const num = "whitespace-nowrap px-3 py-2 text-right tabular-nums";
const KIND = { invoice: "Invoice", credit_note: "Credit note", payment: "Payment" } as const;

/** What a client sees when they open a shared statement: what they were billed, credited and paid, and what is still due. Read-only. */
export function PublicStatementView({ doc, token, beacon = true }: { doc: PublicStatement; token: string; beacon?: boolean }) {
  const st = doc.statement;
  const p = doc.pdf;
  const money = (v: bigint) => formatMoney(v, st.currency);
  const a = st.aging;
  const cards: [string, bigint, boolean][] = [
    ["Opening balance", st.opening, false],
    ["Billed", st.invoiced, false],
    ["Credit notes", st.creditedNotes, false],
    ["Payments received", st.received, false],
    ["Balance due", st.closing, true],
  ];
  const aging: [string, bigint][] = [["Not yet due", a.notDue], ["1 to 30 days", a.d1to30], ["31 to 60 days", a.d31to60], ["61 to 90 days", a.d61to90], ["Over 90 days", a.over90]];

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:py-12" style={accentStyle(p.seller.accent)}>
      {beacon && <ViewBeacon token={token} endpoint={`/api/share/statement/${token}/view`} />}
      <header className="mb-6">
        <PublicLogo src={p.seller.logo ? `/api/share/statement/${token}/logo` : null} name={p.seller.name} />
        <p className="text-sm font-semibold text-ink-2">{p.seller.name}</p>
        <h1 className="mt-1 text-[28px] font-extrabold leading-tight tracking-tight">Statement of account</h1>
        <p className="mt-1 text-ink-2">{formatIsoDate(st.from)} to {formatIsoDate(st.to)} · {st.currency}</p>
      </header>

      <section aria-label="Summary" className="mb-6 grid gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm sm:grid-cols-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-2">Prepared for</p>
          <p className="mt-1 break-words font-semibold">{p.clientName}</p>
          {(p.clientDetails ?? []).map((l, i) => (
            <p key={i} className="break-words text-sm text-ink-2">{l}</p>
          ))}
        </div>
        <div className="flex flex-col gap-3 sm:items-end sm:text-right">
          <p className="text-sm">
            <span className="text-ink-2">Statement date </span>
            <span className="font-semibold">{p.generatedLabel}</span>
          </p>
          <a href={`/api/share/statement/${token}/pdf`} download className={buttonClasses("primary", "md", "self-start sm:self-auto")}>
            <Download aria-hidden className="size-4" /> Download PDF
          </a>
        </div>
      </section>

      <section aria-label="Totals" className="mb-6 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map(([label, v, strong]) => (
          <div key={label} className={`min-w-0 rounded-lg border p-4 shadow-sm ${strong ? "border-indigo bg-lavender-soft" : "border-border bg-surface"}`}>
            <p className="text-xs font-semibold text-ink-2">{label}</p>
            <p className="mt-1 break-words text-lg font-bold tabular-nums">{money(v)}</p>
          </div>
        ))}
      </section>

      <h2 className="mb-2 text-base font-bold">Transactions</h2>
      <div className="mb-6 overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
        <table className="w-full min-w-[720px] text-sm">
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
            <table className="w-full min-w-[520px] text-sm">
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
                    <td className="whitespace-nowrap px-3 py-2 font-semibold">{o.number || "No number"}</td>
                    <td className="whitespace-nowrap px-3 py-2">{formatIsoDate(o.issueDate)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{o.dueDate ? formatIsoDate(o.dueDate) : "No due date"}</td>
                    <td className={`whitespace-nowrap px-3 py-2 ${o.daysOverdue > 0 ? "font-semibold text-danger-ink" : "text-ink-2"}`}>{o.daysOverdue > 0 ? `${o.daysOverdue} days` : "–"}</td>
                    <td className={num}>{money(o.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {aging.map(([label, v]) => (
              <div key={label} className="min-w-0 rounded-lg border border-border bg-surface p-3">
                <p className="text-xs font-semibold text-ink-2">{label}</p>
                <p className="mt-1 break-words text-sm font-bold tabular-nums">{money(v)}</p>
              </div>
            ))}
          </div>
        </>
      )}

      <footer className="mt-8 border-t border-border pt-4 text-center text-xs text-ink-3">
        {p.seller.details.length > 0 && <p className="mb-1">{p.seller.name} · {p.seller.details.join(" · ")}</p>}
        <p>Made with QuoteCraft AI. This page shows one statement that {p.seller.name} shared with you.</p>
      </footer>
    </main>
  );
}
