"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

export interface ReceiptMailConfig {
  configured: boolean;
  sandbox: boolean;
  defaultTo: string;
  defaultReplyTo: string;
  /** Emails left today under the shared daily cap. */
  left: number;
}

/** The small form under a payment: email its receipt (PDF attached) to the client. Nothing is sent until Send is pressed. */
export function ReceiptEmailForm({ invoiceId, paymentId, receiptNumber, config, onClose }: { invoiceId: string; paymentId: string; receiptNumber: string; config: ReceiptMailConfig; onClose: () => void }) {
  const router = useRouter();
  const id = useId();
  const [to, setTo] = useState(config.defaultTo);
  const [replyTo, setReplyTo] = useState(config.defaultReplyTo);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/payments/${paymentId}/receipt/email`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to, replyTo, message }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not send that. Please try again.");
      onClose();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not send that. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!config.configured) return <p className="basis-full text-xs text-ink-3">Email sending is not switched on for this site yet. You can still download the receipt and send it yourself.</p>;
  return (
    <div className="mt-1 grid basis-full gap-3 rounded-md border border-border p-3 sm:p-4">
      <p className="text-xs text-ink-2">Emails receipt {receiptNumber} (PDF attached) with the amount received and what is still owed. You have {config.left} email{config.left === 1 ? "" : "s"} left today.</p>
      {config.sandbox && (
        <p role="note" className="rounded-md bg-warning-bg px-3 py-2 text-xs text-warning-ink">
          The sender is still the email service&apos;s test address, so it can only deliver to <strong>your own</strong> address. To email clients, your sender domain has to be verified first.
        </p>
      )}
      <label htmlFor={`${id}-to`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
        Send to
        <input id={`${id}-to`} type="email" inputMode="email" autoComplete="off" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} placeholder="client@company.com" />
      </label>
      <label htmlFor={`${id}-reply`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
        Replies come to
        <input id={`${id}-reply`} type="email" inputMode="email" autoComplete="off" className={inputClass} value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="you@yourbusiness.com" />
      </label>
      <label htmlFor={`${id}-msg`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
        A personal note (optional)
        <textarea id={`${id}-msg`} rows={2} maxLength={600} className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-sm font-normal" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Thank you for the quick payment!" />
      </label>
      {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || !to || !replyTo || config.left === 0} onClick={send}>{busy ? "Sending…" : "Send receipt"}</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}
