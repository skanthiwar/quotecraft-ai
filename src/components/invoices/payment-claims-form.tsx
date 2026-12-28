"use client";

import { HandCoins } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { paymentMethodLabels } from "@/lib/payments/schemas";

const methods = Object.entries(paymentMethodLabels) as [keyof typeof paymentMethodLabels, string][];

export interface ClaimView {
  id: string;
  status: "pending" | "recorded" | "dismissed";
  payerName: string;
  /** Already formatted, e.g. "₹23,600.00". */
  amount: string;
  /** The same amount as plain digits for the box, e.g. "23600.00". */
  amountInput: string;
  /** Already formatted dates. */
  paidOn: string;
  sentOn: string;
  reference: string;
}

/**
 * What the owner sees when a client says they paid. The wording is blunt about it being only the client's word: nothing is paid
 * until the owner has looked at their own account and presses Record. Dismiss says it did not arrive and lets reminders resume.
 */
export function PaymentClaimsForm({ invoiceId, claims }: { invoiceId: string; claims: ClaimView[] }) {
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<keyof typeof paymentMethodLabels>("upi");
  // The amount the owner will record, per notice. Empty = what the client said.
  const [amounts, setAmounts] = useState<Record<string, string>>({});

  async function act(claimId: string, action: "record" | "dismiss") {
    setBusy(claimId + action);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/payment-claims/${claimId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action === "record" ? { action, method, amount: amounts[claimId] } : { action }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not save that. Please try again.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save that. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  const pending = claims.filter((c) => c.status === "pending");
  const done = claims.filter((c) => c.status !== "pending").slice(0, 3);

  return (
    <section aria-labelledby={`${id}-h`} className={`mb-5 min-w-0 rounded-lg border p-4 sm:p-5 ${pending.length ? "border-warning-ink/40 bg-warning-bg" : "border-border bg-surface"}`}>
      <h2 id={`${id}-h`} className="flex items-center gap-2 text-sm font-bold">
        <HandCoins className="size-4 text-indigo" aria-hidden /> {pending.length ? "Your client says they paid" : "Payment notices from your client"}
      </h2>

      {pending.length > 0 && (
        <>
          <p className="mt-2 text-sm text-ink-2">
            This is only their word: nothing is marked paid yet. Check your bank or UPI account, then record the payment, or dismiss the notice if the money did not arrive. Reminders for this invoice are paused for a few days.
          </p>
          <ul className="mt-3 grid gap-3">
            {pending.map((c) => (
              <li key={c.id} className="min-w-0 rounded-md border border-border bg-surface p-3">
                <p className="break-words text-sm">
                  <strong className="[overflow-wrap:anywhere]">{c.payerName}</strong> says they paid <strong>{c.amount}</strong> on {c.paidOn}.
                </p>
                {c.reference && <p className="mt-1 break-words text-xs text-ink-2">Reference: <span className="[overflow-wrap:anywhere]">{c.reference}</span></p>}
                <p className="mt-1 text-xs text-ink-3">Sent on {c.sentOn}.</p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label htmlFor={`${id}-m-${c.id}`} className="grid gap-1 text-xs font-semibold text-ink-2">
                    Received by
                    <select id={`${id}-m-${c.id}`} className="h-9 rounded-sm border border-border bg-surface px-2 text-sm font-normal" value={method} onChange={(e) => setMethod(e.target.value as keyof typeof paymentMethodLabels)}>
                      {methods.map(([k, label]) => (
                        <option key={k} value={k}>{label}</option>
                      ))}
                    </select>
                  </label>
                  <label htmlFor={`${id}-a-${c.id}`} className="grid gap-1 text-xs font-semibold text-ink-2">
                    Amount received
                    <input id={`${id}-a-${c.id}`} inputMode="decimal" autoComplete="off" className="h-9 w-32 rounded-sm border border-border bg-surface px-2 text-sm font-normal" value={amounts[c.id] ?? c.amountInput} onChange={(e) => setAmounts((a) => ({ ...a, [c.id]: e.target.value }))} />
                  </label>
                  <Button size="sm" disabled={busy !== null} onClick={() => act(c.id, "record")}>
                    {busy === c.id + "record" ? "Recording…" : "Record payment"}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => act(c.id, "dismiss")}>
                    {busy === c.id + "dismiss" ? "Dismissing…" : "It did not arrive"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {done.length > 0 && (
        <ul className="mt-3 grid gap-1 text-xs text-ink-3">
          {done.map((c) => (
            <li key={c.id} className="break-words">
              {c.status === "recorded" ? "Recorded" : "Dismissed"}: {c.payerName}, {c.amount} on {c.paidOn}.
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
