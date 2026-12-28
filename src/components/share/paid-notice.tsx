"use client";

import { CheckCircle2, HandCoins } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

const inputClass = "h-11 w-full rounded-sm border border-border bg-surface px-3 text-base font-normal sm:text-sm";

export interface PaidNoticeProps {
  token: string;
  sellerName: string;
  /** The balance already formatted for display, e.g. "₹23,600.00". */
  balance: string;
  /** The same balance as plain digits for the box, e.g. "23600.00". The server checks the real balance again. */
  balanceInput: string;
  /** Today's date (YYYY-MM-DD), the latest date that can be chosen. */
  today: string;
  /** A notice was already sent and the sender has not dealt with it yet. */
  waiting: boolean;
  /** Only for design checks: starts with the form showing. */
  preview?: boolean;
}

/**
 * "Already paid? Tell the sender." Lets the client say they paid, with the amount, the date and an optional bank or UPI reference.
 * It does NOT mark anything paid: the sender checks their own account and confirms. The wording says exactly that, so a client is
 * never told the payment was received when it was only reported.
 */
export function PaidNotice({ token, sellerName, balance, balanceInput, today, waiting, preview }: PaidNoticeProps) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(!!preview);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState(balanceInput);
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/share/${token}/paid`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, amount, paidOn, reference, confirm }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not send your notice. Please try again.");
      setDone(true);
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not send your notice. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done || waiting) {
    return (
      <section aria-label="Payment notice" role="status" className="mb-6 flex items-start gap-3 rounded-lg border border-success-ink/30 bg-success-bg p-4 text-success-ink">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="font-semibold">Payment notice sent</p>
          <p className="break-words text-sm">{sellerName} has been told. They will check their account and mark this invoice paid once they see the money. This page updates then.</p>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby={`${id}-h`} className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-lg font-bold">
          <HandCoins className="size-5 text-indigo" aria-hidden /> Already paid?
        </h2>
        <span className="flex-1" />
        {!open && (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            I have paid
          </Button>
        )}
      </div>
      <p className="mt-2 text-sm text-ink-2">
        Paid {balance} to {sellerName} already? Tell them here. This only sends them a note: they check their own account and mark the invoice paid themselves.
      </p>

      {open && (
        <div className="mt-4 grid gap-3">
          <label htmlFor={`${id}-name`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Your name
            <input id={`${id}-name`} type="text" autoComplete="name" maxLength={120} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label htmlFor={`${id}-amt`} className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
              Amount you paid
              <input id={`${id}-amt`} type="text" inputMode="decimal" autoComplete="off" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label htmlFor={`${id}-date`} className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
              Date you paid
              <input id={`${id}-date`} type="date" max={today} className={inputClass} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </label>
          </div>
          <label htmlFor={`${id}-ref`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            UPI or bank reference (optional)
            <input id={`${id}-ref`} type="text" autoComplete="off" maxLength={60} className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. the UTR number" />
            <span className="font-normal text-ink-3">It helps {sellerName} find the payment faster.</span>
          </label>
          <label className="flex items-start gap-2 text-sm text-ink-2">
            <input type="checkbox" className="mt-1 size-4 shrink-0" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            <span>I confirm that I have made this payment.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !confirm || name.trim().length < 2} onClick={submit}>
              {busy ? "Sending…" : "Send notice"}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
