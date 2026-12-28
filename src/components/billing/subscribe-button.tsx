"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Opens the Razorpay payment page for Pro. Who is Pro is decided on the server from Razorpay's word, never here. */
export function SubscribeButton({ label = "Subscribe to Pro" }: { label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/subscribe", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok || typeof data?.url !== "string") throw new Error(data?.error ?? "Something went wrong. Please try again.");
      window.location.assign(data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div>
      <Button disabled={busy} onClick={go}>{busy ? "Opening payment page…" : label}</Button>
      {error && <p role="alert" className="mt-2 text-sm text-danger-ink">{error}</p>}
    </div>
  );
}
