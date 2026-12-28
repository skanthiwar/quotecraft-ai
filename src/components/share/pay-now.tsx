"use client";

import { CreditCard } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

const subscribe = () => () => {};
// Razorpay sends the client back with ?razorpay_payment_link_status=paid after paying. Read on the browser only.
const returned = () => new URLSearchParams(window.location.search).get("razorpay_payment_link_status");

/**
 * "Pay now": sends the client to the sender's own Razorpay page for exactly the balance. The amount is worked out on our server;
 * nothing here chooses it. Coming back from Razorpay we never claim the money arrived: the sender's account is only updated when
 * Razorpay confirms to us, so the wording says it is being confirmed.
 */
export function PayNow({ token, sellerName, balance }: { token: string; sellerName: string; balance: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const back = useSyncExternalStore(subscribe, returned, () => null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/share/${token}/pay`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok || typeof data?.url !== "string") throw new Error(data?.error ?? "We could not start the payment. Please try again.");
      window.location.assign(data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not start the payment. Please try again.");
      setBusy(false);
    }
  }

  return (
    <section aria-label="Pay now" className="mb-6 rounded-lg border border-indigo/30 bg-lavender-soft p-5 shadow-sm">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <CreditCard aria-hidden className="size-5 text-indigo" /> Pay online
      </h2>
      {back === "paid" && (
        <p role="status" className="mt-2 rounded-md bg-success-bg px-3 py-2 text-sm text-success-ink">
          Thank you. Your payment is being confirmed by {sellerName}&apos;s payment provider. It can take a minute to show here. You do not need to pay again.
        </p>
      )}
      <p className="mt-2 text-sm text-ink-2">
        Pay <strong className="text-ink">{balance}</strong> by card, UPI or net banking on Razorpay&apos;s secure page. The money goes directly to {sellerName}; your card or bank details are never shared with QuoteCraft.
      </p>
      <Button size="lg" className="mt-3" disabled={busy} onClick={go}>
        {busy ? "Opening the payment page…" : `Pay ${balance} now`}
      </Button>
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
