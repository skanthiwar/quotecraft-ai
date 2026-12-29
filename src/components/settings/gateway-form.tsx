"use client";

import { Copy, CreditCard } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { GatewayStatus } from "@/lib/payments/gateway";

const inputClass = "h-11 w-full rounded-sm border border-border bg-surface px-3 font-mono text-base font-normal sm:text-sm";

function CopyBox({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold text-ink-2">{label}</p>
      <div className="mt-1 flex min-w-0 items-stretch gap-2">
        <code className="min-w-0 flex-1 break-all rounded-sm border border-border bg-canvas px-3 py-2 text-xs">{value}</code>
        <Button
          size="sm"
          variant="secondary"
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setDone(true);
              setTimeout(() => setDone(false), 1500);
            } catch {}
          }}
        >
          <Copy aria-hidden className="size-4" /> {done ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Connect the owner's OWN Razorpay so a client can pay an invoice online and the money goes straight to the owner. The keys are
 * tested, stored encrypted and never shown again. The webhook secret is shown once, to paste into Razorpay.
 */
export function GatewayForm({ status }: { status: GatewayStatus }) {
  const router = useRouter();
  const id = useId();
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ secret: string; hookToken: string; mode: string } | null>(null);
  const hookUrl = (token: string) => `${typeof window === "undefined" ? "" : window.location.origin}/api/payments/webhook/${token}`;

  async function call(label: string, init: RequestInit) {
    setBusy(label);
    setError(null);
    try {
      const res = await fetch("/api/settings/gateway", { ...init, headers: { "content-type": "application/json" } });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not save that. Please try again.");
      return data as Record<string, unknown>;
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save that. Please try again.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    const data = await call("connect", { method: "POST", body: JSON.stringify({ keyId, keySecret }) });
    if (data && typeof data.webhookSecret === "string") {
      setFresh({ secret: data.webhookSecret, hookToken: String(data.hookToken), mode: String(data.mode) });
      setKeySecret("");
      router.refresh();
    }
  }

  return (
    <section aria-labelledby={`${id}-h`} className="mt-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-sm font-bold">
          <CreditCard className="size-4 text-indigo" aria-hidden /> Online payments (your Razorpay)
        </h2>
        {status.connected && (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${status.enabled ? "bg-success-bg text-success-ink" : "bg-lavender-soft text-ink-2"}`}>{status.enabled ? "Pay now is on" : "Pay now is off"}</span>
        )}
      </div>

      <p className="mt-2 break-words text-sm text-ink-2">
        Let your clients pay an invoice with a card, UPI or net banking, from the invoice link. They pay on Razorpay&apos;s own page and the money goes <strong className="text-ink">straight to your Razorpay account</strong>; QuoteCraft never holds it. When Razorpay confirms the payment, it is recorded on the invoice for you. You need your own Razorpay account for this. Rupee invoices only.
      </p>

      {!status.available ? (
        <p className="mt-3 rounded-md bg-lavender-soft px-3 py-2 text-sm text-ink-2">Online payments are not switched on for this site yet. UPI payment on the invoice link keeps working.</p>
      ) : (
        <>
          {status.connected && (
            <div className="mt-3 space-y-3">
              <p className="text-sm text-ink-2">
                Connected with <strong className="break-all text-ink">{status.keyHint}</strong> ({status.mode === "live" ? "live keys: real money" : "test keys: no real money moves"}).
              </p>
              {status.mode === "test" && <p className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-ink">These are test keys. Clients will see a Razorpay test page and no real payment happens. Switch to live keys when you are ready.</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={status.enabled ? "secondary" : "primary"} disabled={busy !== null} onClick={async () => (await call("enable", { method: "PUT", body: JSON.stringify({ enabled: !status.enabled }) })) && router.refresh()}>
                  {busy === "enable" ? "Saving…" : status.enabled ? "Turn off Pay now" : "Turn on Pay now"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={async () => {
                    if (!window.confirm("Disconnect Razorpay? Clients will no longer see Pay now. A payment someone has already started can no longer be recorded automatically.")) return;
                    if (await call("disconnect", { method: "DELETE" })) {
                      setFresh(null);
                      router.refresh();
                    }
                  }}
                >
                  {busy === "disconnect" ? "Disconnecting…" : "Disconnect"}
                </Button>
              </div>
              <label className="flex min-w-0 items-start gap-2 text-sm text-ink-2">
                <input type="checkbox" className="mt-1 size-4 shrink-0 accent-indigo" checked={status.autoReceipt} disabled={busy !== null} onChange={async (e) => (await call("receipt", { method: "PUT", body: JSON.stringify({ autoReceipt: e.target.checked }) })) && router.refresh()} />
                <span>
                  <strong className="text-ink">Email my client a receipt automatically</strong> when an online payment is confirmed. It goes to the email saved on the client (never anywhere else), with the receipt PDF, and counts toward your daily email limit. Off by default.
                </span>
              </label>
              {!fresh && status.hookToken && (
                <details className="text-sm text-ink-2">
                  <summary className="cursor-pointer font-semibold text-indigo">Webhook address (needed once in Razorpay)</summary>
                  <div className="mt-2">
                    <CopyBox label="Webhook URL" value={hookUrl(status.hookToken)} />
                    <p className="mt-2 text-xs text-ink-3">The secret was shown once when you connected. If you lost it, connect again below to get a new one.</p>
                  </div>
                </details>
              )}
            </div>
          )}

          {fresh && (
            <div role="status" className="mt-4 space-y-3 rounded-md border border-indigo/30 bg-lavender-soft p-3">
              <p className="text-sm font-bold">One last step in Razorpay (do this now)</p>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-2">
                <li>Open Razorpay Dashboard &gt; Settings &gt; Webhooks &gt; Add new webhook (use the {fresh.mode === "live" ? "live" : "test"} mode that matches your keys).</li>
                <li>Paste the Webhook URL below, and the Secret below into the Secret box.</li>
                <li>Tick only <strong>payment_link.paid</strong> (also fine: payment_link.cancelled, payment_link.expired). Save.</li>
              </ol>
              <CopyBox label="Webhook URL" value={hookUrl(fresh.hookToken)} />
              <CopyBox label="Secret (shown only this once)" value={fresh.secret} />
              <p className="text-xs text-warning-ink">Without this webhook a client can still pay, but the invoice will not be marked paid by itself. Do not share the secret.</p>
              <Button size="sm" variant="secondary" onClick={() => setFresh(null)}>I have added it in Razorpay</Button>
            </div>
          )}

          <form onSubmit={connect} className="mt-4 space-y-3" aria-label={status.connected ? "Connect again with different keys" : "Connect Razorpay"}>
            <p className="text-sm font-semibold">{status.connected ? "Use different keys" : "Connect your Razorpay"}</p>
            <p className="text-xs text-ink-3">Razorpay Dashboard &gt; Settings &gt; API Keys &gt; Generate key. Start with test keys. We check them with Razorpay, then keep them encrypted and never show the secret again.</p>
            <div>
              <label htmlFor={`${id}-k`} className="text-xs font-semibold text-ink-2">Key ID</label>
              <input id={`${id}-k`} className={`${inputClass} mt-1`} value={keyId} onChange={(e) => setKeyId(e.target.value)} placeholder="rzp_test_…" autoComplete="off" spellCheck={false} />
            </div>
            <div>
              <label htmlFor={`${id}-s`} className="text-xs font-semibold text-ink-2">Key Secret</label>
              <input id={`${id}-s`} type="password" className={`${inputClass} mt-1`} value={keySecret} onChange={(e) => setKeySecret(e.target.value)} autoComplete="new-password" spellCheck={false} />
            </div>
            <Button type="submit" disabled={busy !== null || !keyId || !keySecret}>{busy === "connect" ? "Checking with Razorpay…" : status.connected ? "Save new keys" : "Connect Razorpay"}</Button>
          </form>
        </>
      )}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
