"use client";

import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

export interface OnlinePaymentView {
  id: string;
  status: "created" | "paid" | "needs_review" | "resolved" | "cancelled" | "expired";
  /** Already formatted, e.g. "₹23,600.00". */
  amount: string;
  startedOn: string;
  paymentId: string | null;
  note: string;
}

const LABEL: Record<OnlinePaymentView["status"], string> = {
  created: "Payment page opened, not paid yet",
  paid: "Paid and recorded",
  needs_review: "Needs your review",
  resolved: "Dealt with",
  cancelled: "Cancelled",
  expired: "Expired without payment",
};

/**
 * Online (Razorpay) payment attempts on one invoice. A flagged one explains what to check and has one button to say it has been dealt
 * with; the button never records money (if the money really arrived, the owner records it in Payments, by hand).
 */
export function OnlinePaymentsList({ invoiceId, rows }: { invoiceId: string; rows: OnlinePaymentView[] }) {
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function resolve(paymentId: string) {
    setBusy(paymentId);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/online-payments/${paymentId}`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not save that. Please try again.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save that. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby={`${id}-h`} className="mt-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 id={`${id}-h`} className="text-sm font-bold">Online payments</h2>
      <ul className="mt-3 space-y-2">
        {rows.map((r) => (
          <li key={r.id} className={`min-w-0 rounded-md border px-3 py-2 text-sm ${r.status === "needs_review" ? "border-warning-ink/30 bg-warning-bg text-warning-ink" : "border-border"}`}>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
              {r.status === "paid" ? <CheckCircle2 aria-hidden className="size-4 text-success-ink" /> : r.status === "needs_review" ? <AlertTriangle aria-hidden className="size-4" /> : <Clock aria-hidden className="size-4 text-ink-3" />}
              {r.amount} · {LABEL[r.status]}
            </p>
            <p className="mt-0.5 break-words text-xs text-ink-3">
              Started {r.startedOn}
              {r.paymentId ? ` · Razorpay payment ${r.paymentId}` : ""}
            </p>
            {r.note && <p className="mt-1 break-words text-xs">{r.note}</p>}
            {r.status === "needs_review" && (
              <div className="mt-2">
                <p className="text-xs">Check your Razorpay dashboard. If the money really reached you, record it under Payments on this page; if you refunded it, nothing more to record. Then press the button so it stops reminding you.</p>
                <Button size="sm" variant="secondary" className="mt-2" disabled={busy !== null} onClick={() => resolve(r.id)}>
                  {busy === r.id ? "Saving…" : "I have dealt with this"}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
