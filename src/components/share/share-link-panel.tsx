"use client";

import { Check, Copy, Link2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { shareMessage, type ShareMessageSeed } from "@/lib/share/share-message";
import { EmailForm } from "./email-form";

export interface EmailView {
  /** Email sending is switched on for this site. */
  configured: boolean;
  /** The sender is Resend's test address: it can only deliver to the account owner. */
  sandbox: boolean;
  defaultTo: string;
  defaultReplyTo: string;
  sentToday: number;
  cap: number;
  recent: { to: string; status: "sent" | "failed"; at: string }[];
}

export interface ShareView {
  active: boolean;
  token: string;
  viewCount: number;
  /** ISO timestamps */
  firstViewedAt: string | null;
  lastViewedAt: string | null;
}

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/**
 * Share a quotation, invoice or credit note with a private link. The client opens a clean read-only page and can
 * download the PDF. "Opened" counts real page opens in a browser; nothing is sent from here.
 */
export function ShareLinkPanel({ documentId, share, issued, email, message }: { documentId: string; /** Wording for "Copy message", built on the server from saved figures. */ message?: ShareMessageSeed; share: ShareView | null; /** False while the document is still a draft: a link is only for issued documents. */ issued: boolean; email?: EmailView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState<"send" | "remind" | null>(null);

  // The address is built in the browser (after the page loads) so it always matches the site being used.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const url = share?.active && origin ? `${origin}/share/${share.token}` : "";

  async function call(method: "POST" | "DELETE", fallback: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${documentId}/share`, { method });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? fallback);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy automatically. Select the link and copy it.");
    }
  }

  async function copyMessage(mode: "send" | "remind") {
    if (!message) return;
    try {
      await navigator.clipboard.writeText(shareMessage(message, url, mode));
      setCopiedMsg(mode);
      setTimeout(() => setCopiedMsg(null), 2000);
    } catch {
      setError("Could not copy automatically. Copy the link instead and type your own message.");
    }
  }

  return (
    <section aria-label="Share with your client" className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Link2 className="size-4 text-indigo" aria-hidden /> Share with your client
        </h2>
        <span className="flex-1" />
        {!share?.active && (
          <Button size="sm" variant="secondary" disabled={busy || !issued} onClick={() => call("POST", "We could not make the link. Please try again.")}>
            {share ? "Turn the link back on" : "Create link"}
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-3">
        {issued
          ? "Send this private link on WhatsApp, SMS or email. Your client sees this one document and can download the PDF. They do not need an account. Anyone who has the link can open it, so share it only with them."
          : "Mark this as Sent first. A link is only for something you have issued."}
      </p>

      {share?.active && (
        <div className="mt-3">
          <div className="flex flex-wrap gap-2">
            <input readOnly aria-label="Share link" value={url} onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 basis-60 rounded-sm border border-border bg-canvas px-3 text-sm" />
            <Button size="sm" onClick={copy} className="h-10">
              {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Copied" : "Copy"}
            </Button>
            <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-sm border border-border px-3 text-sm font-semibold hover:bg-lavender-soft">
              Preview
            </a>
          </div>
          {message && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => copyMessage("send")}>
                {copiedMsg === "send" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copiedMsg === "send" ? "Message copied" : "Copy message with link"}
              </Button>
              {message.canRemind && (
                <Button size="sm" variant="secondary" onClick={() => copyMessage("remind")}>
                  {copiedMsg === "remind" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copiedMsg === "remind" ? "Reminder copied" : "Copy reminder message"}
                </Button>
              )}
              <span className="text-xs text-ink-3">Ready to paste into WhatsApp or SMS. You send it yourself.</span>
            </div>
          )}
          <p className="mt-3 text-sm" aria-live="polite">
            {share.viewCount === 0 ? (
              <span className="text-ink-2">Not opened yet.</span>
            ) : (
              <span>
                <strong>Opened {share.viewCount} time{share.viewCount === 1 ? "" : "s"}</strong>
                <span className="text-ink-2"> · first {when(share.firstViewedAt!)} · last {when(share.lastViewedAt!)}</span>
              </span>
            )}
          </p>
          <p className="mt-1 text-xs text-ink-3">Counts real opens in a browser, at least 30 minutes apart. A preview inside WhatsApp, or your own visit, is not counted.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Make a new link? The current link stops working straight away, and the open count starts again.")) void call("POST", "We could not make a new link.");
              }}
            >
              Make a new link
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Turn this link off? Your client will no longer be able to open it.")) void call("DELETE", "We could not turn that off.");
              }}
            >
              Turn off
            </Button>
          </div>
          {email && <EmailForm documentId={documentId} email={email} />}
        </div>
      )}
      {share && !share.active && <p className="mt-3 text-sm text-ink-2">The link is turned off. Nobody can open it.{share.viewCount > 0 ? ` It was opened ${share.viewCount} time${share.viewCount === 1 ? "" : "s"} while it was on.` : ""}</p>}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
