"use client";

import { CalendarClock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

export interface ScheduleView {
  status: "scheduled" | "sending" | "sent" | "cancelled" | "failed";
  /** YYYY-MM-DD */
  sendDate: string;
  /** Already formatted for display. */
  sendLabel: string;
  to: string;
  note: string | null;
  message: string;
}

/**
 * Schedule ONE send of an invoice on a future date. Nothing is sent now. The wording says exactly what will happen: the day,
 * roughly when, that a draft is marked Sent, and that the owner can cancel until then.
 */
export function SendScheduleForm({
  documentId,
  isDraft,
  configured,
  sandbox,
  defaultTo,
  defaultReplyTo,
  minDate,
  maxDate,
  schedule,
  preview,
}: {
  documentId: string;
  isDraft: boolean;
  configured: boolean;
  sandbox: boolean;
  defaultTo: string;
  defaultReplyTo: string;
  minDate: string;
  maxDate: string;
  schedule: ScheduleView | null;
  /** Only for design checks: start with the form open. */
  preview?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(!!preview);
  const [sendDate, setSendDate] = useState(schedule?.status === "scheduled" ? schedule.sendDate : minDate);
  const [to, setTo] = useState(defaultTo);
  const [replyTo, setReplyTo] = useState(defaultReplyTo);
  const [message, setMessage] = useState(schedule?.message ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(method: "PUT" | "DELETE") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${documentId}/send-schedule`, { method, headers: { "content-type": "application/json" }, body: method === "PUT" ? JSON.stringify({ sendDate, to, replyTo, message }) : undefined });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not save that. Please try again.");
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save that. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const waiting = schedule?.status === "scheduled";
  const sending = schedule?.status === "sending";

  return (
    <section aria-labelledby={`${id}-h`} className="mb-5 rounded-lg border border-border bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-sm font-bold">
          <CalendarClock className="size-4 text-indigo" aria-hidden /> Schedule sending
        </h2>
        <span className="flex-1" />
        {configured && waiting && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => call("DELETE")}>
            {busy ? "Cancelling…" : "Cancel scheduled send"}
          </Button>
        )}
        {configured && !waiting && !sending && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {schedule ? "Schedule again" : "Schedule a send"}
          </Button>
        )}
      </div>

      {!configured && <p className="mt-2 text-xs text-ink-3">Email sending is not switched on for this site yet, so a send cannot be scheduled.</p>}
      {configured && sandbox && (
        <p role="note" className="mt-2 rounded-md bg-warning-bg px-3 py-2 text-xs text-warning-ink">
          The sender is still the email service&apos;s test address, so it can only deliver to <strong>your own</strong> address. To email clients, your sender domain has to be verified first.
        </p>
      )}

      {configured && waiting && (
        <div className="mt-2 break-words text-sm text-ink-2">
          <p>
            <strong className="text-ink">Scheduled.</strong> This invoice will be emailed to <strong>{schedule.to}</strong> on {schedule.sendLabel}, at about 9 am India time.{isDraft ? " It is marked Sent when it goes." : ""}
          </p>
          {schedule.note && <p className="mt-1 text-xs text-warning-ink">{schedule.note}</p>}
          <p className="mt-1 text-xs text-ink-3">The client gets the invoice as it is saved on that day. You can cancel until then.</p>
        </div>
      )}
      {configured && sending && <p className="mt-2 text-sm text-ink-2">Sending now…</p>}
      {configured && schedule?.status === "sent" && <p className="mt-2 break-words text-sm text-success-ink">Sent to {schedule.to} on {schedule.sendLabel}.</p>}
      {configured && (schedule?.status === "failed" || schedule?.status === "cancelled") && (
        <p className={`mt-2 break-words text-sm ${schedule.status === "failed" ? "text-danger-ink" : "text-ink-2"}`}>
          {schedule.status === "failed" ? "Not sent. " : "Cancelled. "}
          {schedule.note ?? ""}
        </p>
      )}
      {configured && !schedule && !open && <p className="mt-2 text-xs text-ink-3">Pick a day and we email your client this invoice (the link and the PDF) on that morning. Nothing is sent now.</p>}

      {open && (
        <div className="mt-3 grid gap-3">
          <label htmlFor={`${id}-date`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Send on
            <input id={`${id}-date`} type="date" min={minDate} max={maxDate} className={inputClass} value={sendDate} onChange={(e) => setSendDate(e.target.value)} />
          </label>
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
            <textarea id={`${id}-msg`} rows={2} maxLength={600} className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-sm font-normal" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Hi, here is the invoice for this month. Thank you!" />
          </label>
          <p className="text-xs text-ink-3">
            Nothing is sent now. On {sendDate || "that day"}, at about 9 am India time, we email the invoice link and PDF to this address{isDraft ? " and mark the invoice Sent" : ""}. The email goes out without you reviewing it, so please check the address. If the invoice is paid or cancelled by then, or you already emailed it, nothing is sent. You can cancel until then.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !sendDate || !to || !replyTo} onClick={() => call("PUT")}>
              {busy ? "Saving…" : "Schedule this send"}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
