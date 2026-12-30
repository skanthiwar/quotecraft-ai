import { Download, Smartphone } from "lucide-react";
import { accentStyle } from "@/lib/brand/accent";
import { StatusBadge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { formatMoney, percentLabel } from "@/lib/money";
import type { PublicDocument } from "@/lib/share/public-document";
import { PaidNotice } from "./paid-notice";
import { PayNow } from "./pay-now";
import { QuoteResponse } from "./quote-response";
import { PublicLogo } from "./public-logo";
import { ViewBeacon } from "./view-beacon";

/** What a client sees when they open a shared link: the document, its totals, and a PDF download. Read-only. */
export function PublicDocumentView({ doc, token, beacon = true }: { doc: PublicDocument; token: string; beacon?: boolean }) {
  const p = doc.pdf;
  const c = p.currency;
  const r = p.result;
  const money = (v: bigint) => formatMoney(v, c);
  const isInvoice = doc.kind === "invoice";
  const hasHsn = p.lines.some((l) => l.hsn);
  const showRate = !!p.perLineRates;
  const paid = p.paidMinor ?? 0n;
  const credited = p.creditedMinor ?? 0n;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12" style={accentStyle(p.seller.accent)}>
      {beacon && <ViewBeacon token={token} />}
      <header className="mb-6">
        <PublicLogo src={p.seller.logo ? `/api/share/${token}/logo` : null} name={p.seller.name} />
        <p className="text-sm font-semibold text-ink-2">{p.seller.name}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-[28px] font-extrabold leading-tight tracking-tight">
            {p.docLabel}
            {p.number ? <span className="text-ink-2"> {p.number}</span> : null}
          </h1>
          <StatusBadge status={doc.status} />
        </div>
        {p.title && <p className="mt-1 text-ink-2">{p.title}</p>}
      </header>

      <section aria-label="Summary" className="mb-6 grid gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm sm:grid-cols-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-2">{isInvoice ? "Billed to" : doc.kind === "credit_note" ? "Credit for" : "Prepared for"}</p>
          <p className="mt-1 break-words font-semibold">{p.clientName}</p>
          {(p.clientDetails ?? []).map((l, i) => (
            <p key={i} className="break-words text-sm text-ink-2">{l}</p>
          ))}
        </div>
        <dl className="grid gap-1 text-sm sm:text-right">
          <div className="flex justify-between gap-4 sm:justify-end"><dt className="text-ink-2">Date</dt><dd className="font-semibold">{p.issueDate}</dd></div>
          {doc.secondDate && <div className="flex justify-between gap-4 sm:justify-end"><dt className="text-ink-2">{doc.secondDate.label}</dt><dd className="font-semibold">{doc.secondDate.value}</dd></div>}
          {p.reference && <div className="flex justify-between gap-4 sm:justify-end"><dt className="text-ink-2">Reference</dt><dd className="break-words font-semibold">{p.reference}</dd></div>}
          {p.placeOfSupply && <div className="flex justify-between gap-4 sm:justify-end"><dt className="text-ink-2">Place of supply</dt><dd className="font-semibold">{p.placeOfSupply}</dd></div>}
        </dl>
      </section>

      <section aria-label="Amount" className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-indigo bg-lavender-soft p-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-2">{isInvoice && doc.balanceMinor !== null ? "Balance due" : "Total"}</p>
          <p className="mt-1 break-words text-3xl font-extrabold tabular-nums">{money(isInvoice && doc.balanceMinor !== null ? doc.balanceMinor : r.total)}</p>
          {p.amountInWords && <p className="mt-1 text-sm text-ink-2">{p.amountInWords}</p>}
          {p.inrLine && <p className="mt-1 break-words text-sm text-ink-2">{p.inrLine}</p>}
          {p.taxNote && <p className="mt-1 break-words text-sm text-ink-2">{p.taxNote}</p>}
        </div>
        <a href={`/api/share/${token}/pdf`} download className={buttonClasses("primary", "lg")}>
          <Download aria-hidden className="size-4" /> Download PDF
        </a>
      </section>

      {doc.payNow && <PayNow token={token} sellerName={p.seller.name} balance={money(doc.balanceMinor ?? 0n)} />}

      {doc.upi && (
        <section aria-label="Pay by UPI" className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="text-lg font-bold">{doc.payNow ? "Or pay by UPI" : "Pay by UPI"}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-5">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small inline SVG data URI, nothing to optimise */}
            <img src={doc.upi.qr} alt={`UPI QR code to pay ${money(doc.balanceMinor ?? 0n)}`} width={160} height={160} className="size-40 shrink-0 rounded-md border border-border bg-white p-1" />
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-sm text-ink-2">Scan with any UPI app, or on your phone tap the button. The amount is filled in: <strong className="text-ink">{money(doc.balanceMinor ?? 0n)}</strong>.</p>
              <a href={doc.upi.link} className={`${buttonClasses("primary", "lg")} mt-3`}>
                <Smartphone aria-hidden className="size-4" /> Pay with a UPI app
              </a>
              <p className="mt-3 break-all text-sm">UPI ID: <strong>{doc.upi.id}</strong></p>
            </div>
          </div>
          <p className="mt-3 text-xs text-ink-3">Check the name and amount in your UPI app before you pay. {p.seller.name} marks this invoice paid once the money arrives, so it can take a little while to show here.</p>
        </section>
      )}

      {doc.paidNotice && <PaidNotice token={token} sellerName={p.seller.name} balance={money(doc.balanceMinor ?? 0n)} balanceInput={doc.paidNotice.balanceInput} today={doc.paidNotice.today} waiting={doc.paidNotice.waiting} />}

      {doc.respond && (
        <QuoteResponse token={token} sellerName={p.seller.name} clientName={p.clientName} total={money(r.total)} validUntil={doc.secondDate?.value ?? null} respond={doc.respond} />
      )}

      <section aria-label="Items" className="mb-6 overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-lavender-soft/50 text-xs font-semibold text-ink-2">
            <tr>
              <th className="px-3 py-2 text-left">Description</th>
              {hasHsn && <th className="hidden px-3 py-2 text-left sm:table-cell">HSN/SAC</th>}
              {showRate && <th className="hidden px-3 py-2 text-right sm:table-cell">GST</th>}
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">Rate</th>
              <th className="px-3 py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {p.lines.map((l, i) => (
              <tr key={i} className="border-b border-border last:border-0">
                <td className="px-3 py-2 align-top">
                  {l.description || "Item"}
                  <span className="mt-0.5 block break-words text-xs text-ink-2 sm:hidden">
                    {money(l.unitPrice)} each{l.hsn ? ` · HSN/SAC ${l.hsn}` : ""}{showRate && l.rateBps !== undefined ? ` · GST ${percentLabel(l.rateBps)}%` : ""}
                  </span>
                </td>
                {hasHsn && <td className="hidden whitespace-nowrap px-3 py-2 align-top text-ink-2 sm:table-cell">{l.hsn ?? ""}</td>}
                {showRate && <td className="hidden whitespace-nowrap px-3 py-2 text-right align-top sm:table-cell">{l.rateBps !== undefined ? `${percentLabel(l.rateBps)}%` : ""}</td>}
                <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{l.quantity}{l.unit ? <span className="block text-xs text-ink-3">{l.unit}</span> : null}</td>
                <td className="hidden whitespace-nowrap px-3 py-2 text-right align-top tabular-nums sm:table-cell">{money(l.unitPrice)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">{money(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-label="Totals" className="mb-6 ml-auto w-full max-w-sm rounded-lg border border-border bg-surface p-4 text-sm shadow-sm">
        <Row label="Subtotal" value={money(r.subtotal)} />
        {r.discount > 0n && <Row label="Discount" value={`-${money(r.discount)}`} />}
        {r.taxLines.map((t) => <Row key={t.label} label={t.label} value={money(t.amount)} />)}
        <Row label="Total" value={money(r.total)} strong />
        {isInvoice && credited > 0n && <Row label="Credit notes" value={`-${money(credited)}`} />}
        {isInvoice && paid > 0n && <Row label="Payments received" value={`-${money(paid)}`} />}
        {isInvoice && doc.balanceMinor !== null && (paid > 0n || credited > 0n) && <Row label="Balance due" value={money(doc.balanceMinor)} strong />}
      </section>

      {p.notes && (
        <section aria-label="Notes" className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
          <h2 className="mb-1 text-sm font-bold">Notes</h2>
          <p className="whitespace-pre-line break-words text-sm text-ink-2">{p.notes}</p>
        </section>
      )}
      {isInvoice && p.seller.paymentDetails && (
        <section aria-label="How to pay" className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
          <h2 className="mb-1 text-sm font-bold">How to pay</h2>
          <p className="whitespace-pre-line break-words text-sm text-ink-2">{p.seller.paymentDetails}</p>
        </section>
      )}
      {p.seller.terms && (
        <section aria-label="Terms" className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm">
          <h2 className="mb-1 text-sm font-bold">Terms</h2>
          <p className="whitespace-pre-line break-words text-sm text-ink-2">{p.seller.terms}</p>
        </section>
      )}

      <footer className="mt-8 border-t border-border pt-4 text-center text-xs text-ink-3">
        {p.seller.details.length > 0 && <p className="mb-1">{p.seller.name} · {p.seller.details.join(" · ")}</p>}
        <p>Made with QuoteCraft AI. This page shows one document that {p.seller.name} shared with you.</p>
      </footer>
    </main>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-1 ${strong ? "border-t border-border pt-2 font-bold" : "text-ink-2"}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
