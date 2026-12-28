"use client";

import { BellRing } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";
const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const day = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** Send one polite payment reminder for an unpaid invoice. Nothing is sent until the owner presses Send. */
export function ReminderForm({
  documentId,
  headline,
  overdue,
  configured,
  sandbox,
  defaultTo,
  defaultReplyTo,
  left,
  nextAllowedAt,
  recent,
}: {
  documentId: string;
  headline: string;
  overdue: boolean;
  configured: boolean;
  sandbox: boolean;
  defaultTo: string;
  defaultReplyTo: string;
  left: number;
  nextAllowedAt: string | null;
  recent: { to: string; status: "sent" | "failed"; at: string }[];
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(defaultTo);
  const [replyTo, setReplyTo] = useState(defaultReplyTo);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const waiting = nextAllowedAt !== null;

  async function send() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await fetch(`/api/documents/${documentId}/reminder`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to, replyTo, message }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not send that. Please try again.");
      setDone(`Reminder sent to ${to}.`);
      setMessage("");
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not send that. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-h`} className="mb-5 rounded-lg border border-border bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-sm font-bold">
          <BellRing className={`size-4 ${overdue ? "text-danger-ink" : "text-indigo"}`} aria-hidden /> Payment reminder
        </h2>
        <span className="flex-1" />
        {configured && !open && !waiting && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)} disabled={left === 0}>
            Write reminder
          </Button>
        )}
      </div>
      <p className={`mt-2 text-sm ${overdue ? "font-semibold text-danger-ink" : "text-ink-2"}`}>{headline}.</p>

      {!configured && <p className="mt-2 text-xs text-ink-3">Email sending is not switched on for this site yet. You can still send your client the share link yourself.</p>}
      {configured && sandbox && (
        <p role="note" className="mt-2 rounded-md bg-warning-bg px-3 py-2 text-xs text-warning-ink">
          The sender is still the email service&apos;s test address, so it can only deliver to <strong>your own</strong> address. To email clients, your sender domain has to be verified first.
        </p>
      )}
      {configured && waiting && <p className="mt-2 text-xs text-ink-3">A reminder was sent recently. To avoid chasing your client too often, the next one can go on {day(nextAllowedAt!)}.</p>}
      {configured && !waiting && <p className="mt-2 text-xs text-ink-3">Sends a polite reminder with the amount, the due date and the invoice link. It is never sent automatically. You have {left} email{left === 1 ? "" : "s"} left today.</p>}

      {open && (
        <div className="mt-3 grid gap-3">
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
            <textarea id={`${id}-msg`} rows={3} maxLength={600} className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-sm font-normal" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Hi, just a gentle nudge on this one. Thank you!" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !to || !replyTo} onClick={send}>
              {busy ? "Sending…" : "Send reminder"}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {done && <p role="status" className="mt-3 rounded-md bg-success-bg px-3 py-2 text-sm text-success-ink">{done}</p>}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}

      {recent.length > 0 && (
        <ul className="mt-3 space-y-0.5 text-xs text-ink-2">
          {recent.map((r, i) => (
            <li key={i} className="break-words">
              {r.status === "sent" ? "Reminder sent to" : "Could not send a reminder to"} <strong>{r.to}</strong> · {when(r.at)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
