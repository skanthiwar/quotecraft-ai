"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

type Action = "subscribe" | "cancel" | "sync";

/** The buttons on the Plan & billing page. Every real decision (who is Pro) is made on the server from Razorpay's word. */
export function BillingActions({ state }: { state: "off" | "trial" | "free" | "pending" | "pro" | "pro_cancelling" }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: Action) {
    if (action === "cancel" && !window.confirm("Cancel Pro? You keep Pro until the end of the period you have already paid for, then move to Free.")) return;
    setBusy(action);
    setError(null);
    try {
      const res = await fetch(`/api/billing/${action}`, { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Something went wrong. Please try again.");
      if (action === "subscribe" && typeof data?.url === "string") {
        window.location.assign(data.url);
        return;
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {(state === "free" || state === "trial" || state === "pending" || state === "pro_cancelling") && (
          <Button disabled={busy !== null} onClick={() => run("subscribe")}>
            {busy === "subscribe" ? "Opening payment page…" : state === "pro_cancelling" ? "Renew Pro" : "Upgrade to Pro"}
          </Button>
        )}
        {state === "pending" && (
          <Button variant="secondary" disabled={busy !== null} onClick={() => run("sync")}>
            {busy === "sync" ? "Checking…" : "I have paid: refresh"}
          </Button>
        )}
        {state === "pro" && (
          <Button variant="secondary" disabled={busy !== null} onClick={() => run("cancel")}>
            {busy === "cancel" ? "Cancelling…" : "Cancel subscription"}
          </Button>
        )}
        {(state === "pro" || state === "pro_cancelling") && (
          <Button variant="ghost" disabled={busy !== null} onClick={() => run("sync")}>
            {busy === "sync" ? "Checking…" : "Refresh status"}
          </Button>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
    </div>
  );
}
