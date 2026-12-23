import { calculateQuote, formatMoney } from "@/lib/money";

/**
 * A realistic quotation, drawn with the SAME money engine the product uses,
 * so the figures on the marketing pages can never drift out of sync or be wrong.
 */
const ITEMS = [
  { id: "1", label: "UI/UX design (5 key pages)", quantity: "1", unitPrice: 4_500_000n },
  { id: "2", label: "Frontend development", quantity: "1", unitPrice: 8_000_000n },
  { id: "3", label: "CMS and payment integration", quantity: "1", unitPrice: 2_500_000n },
  { id: "4", label: "Maintenance (3 months)", quantity: "3", unitPrice: 500_000n },
];

export function QuotePreviewCard({ className = "" }: { className?: string }) {
  const q = calculateQuote({
    lines: ITEMS.map(({ id, quantity, unitPrice }) => ({ id, quantity, unitPrice })),
    discount: { kind: "percent", bps: 500 },
    tax: { kind: "gst_intra", rateBps: 1800 },
  });
  const amount = new Map(q.lines.map((l) => [l.id, l.amount]));
  const money = (v: bigint) => formatMoney(v, "INR");

  return (
    <div
      className={`rounded-lg border border-border bg-white p-6 text-xs text-ink shadow-lg sm:p-7 ${className}`}
      role="img"
      aria-label={`Sample quotation totalling ${money(q.total)} including GST`}
    >
      <div className="flex items-start justify-between border-b-2 border-ink pb-4">
        <div>
          <div className="font-display text-[15px] font-extrabold">Arista Digital</div>
          <div className="mt-0.5 text-[10px] text-ink-3">Pune, India</div>
        </div>
        <div className="text-right">
          <div className="font-display text-base font-bold text-indigo">Quotation</div>
          <div className="num text-[10px] text-ink-3">QT-2026-0042</div>
        </div>
      </div>

      <div className="mt-4 text-[10px] font-semibold uppercase tracking-wider text-ink-3">Prepared for</div>
      <div className="text-[13px] font-semibold">Northwind Retail Pvt. Ltd.</div>

      <div className="mt-4">
        {ITEMS.map((it) => (
          <div key={it.id} className="flex justify-between gap-4 border-b border-border py-2">
            <span className="text-ink-2">{it.label}</span>
            <span className="num font-medium">{money(amount.get(it.id)!)}</span>
          </div>
        ))}
      </div>

      <dl className="num mt-3 grid gap-1.5 text-ink-2">
        <Row label="Subtotal" value={money(q.subtotal)} />
        <Row label="Discount (5%)" value={`−${money(q.discount)}`} />
        {q.taxLines.map((t) => (
          <Row key={t.label} label={t.label} value={money(t.amount)} />
        ))}
      </dl>
      <div className="num mt-3 flex items-baseline justify-between border-t-2 border-ink pt-3 font-display text-lg font-bold">
        <span>Total</span>
        <span>{money(q.total)}</span>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt>{label}</dt>
      <dd className="text-ink">{value}</dd>
    </div>
  );
}
