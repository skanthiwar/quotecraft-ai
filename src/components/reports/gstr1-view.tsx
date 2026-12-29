import Link from "next/link";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { buttonClasses } from "@/components/ui/button";
import { inputClass } from "@/components/ui/text-field";
import { addDays, formatIsoDate } from "@/lib/dates";
import { stateName } from "@/lib/gst/states";
import { formatMoney, percentLabel } from "@/lib/money";
import { financialYearRange, monthRange } from "@/lib/reports/gst-register";
import { B2CL_LIMIT_MINOR, GSTR1_TABLES, TABLE_TITLES, qtyText, type Gstr1, type Gstr1Rate, type Gstr1Table } from "@/lib/reports/gstr1";

const inr = (v: bigint) => formatMoney(v, "INR");
const th = "px-3 py-2 text-left text-xs font-semibold text-ink-2";
const thr = `${th} text-right`;
const td = "px-3 py-2 align-top";
const tdn = "whitespace-nowrap px-3 py-2 text-right align-top tabular-nums";
const pos = (c: string) => `${c} ${stateName(c)}`;
const rate = (bps: number) => (bps === 0 ? "0%" : `${percentLabel(bps)}%`);

/** The brand look shared by every table here: a white card, lavender head, no raw colours. */
function Card({ id, table, title, note, from, to, count, children }: { id: string; table: Gstr1Table; title: string; note: string; from: string; to: string; count: number; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mb-6 min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-base font-bold">{title}</h2>
        {count > 0 && (
          <a href={`/api/reports/gstr1?table=${table}&from=${from}&to=${to}`} download className={buttonClasses("secondary", "sm")}>
            <Download aria-hidden className="size-4" /> CSV
          </a>
        )}
      </div>
      <p className="mb-2 text-xs text-ink-3">{note}</p>
      {count === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-surface p-4 text-center text-sm text-ink-2">Nothing in this table for the period.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">{children}</div>
      )}
    </section>
  );
}

const Head = ({ cols }: { cols: [string, boolean?][] }) => (
  <thead className="border-b border-border bg-lavender-soft/50">
    <tr>{cols.map(([c, right]) => <th key={c} className={right ? thr : th}>{c}</th>)}</tr>
  </thead>
);
const RateCells = ({ r }: { r: Gstr1Rate }) => (
  <>
    <td className={tdn}>{rate(r.rateBps)}</td>
    <td className={tdn}>{inr(r.taxable)}</td>
    <td className={tdn}>{inr(r.cgst)}</td>
    <td className={tdn}>{inr(r.sgst)}</td>
    <td className={tdn}>{inr(r.igst)}</td>
  </>
);

