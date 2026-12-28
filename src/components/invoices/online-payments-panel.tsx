import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { getDb } from "@/db";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { listGatewayPayments } from "@/lib/payments/gateway";

const LABEL = { created: "Payment page opened, not paid yet", paid: "Paid and recorded", needs_review: "Needs your review", cancelled: "Cancelled", expired: "Expired without payment" } as const;

/** Online (Razorpay) payment attempts on one invoice. Renders nothing when there are none. A paid one is already a normal payment above. */
export async function OnlinePaymentsPanel({ workspaceId, invoiceId }: { workspaceId: string; invoiceId: string }) {
  const rows = await listGatewayPayments(getDb(), workspaceId, invoiceId);
  if (!rows.length) return null;
  return (
    <section aria-labelledby="online-pay-h" className="mt-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 id="online-pay-h" className="text-sm font-bold">Online payments</h2>
      <ul className="mt-3 space-y-2">
        {rows.map((r) => (
          <li key={r.id} className={`min-w-0 rounded-md border px-3 py-2 text-sm ${r.status === "needs_review" ? "border-warning-ink/30 bg-warning-bg text-warning-ink" : "border-border"}`}>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
              {r.status === "paid" ? <CheckCircle2 aria-hidden className="size-4 text-success-ink" /> : r.status === "needs_review" ? <AlertTriangle aria-hidden className="size-4" /> : <Clock aria-hidden className="size-4 text-ink-3" />}
              {formatMoney(r.amountMinor, r.currency)} · {LABEL[r.status]}
            </p>
            <p className="mt-0.5 break-words text-xs text-ink-3">
              Started {formatIsoDate(todayIst(r.createdAt))}
              {r.razorpayPaymentId ? ` · Razorpay payment ${r.razorpayPaymentId}` : ""}
            </p>
            {r.note && <p className="mt-1 break-words text-xs">{r.note}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
