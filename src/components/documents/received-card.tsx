import { Wallet } from "lucide-react";
import { formatMoney } from "@/lib/money";
import type { ReceivedThisMonth } from "@/lib/payments/received";

/** "Received in <month>": what was recorded as received this month, split into paid online and recorded by hand. All figures arrive added up by the server. */
export function ReceivedCard({ received }: { received: ReceivedThisMonth }) {
  return (
    <section aria-label="Money received this month" className="mt-4 min-w-0 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-ink-2">Received in {received.monthLabel}</div>
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-lavender text-indigo">
          <Wallet className="size-4" aria-hidden />
        </span>
      </div>
      <div className="num mt-3 break-words font-display text-[26px] font-bold tracking-tight">{formatMoney(received.total, "INR")}</div>
      <div className="mt-1 break-words text-xs text-ink-3">
        {received.count
          ? `${received.count} payment${received.count === 1 ? "" : "s"} · ${formatMoney(received.online, "INR")} paid online · ${formatMoney(received.manual, "INR")} recorded by you`
          : "No payments recorded this month yet"}
        {received.hasOtherCurrency ? " · payments in other currencies are not included" : ""}
      </div>
    </section>
  );
}
