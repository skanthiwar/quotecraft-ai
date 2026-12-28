"use client";

import { Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { EmailView } from "./share-link-panel";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** Email the document to the client: the private link plus the PDF. Replies go to the address given here. */
export function EmailForm({
  documentId,
  email,
  defaultOpen = false,
  endpoint = `/api/documents/${documentId}/email`,
  extra,
  toField = "to",
  placeholder = "Hi, please find the invoice for this month. Thank you!",
}: {
  documentId: string;
  email: EmailView;
  /** Only for design checks: starts with the form showing. */
  defaultOpen?: boolean;
  /** Where to post. Defaults to the document email route; a client statement uses its own. */
  endpoint?: string;
  /** Extra fields sent with every request (a statement sends its currency and period). */
  extra?: Record<string, unknown>;
  /** The name of the recipient field in the request. */
  toField?: string;
  placeholder?: string;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  const [to, setTo] = useState(email.defaultTo);
  const [replyTo, setReplyTo] = useState(email.defaultReplyTo);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const left = Math.max(0, email.cap - email.sentToday);

  async function send() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...extra, [toField]: to, replyTo, message }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not send that. Please try again.");
      setDone(`Sent to ${to}.`);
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
    <div className="mt-5 border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex items-center gap-2 text-sm font-bold">
          <Mail className="size-4 text-indigo" aria-hidden /> Email it to your client
        </h3>
        <span className="flex-1" />
        {email.configured && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)} disabled={left === 0}>
            Write email
          </Button>
        )}
      </div>

      {!email.configured && <p className="mt-2 text-xs text-ink-3">Email sending is not switched on for this site yet. You can still copy the link above and send it yourself.</p>}
      {email.configured && email.sandbox && (
        <p role="note" className="mt-2 rounded-md bg-warning-bg px-3 py-2 text-xs text-warning-ink">
          The sender is still the email service&apos;s test address, so it can only deliver to <strong>your own</strong> address. To email clients, your sender domain has to be verified first.
        </p>
      )}
      {email.configured && <p className="mt-2 text-xs text-ink-3">Sends the link and the PDF from your business name. Replies go to the address you choose. You have {left} email{left === 1 ? "" : "s"} left today.</p>}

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
            <textarea id={`${id}-msg`} rows={3} maxLength={600} className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-sm font-normal" value={message} onChange={(e) => setMessage(e.target.value)} placeholder={placeholder} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !to || !replyTo} onClick={send}>
              {busy ? "Sending…" : "Send email"}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {done && <p role="status" className="mt-3 rounded-md bg-success-bg px-3 py-2 text-sm text-success-ink">{done}</p>}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}

      {email.recent.length > 0 && (
        <div className="mt-3">
          <ul className="space-y-0.5 text-xs text-ink-2">
            {email.recent.map((r, i) => (
              <li key={i} className="break-words">
                {r.status === "sent" ? "Emailed to" : "Could not email"} <strong>{r.to}</strong> · {when(r.at)}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-ink-3">&quot;Emailed&quot; means the email service accepted it. We cannot see whether it was delivered or read. The open count above shows when your client actually opened the link.</p>
        </div>
      )}
    </div>
  );
}
