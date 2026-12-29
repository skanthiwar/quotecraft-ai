import { WalletCards } from "lucide-react";
import Link from "next/link";
import { formatMoney } from "@/lib/money";

/** "Spent in <month>": the sum of expenses the owner recorded this month. Added up by the server. */
export function SpentCard({ monthLabel, total, count, hasAny }: { monthLabel: string; total: bigint; count: number; hasAny: boolean }) {
  return (
    <section aria-label="Money spent this month" className="mt-4 min-w-0 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-ink-2">Spent in {monthLabel}</div>
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-lavender text-indigo">
          <WalletCards className="size-4" aria-hidden />
        </span>
      </div>
      <div className="num mt-3 break-words font-display text-[26px] font-bold tracking-tight">{formatMoney(total, "INR")}</div>
      <div className="mt-1 break-words text-xs text-ink-3">
        {count ? `${count} expense${count === 1 ? "" : "s"} recorded this month` : hasAny ? "No expenses recorded this month yet" : "You have not recorded any expenses yet"}
        {" · "}
        <Link href={hasAny ? "/reports/profit" : "/expenses/new"} className="font-semibold text-link hover:text-link-hover hover:underline">
          {hasAny ? "Money in and out" : "Add an expense"}
        </Link>
        {" · "}
        <Link href="/expenses" className="font-semibold text-link hover:text-link-hover hover:underline">All expenses</Link>
      </div>
    </section>
  );
}