export function Gstr1View({ g, today }: { g: Gstr1; today: string }) {
  const { from, to } = g;
  const thisMonth = monthRange(today);
  const lastMonth = monthRange(addDays(thisMonth.from, -1));
  const fy = financialYearRange(today);
  // Quarters of the financial year (April to June, ...).
  const start = Number(fy.from.slice(0, 4));
  const quarters = [
    { label: "Apr–Jun", from: `${start}-04-01`, to: `${start}-06-30` },
    { label: "Jul–Sep", from: `${start}-07-01`, to: `${start}-09-30` },
    { label: "Oct–Dec", from: `${start}-10-01`, to: `${start}-12-31` },
    { label: "Jan–Mar", from: `${start + 1}-01-01`, to: `${start + 1}-03-31` },
  ].filter((qq) => qq.from <= today);
  const presets = [{ label: "Last month", ...lastMonth }, { label: "This month", ...thisMonth }, ...quarters.map((qq) => ({ ...qq, label: `${qq.label} ${fy.label}` }))];
  const fix = g.issues.filter((i) => i.level === "fix");
  const check = g.issues.filter((i) => i.level === "check");
  const counts: Record<Gstr1Table, number> = { b2b: g.b2b.length, b2cl: g.b2cl.length, b2cs: g.b2cs.length, cdnr: g.cdnr.length, cdnur: g.cdnur.length, hsn: g.hsn.length, docs: g.docs.length };

  return (
    <>
      <PageHeader title="GSTR-1 preparation" description="Your issued invoices and credit notes sorted into the tables of Form GSTR-1, with what needs a look first. Working data for you and your accountant." actions={<Link href="/reports/gst" className={buttonClasses("secondary")}>GST sales register</Link>} />

      <p className="mb-6 rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning-ink">
        <strong>This is not a filed return.</strong> QuoteCraft does not connect to the GST portal and files nothing. The figures come from your saved invoices, but the table rules below have not been tested against the portal, so please have your accountant check them before you file.
      </p>

      <section aria-label="Choose a period" className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap gap-2">
          {presets.map((p) => (
            <Link key={p.label} href={`/reports/gstr1?from=${p.from}&to=${p.to}`} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${p.from === from && p.to === to ? "border-indigo bg-lavender-soft text-ink" : "border-border text-ink-2 hover:bg-lavender-soft"}`}>
              {p.label}
            </Link>
          ))}
        </div>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">From<input type="date" name="from" defaultValue={from} className={inputClass} /></label>
          <label className="grid gap-1.5 text-xs font-semibold text-ink-2">To<input type="date" name="to" defaultValue={to} className={inputClass} /></label>
          <button type="submit" className="h-10 rounded-sm bg-indigo px-4 text-sm font-semibold text-white">Show</button>
        </form>
        <p className="mt-3 text-xs text-ink-2">
          Showing {formatIsoDate(from)} to {formatIsoDate(to)}: {g.counts.invoices} invoice{g.counts.invoices === 1 ? "" : "s"} and {g.counts.creditNotes} credit note{g.counts.creditNotes === 1 ? "" : "s"} counted. Documents are counted by their own date, the same way as the sales register. Your GSTIN: {g.seller.gstin || "not set"}{g.seller.pos ? `, state ${pos(g.seller.pos)}` : ""}.
        </p>
      </section>

      <section aria-labelledby="gstr1-ready" className="mb-6 min-w-0">
        <h2 id="gstr1-ready" className="mb-2 text-base font-bold">Before you use this</h2>
        {g.issues.length === 0 ? (
          <p className="rounded-lg border border-border bg-success-bg p-3 text-sm text-success-ink">Nothing needs attention for this period.</p>
        ) : (
          <div className="grid gap-2">
            {fix.length > 0 && (
              <div className="rounded-lg border border-danger/40 bg-danger-bg p-3 text-sm text-danger-ink">
                <p className="font-semibold">Fix these ({fix.length}). Documents listed here are left out of the tables until fixed.</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">{fix.map((i, k) => <li key={k} className="break-words">{i.href ? <Link href={i.href} className="font-semibold underline">{i.doc || "Open"}</Link> : null}{i.href ? ": " : ""}{i.message}</li>)}</ul>
              </div>
            )}
            {check.length > 0 && (
              <div className="rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning-ink">
                <p className="font-semibold">Please check ({check.length})</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">{check.map((i, k) => <li key={k} className="break-words">{i.href ? <Link href={i.href} className="font-semibold underline">{i.doc || "Open"}</Link> : null}{i.href ? ": " : ""}{i.message}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </section>

      <Card id="t-b2b" table="b2b" title={TABLE_TITLES.b2b} note="Invoices to buyers who have a GSTIN, one row for each GST rate on the invoice." from={from} to={to} count={counts.b2b}>
        <table className="w-full min-w-[920px] text-sm">
          <Head cols={[["Buyer GSTIN"], ["Invoice"], ["Date"], ["Place of supply"], ["Invoice value", true], ["Rate", true], ["Taxable value", true], ["CGST", true], ["SGST", true], ["IGST", true]]} />
          <tbody>
            {g.b2b.flatMap((i) => i.rates.map((r, k) => (
              <tr key={`${i.id}-${r.rateBps}`} className="border-b border-border last:border-0">
                <td className={`${td} break-all`}>{k === 0 ? <>{i.gstin}<span className="block text-xs text-ink-3">{i.buyer}</span></> : ""}</td>
                <td className={td}>{k === 0 ? i.number : ""}</td>
                <td className={`${td} whitespace-nowrap`}>{k === 0 ? formatIsoDate(i.date) : ""}</td>
                <td className={td}>{k === 0 ? pos(i.pos) : ""}</td>
                <td className={tdn}>{k === 0 ? inr(i.value) : ""}</td>
                <RateCells r={r} />
              </tr>
            )))}
          </tbody>
        </table>
      </Card>

      <Card id="t-b2cl" table="b2cl" title={TABLE_TITLES.b2cl} note={`Invoices to unregistered buyers in another state worth more than ${inr(B2CL_LIMIT_MINOR)}. The limit is ${inr(B2CL_LIMIT_MINOR)} from August 2024 (it was ₹2,50,000 before). Confirm with your accountant.`} from={from} to={to} count={counts.b2cl}>
        <table className="w-full min-w-[820px] text-sm">
          <Head cols={[["Invoice"], ["Date"], ["Place of supply"], ["Invoice value", true], ["Rate", true], ["Taxable value", true], ["CGST", true], ["SGST", true], ["IGST", true]]} />
          <tbody>
            {g.b2cl.flatMap((i) => i.rates.map((r, k) => (
              <tr key={`${i.id}-${r.rateBps}`} className="border-b border-border last:border-0">
                <td className={td}>{k === 0 ? <>{i.number}<span className="block text-xs text-ink-3">{i.buyer}</span></> : ""}</td>
                <td className={`${td} whitespace-nowrap`}>{k === 0 ? formatIsoDate(i.date) : ""}</td>
                <td className={td}>{k === 0 ? pos(i.pos) : ""}</td>
                <td className={tdn}>{k === 0 ? inr(i.value) : ""}</td>
                <RateCells r={r} />
              </tr>
            )))}
          </tbody>
        </table>
      </Card>

      <Card id="t-b2cs" table="b2cs" title={TABLE_TITLES.b2cs} note="All other sales to unregistered buyers, added up by place of supply and rate. Credit notes against these sales are taken off here." from={from} to={to} count={counts.b2cs}>
        <table className="w-full min-w-[640px] text-sm">
          <Head cols={[["Place of supply"], ["Rate", true], ["Taxable value", true], ["CGST", true], ["SGST", true], ["IGST", true]]} />
          <tbody>
            {g.b2cs.map((r) => (
              <tr key={`${r.pos}-${r.rateBps}`} className="border-b border-border last:border-0">
                <td className={td}>{pos(r.pos)}</td>
                <RateCells r={r} />
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {([["cdnr", g.cdnr, "Credit notes to buyers who have a GSTIN, with the invoice each is against."], ["cdnur", g.cdnur, "Credit notes to unregistered buyers against a large invoice (Table 5). Notes against small sales are taken off Table 7 instead."]] as const).map(([t, rows, note]) => (
        <Card key={t} id={`t-${t}`} table={t} title={TABLE_TITLES[t]} note={note} from={from} to={to} count={rows.length}>
          <table className="w-full min-w-[900px] text-sm">
            <Head cols={[["Credit note"], ["Date"], ["Against invoice"], ["Place of supply"], ["Note value", true], ["Rate", true], ["Taxable value", true], ["CGST", true], ["SGST", true], ["IGST", true]]} />
            <tbody>
              {rows.flatMap((n) => n.rates.map((r, k) => (
                <tr key={`${n.id}-${r.rateBps}`} className="border-b border-border last:border-0">
                  <td className={td}>{k === 0 ? <>{n.number}<span className="block break-all text-xs text-ink-3">{n.gstin || n.buyer}</span></> : ""}</td>
                  <td className={`${td} whitespace-nowrap`}>{k === 0 ? formatIsoDate(n.date) : ""}</td>
                  <td className={td}>{k === 0 ? (n.originalNumber ? `${n.originalNumber}${n.originalDate ? `, ${formatIsoDate(n.originalDate)}` : ""}` : "Not found") : ""}</td>
                  <td className={td}>{k === 0 ? pos(n.pos) : ""}</td>
                  <td className={tdn}>{k === 0 ? inr(n.value) : ""}</td>
                  <RateCells r={r} />
                </tr>
              )))}
            </tbody>
          </table>
        </Card>
      ))}

      <Card id="t-hsn" table="hsn" title={TABLE_TITLES.hsn} note="Sales by HSN or SAC code and rate, credit notes taken off. Not saved means a goods line with no unit: choose one on the line items before filing." from={from} to={to} count={counts.hsn}>
        <table className="w-full min-w-[860px] text-sm">
          <Head cols={[["HSN / SAC"], ["Description"], ["Unit"], ["Quantity", true], ["Rate", true], ["Taxable value", true], ["IGST", true], ["CGST", true], ["SGST", true]]} />
          <tbody>
            {g.hsn.map((h) => (
              <tr key={`${h.hsn}-${h.uqc}-${h.rateBps}`} className="border-b border-border last:border-0">
                <td className={td}>{h.hsn || <span className="text-danger-ink">Missing</span>}</td>
                <td className={`${td} break-words`}>{h.description}</td>
                <td className={td}>{h.uqc || <span className="text-warning-ink">Not saved</span>}</td>
                <td className={tdn}>{qtyText(h.qty)}</td>
                <td className={tdn}>{rate(h.rateBps)}</td>
                <td className={tdn}>{inr(h.taxable)}</td>
                <td className={tdn}>{inr(h.igst)}</td>
                <td className={tdn}>{inr(h.cgst)}</td>
                <td className={tdn}>{inr(h.sgst)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card id="t-docs" table="docs" title={TABLE_TITLES.docs} note="The number series you used in the period. Numbers inside a range that are not an issued or cancelled document (deleted or unissued drafts) are listed so you can explain them." from={from} to={to} count={counts.docs}>
        <table className="w-full min-w-[720px] text-sm">
          <Head cols={[["Kind"], ["From"], ["To"], ["Total", true], ["Cancelled", true], ["Net issued", true], ["Not issued"]]} />
          <tbody>
            {g.docs.map((s) => (
              <tr key={`${s.nature}-${s.from}`} className="border-b border-border last:border-0">
                <td className={td}>{s.nature}</td>
                <td className={td}>{s.from}</td>
                <td className={td}>{s.to}</td>
                <td className={tdn}>{s.total}</td>
                <td className={tdn}>{s.cancelled}</td>
                <td className={tdn}>{s.total - s.cancelled}</td>
                <td className={`${td} break-words text-xs text-ink-2`}>{s.gaps.length === 0 ? "None" : s.gaps.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <section aria-label="Not covered" className="mb-6 rounded-lg border border-border bg-surface p-4 text-sm text-ink-2 shadow-sm">
        <p className="font-semibold text-ink">Not prepared on this page</p>
        <p className="mt-1">Exports and SEZ supplies (6A, 6B), nil-rated, exempt and non-GST supplies (8), reverse charge, supplies through e-commerce operators (14, 15), advances received (11), amendments of earlier months (9A, 9C, 10) and cess. Add these yourself or with your accountant. {GSTR1_TABLES.length} tables above can be downloaded as CSV, in the order of the portal&apos;s columns, for pasting into the GST Offline Tool&apos;s sheets.</p>
      </section>
    </>
  );
}
