"use client";

import { Download, Mail, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatMoney, toPlainDecimal } from "@/lib/money";
import { paymentMethodLabels } from "@/lib/payments/schemas";
import { ReceiptEmailForm, type ReceiptMailConfig } from "./receipt-email-form";

const methods = Object.entries(paymentMethodLabels) as [keyof typeof paymentMethodLabels, string][];
const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const emailedFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

export interface PaymentView {
  id: string;
  receiptNumber: string;
  /** Minor units as a string (a bigint cannot cross from the server as a number). */
  amountMinor: string;
  paidOn: string;
  method: keyof typeof paymentMethodLabels;
  note: string;
  /** The latest receipt email that was accepted for this payment, if any. */
  emailed?: { to: string; at: string };
}

export interface CreditNoteView {
  id: string;
  number: string | null;
  totalMinor: string;
  /** Stored status: only "sent" (issued) counts against the balance. */
  status: string;
}

/** Money received against a saved invoice: totals, the payments so far, and a form to record another. */
export function PaymentsPanel({
  invoiceId,
  currency,
  totalMinor,
  payments,
  cancelled,
  draft = false,
  today,
  creditNotes = [],
  receiptMail,
}: {
  invoiceId: string;
  currency: string;
  totalMinor: string;
  payments: PaymentView[];
  cancelled: boolean;
  /** A draft has not been issued: payments and credit notes wait until it is marked Sent. */
  draft?: boolean;
  today: string;
  creditNotes?: CreditNoteView[];
  /** When given, each payment gets an "Email receipt" button. */
  receiptMail?: ReceiptMailConfig;
}) {
  const router = useRouter();
  const id = useId();
  const total = BigInt(totalMinor);
  const paid = payments.reduce((a, p) => a + BigInt(p.amountMinor), 0n);
  const credited = creditNotes.filter((c) => c.status === "sent").reduce((a, c) => a + BigInt(c.totalMinor), 0n);
  const balance = total - paid - credited;

  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<keyof typeof paymentMethodLabels>("bank_transfer");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailing, setEmailing] = useState<string | null>(null);

  function start() {
    setAmount(toPlainDecimal(balance, currency));
    setPaidOn(today);
    setNote("");
    setError(null);
    setOpen(true);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount, paidOn, method, note }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not record that payment. Please try again.");
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not record that payment. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: PaymentView) {
    if (!window.confirm(`Delete the payment of ${formatMoney(BigInt(p.amountMinor), currency)} (${p.receiptNumber})? The receipt number will not be reused.`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/payments/${p.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setError("We could not delete that payment. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const stat = (label: string, value: string, strong = false) => (
    <div className="flex min-w-0 items-baseline justify-between gap-2 rounded-md bg-lavender-soft px-3 py-2 min-[460px]:block">
      <div className="text-[11px] font-semibold text-ink-3">{label}</div>
      <div className={`num text-sm ${strong ? "font-bold text-ink" : "font-semibold text-ink-2"}`}>{value}</div>
    </div>
  );

  return (
    <section aria-label="Payments" className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-bold">Payments</h2>
        <span className="flex-1" />
        {!cancelled && !draft && balance > 0n && !open && (
          <Button size="sm" onClick={start}>
            <Plus className="size-4" aria-hidden /> Record a payment
          </Button>
        )}
      </div>
      {draft && (
        <p className="mt-2 rounded-sm bg-lavender-soft px-3 py-2 text-xs leading-relaxed text-indigo-hover">
          Mark this invoice as Sent first. Payments and credit notes can only be added to an issued invoice, which is also when it gets its number.
        </p>
      )}
      <p className="mt-1 text-xs text-ink-3">
        Note down money you have received. QuoteCraft does not collect payments or check your bank. The invoice is marked Paid when the balance reaches zero.
      </p>

      <div className={`mt-4 grid grid-cols-1 gap-2 ${credited > 0n ? "min-[460px]:grid-cols-2 min-[700px]:grid-cols-4" : "min-[460px]:grid-cols-3"}`}>
        {stat("Invoice total", formatMoney(total, currency))}
        {credited > 0n && stat("Credited", formatMoney(credited, currency))}
        {stat("Received", formatMoney(paid, currency))}
        {stat(balance < 0n ? "Overpaid by" : "Balance due", formatMoney(balance < 0n ? -balance : balance, currency), true)}
      </div>
      {balance < 0n && (
        <p className="mt-2 text-xs text-warning-ink">The invoice total is now lower than what was received and credited. Check the payments, credit notes or the invoice amounts.</p>
      )}

      <div className="mt-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h3 className="text-sm font-bold">Credit notes</h3>
          <span className="flex-1" />
          {!cancelled && !draft && (
            <Link href={`/credit-notes/new?from=${invoiceId}`} className="text-[13px] font-semibold text-link hover:text-link-hover hover:underline">
              + Create credit note
            </Link>
          )}
        </div>
        {creditNotes.length === 0 ? (
          <p className="mt-1 text-xs text-ink-3">None. Use a credit note to reduce the amount owed after the invoice was issued (a refund, a returned item).</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {creditNotes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <Link href={`/credit-notes/${c.id}`} className="num min-w-0 flex-1 basis-32 font-semibold hover:text-link">
                  {c.number ?? "Credit note"}
                </Link>
                <span className="num font-semibold">{formatMoney(BigInt(c.totalMinor), currency)}</span>
                <span className="w-20 text-right text-xs text-ink-3">{c.status === "sent" ? "Issued" : c.status === "void" ? "Cancelled" : "Draft"}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {payments.length > 0 && (
        <ul className="mt-4 divide-y divide-border">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
              <span className="num w-24 shrink-0 text-xs text-ink-3">{dateFmt.format(new Date(`${p.paidOn}T00:00:00Z`))}</span>
              <span className="num min-w-0 flex-1 basis-40 font-semibold">
                {formatMoney(BigInt(p.amountMinor), currency)}
                <span className="ml-2 text-xs font-normal text-ink-3">
                  {paymentMethodLabels[p.method]} · {p.receiptNumber}
                  {p.note ? ` · ${p.note}` : ""}
                </span>
              </span>
              <span className="flex shrink-0 items-center">
                <a
                  href={`/api/invoices/${invoiceId}/payments/${p.id}/receipt`}
                  download
                  aria-label={`Download receipt ${p.receiptNumber}`}
                  title="Download receipt"
                  className="grid size-8 place-items-center rounded-sm text-ink-2 hover:bg-lavender-soft hover:text-ink"
                >
                  <Download className="size-4" aria-hidden />
                </a>
                {receiptMail && !cancelled && (
                  <button
                    type="button"
                    onClick={() => setEmailing(emailing === p.id ? null : p.id)}
                    aria-label={`Email receipt ${p.receiptNumber}`}
                    aria-expanded={emailing === p.id}
                    title="Email receipt"
                    className="grid size-8 place-items-center rounded-sm text-ink-2 hover:bg-lavender-soft hover:text-ink"
                  >
                    <Mail className="size-4" aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(p)}
                  aria-label={`Delete payment ${p.receiptNumber}`}
                  title="Delete payment"
                  className="grid size-8 place-items-center rounded-sm text-ink-2 hover:bg-danger-bg hover:text-danger-ink disabled:opacity-50"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </span>
              {p.emailed && <span className="min-w-0 basis-full text-xs text-ink-3 [overflow-wrap:anywhere]">Receipt emailed to {p.emailed.to} on {emailedFmt.format(new Date(p.emailed.at))}</span>}
              {receiptMail && emailing === p.id && <ReceiptEmailForm invoiceId={invoiceId} paymentId={p.id} receiptNumber={p.receiptNumber} config={receiptMail} onClose={() => setEmailing(null)} />}
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="mt-4 grid gap-3 rounded-md border border-border p-4 sm:grid-cols-2">
          <label htmlFor={`${id}-amt`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Amount received ({currency})
            <input id={`${id}-amt`} inputMode="decimal" className={`${inputClass} num`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label htmlFor={`${id}-date`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Date received
            <input id={`${id}-date`} type="date" max={today} className={inputClass} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </label>
          <label htmlFor={`${id}-method`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Paid by
            <select id={`${id}-method`} className={inputClass} value={method} onChange={(e) => setMethod(e.target.value as keyof typeof paymentMethodLabels)}>
              {methods.map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
          </label>
          <label htmlFor={`${id}-note`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Note (optional)
            <input id={`${id}-note`} className={inputClass} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Reference or cheque number" />
          </label>
          {error && <p role="alert" className="text-sm text-danger-ink sm:col-span-2">{error}</p>}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button disabled={busy || !amount.trim()} onClick={save}>{busy ? "Saving…" : "Save payment"}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {!open && error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
