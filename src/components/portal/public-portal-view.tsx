import { accentStyle } from "@/lib/brand/accent";
import { PublicLogo } from "@/components/share/public-logo";
import { ViewBeacon } from "@/components/share/view-beacon";
import type { PortalRow, PortalTone, PublicPortal } from "@/lib/portal/portal-data";

const TONE: Record<PortalTone, string> = {
  danger: "bg-danger-bg text-danger-ink",
  warning: "bg-warning-bg text-warning-ink",
  success: "bg-success-bg text-success-ink",
  info: "bg-lavender-soft text-indigo",
  neutral: "bg-canvas text-ink-2",
};
const KIND = { quotation: "Quotation", invoice: "Invoice", credit_note: "Credit note" } as const;

function Row({ row, token }: { row: PortalRow; token: string }) {
  return (
    // A plain link on purpose: opening it makes the document's own link if needed, so the site must not prefetch it.
    <li>
      <a href={`/portal/${token}/d/${row.id}`} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm transition-colors hover:border-indigo sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ink-2">{KIND[row.kind]}{row.number ? ` ${row.number}` : ""}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[row.tone]}`}>{row.statusLabel}</span>
          </span>
          <span className="mt-1 block break-words font-semibold">{row.title || "Untitled"}</span>
          <span className="mt-0.5 block text-sm text-ink-2">{row.dateLabel}</span>
        </span>
        <span className="shrink-0 sm:text-right">
          <span className="block break-words text-lg font-bold tabular-nums">{row.amount}</span>
          <span className="block text-xs text-ink-3">{row.amountNote}</span>
          <span className="mt-1 block text-sm font-semibold text-link">Open</span>
        </span>
      </a>
    </li>
  );
}

/** What a client sees when they open their portal link: what needs them, what they have had recently, and where each document opens. Read-only. */
export function PublicPortalView({ portal, token, beacon = true }: { portal: PublicPortal; token: string; beacon?: boolean }) {
  const empty = portal.open.length === 0 && portal.recent.length === 0;
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12" style={accentStyle(portal.accent)}>
      {beacon && <ViewBeacon token={token} endpoint={`/api/portal/${token}/view`} />}
      <header className="mb-6">
        <PublicLogo src={portal.hasLogo ? `/api/portal/${token}/logo` : null} name={portal.business} />
        <p className="text-sm font-semibold text-ink-2">{portal.business}</p>
        <h1 className="mt-1 break-words text-[28px] font-extrabold leading-tight tracking-tight">Your documents</h1>
        <p className="mt-1 break-words text-ink-2">Prepared for {portal.clientName} · {portal.todayLabel}</p>
      </header>

      {portal.totals.length > 0 && (
        <section aria-label="What is still to pay" className="mb-6 grid gap-3 min-[480px]:grid-cols-2">
          {portal.totals.map((t) => (
            <div key={t.currency} className="min-w-0 rounded-lg border border-indigo bg-lavender-soft p-4 shadow-sm">
              <p className="text-xs font-semibold text-ink-2">Still to pay ({t.currency})</p>
              <p className="mt-1 break-words text-2xl font-extrabold tabular-nums">{t.outstanding}</p>
              <p className="mt-1 text-sm text-ink-2">
                {t.invoiceCount} invoice{t.invoiceCount === 1 ? "" : "s"}
                {t.overdueCount > 0 ? `, ${t.overdueCount} past the due date (${t.overdue})` : ", none past the due date"}
              </p>
            </div>
          ))}
        </section>
      )}

      {empty && <p className="rounded-lg border border-dashed border-border bg-surface p-6 text-center text-sm text-ink-2">There is nothing to show here right now.</p>}

      {portal.open.length > 0 && (
        <section aria-labelledby="portal-open" className="mb-8">
          <h2 id="portal-open" className="mb-3 text-lg font-bold">Needs your attention</h2>
          <ul className="grid gap-3">{portal.open.map((r) => <Row key={r.id} row={r} token={token} />)}</ul>
        </section>
      )}

      {portal.recent.length > 0 && (
        <section aria-labelledby="portal-recent" className="mb-8">
          <h2 id="portal-recent" className="mb-3 text-lg font-bold">Recent</h2>
          <ul className="grid gap-3">{portal.recent.map((r) => <Row key={r.id} row={r} token={token} />)}</ul>
        </section>
      )}

      <p className="text-xs text-ink-3">
        This shows documents from the last 12 months and anything still open.{portal.hidden > 0 ? ` ${portal.hidden} more document${portal.hidden === 1 ? " is" : "s are"} not listed here.` : ""} The amounts are the latest saved ones. Not sure this is genuine? Contact {portal.business} directly before you pay anything.
      </p>
    </main>
  );
}
