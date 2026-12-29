import Link from "next/link";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { buttonClasses } from "@/components/ui/button";
import { inputClass } from "@/components/ui/text-field";
import { addDays, formatIsoDate } from "@/lib/dates";
import { formatMoney, percentLabel } from "@/lib/money";
import { financialYearRange, monthRange, type GstRegister } from "@/lib/reports/gst-register";

const inr = (v: bigint) => formatMoney(v, "INR");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

export function GstRegisterView({ reg, today }: { reg: GstRegister; today: string }) {
  const { from, to } = reg;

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
  const csvHref = `/api/reports/gst-register?from=${from}&to=${to}`;
  const t = reg.totals;
  const cards = [
    { label: "Taxable value", value: t.taxable },
    { label: "CGST", value: t.cgst },
    { label: "SGST", value: t.sgst },
    { label: "IGST", value: t.igst },
    { label: "Invoice value", value: t.total },
  ];
  const th = "px-3 py-2 text-left text-xs font-semibold text-ink-2";
  const num = "px-3 py-2 text-right tabular-nums whitespace-nowrap";

  return (
    <>
      <PageHeader
        title="GST sales register"
        description="Every issued invoice and credit note in a period with its taxable value and GST, ready to hand to your accountant."
        actions={
          <>
            <Link href="/reports/gstr1" className={buttonClasses("secondary")}>GSTR-1 preparation</Link>
            <a href={csvHref} download className={buttonClasses("secondary")}>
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
              href={`/reports/gst?from=${p.from}&to=${p.to}`}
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
          <button type="submit" className="h-10 rounded-sm bg-indigo px-4 text-sm font-semibold text-white">
            Show
          </button>
        </form>
        <p className="mt-3 text-xs text-ink-2">
          Showing {formatIsoDate(from)} to {formatIsoDate(to)}. Credit notes are subtracted. Drafts and cancelled invoices are left out.
        </p>
      </section>

      <section aria-label="Totals" className="mb-6 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
            <p className="text-xs font-semibold text-ink-2">{c.label}</p>
            <p className="mt-1 break-words text-lg font-bold tabular-nums">{inr(c.value)}</p>
          </div>
        ))}
      </section>

      {(reg.excluded.otherCurrency > 0 || reg.excluded.unreadable > 0) && (
        <p className="mb-6 rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning-ink">
          {reg.excluded.otherCurrency > 0 && <>{reg.excluded.otherCurrency} document{reg.excluded.otherCurrency === 1 ? " is" : "s are"} not in rupees, so GST does not apply and {reg.excluded.otherCurrency === 1 ? "it is" : "they are"} not listed. </>}
          {reg.excluded.unreadable > 0 && <>{reg.excluded.unreadable} document{reg.excluded.unreadable === 1 ? " has" : "s have"} lines that no longer calculate and {reg.excluded.unreadable === 1 ? "is" : "are"} not listed. Open and re-save {reg.excluded.unreadable === 1 ? "it" : "them"}.</>}
        </p>
      )}

      {reg.rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          No issued invoices or credit notes in this period. An invoice appears here once it is marked Sent or Paid.
        </p>
      ) : (
        <>
          <h2 className="mb-2 text-base font-bold">By GST rate</h2>
          <div className="mb-6 overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="border-b border-border bg-lavender-soft/50">
                <tr>
                  <th className={th}>Rate</th>
                  <th className={`${th} text-right`}>Taxable value</th>
                  <th className={`${th} text-right`}>CGST</th>
                  <th className={`${th} text-right`}>SGST</th>
                  <th className={`${th} text-right`}>IGST</th>
                </tr>
              </thead>
              <tbody>
                {reg.byRate.map((r) => (
                  <tr key={r.rateBps} className="border-b border-border last:border-0">
                    <td className="px-3 py-2">{r.rateBps === 0 ? "Nil / no GST" : `${percentLabel(r.rateBps)}%`}</td>
                    <td className={num}>{inr(r.taxable)}</td>
                    <td className={num}>{inr(r.cgst)}</td>
                    <td className={num}>{inr(r.sgst)}</td>
                    <td className={num}>{inr(r.igst)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="mb-2 text-base font-bold">By month</h2>
          <div className="mb-6 overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-border bg-lavender-soft/50">
                <tr>
                  <th className={th}>Month</th>
                  <th className={`${th} text-right`}>Invoices</th>
                  <th className={`${th} text-right`}>Credit notes</th>
                  <th className={`${th} text-right`}>Taxable value</th>
                  <th className={`${th} text-right`}>GST</th>
                  <th className={`${th} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody>
                {reg.byMonth.map((m) => (
                  <tr key={m.month} className="border-b border-border last:border-0">
                    <td className="px-3 py-2">{monthLabel(m.month)}</td>
                    <td className={num}>{m.invoices}</td>
                    <td className={num}>{m.creditNotes}</td>
                    <td className={num}>{inr(m.taxable)}</td>
                    <td className={num}>{inr(m.cgst + m.sgst + m.igst)}</td>
                    <td className={num}>{inr(m.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="mb-2 text-base font-bold">Every document</h2>
          <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-border bg-lavender-soft/50">
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Number</th>
                  <th className={th}>Client</th>
                  <th className={th}>GSTIN</th>
                  <th className={`${th} text-right`}>Taxable value</th>
                  <th className={`${th} text-right`}>CGST</th>
                  <th className={`${th} text-right`}>SGST</th>
                  <th className={`${th} text-right`}>IGST</th>
                  <th className={`${th} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody>
                {reg.rows.map((r) => (
                  <tr key={r.id} className="border-b border-border last:border-0">
                    <td className="whitespace-nowrap px-3 py-2">{formatIsoDate(r.date)}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Link href={r.kind === "invoice" ? `/invoices/${r.id}` : `/credit-notes/${r.id}`} className="font-semibold text-link hover:text-link-hover hover:underline">
                        {r.number || "No number"}
                      </Link>
                      {r.kind === "credit_note" && <span className="ml-1.5 text-xs text-ink-2">credit note</span>}
                    </td>
                    <td className="max-w-[200px] truncate px-3 py-2">{r.clientName}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{r.gstin || "–"}</td>
                    <td className={num}>{inr(r.taxable)}</td>
                    <td className={num}>{inr(r.cgst)}</td>
                    <td className={num}>{inr(r.sgst)}</td>
                    <td className={num}>{inr(r.igst)}</td>
                    <td className={`${num} font-semibold`}>{inr(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
