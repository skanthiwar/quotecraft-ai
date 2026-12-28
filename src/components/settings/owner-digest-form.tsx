"use client";

import { Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Switch for the owner's daily summary email. Off unless the owner turns it on. It goes only to their own sign-in address,
 * at about 9 am India time, and says nothing on a day with nothing to report.
 */
export function OwnerDigestForm({ enabled, configured, email, lastSentLabel }: { enabled: boolean; configured: boolean; email: string; lastSentLabel: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/digest", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: next }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not save that. Please try again.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save that. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="digest-h" className="mt-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="digest-h" className="flex items-center gap-2 text-sm font-bold">
          <Mail className="size-4 text-indigo" aria-hidden /> Daily summary email
        </h2>
        {configured && (
          <Button size="sm" variant={enabled ? "ghost" : "primary"} disabled={busy} onClick={() => toggle(!enabled)}>
            {busy ? "Saving…" : enabled ? "Turn off" : "Turn on"}
          </Button>
        )}
      </div>
      <p className="mt-2 break-words text-sm text-ink-2">
        {enabled ? <strong className="text-ink">On. </strong> : null}
        {enabled ? "" : "Off. "}
        Every morning at about 9 am India time we email <strong className="[overflow-wrap:anywhere]">{email}</strong> a short summary: unpaid and overdue invoices, what became overdue yesterday, what is due in the next 3 days, payments you recorded, quotations your clients answered, and any email that did not go out. It goes only to you, never to a client, and nothing is sent on a day with nothing to report.
      </p>
      {enabled && lastSentLabel && <p className="mt-1 text-xs text-ink-3">Last sent on {lastSentLabel}.</p>}
      {!configured && <p className="mt-2 text-xs text-ink-3">Email sending is not switched on for this site yet, so the summary cannot be sent.</p>}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
