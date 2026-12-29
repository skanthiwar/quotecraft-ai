"use client";

import { Check, Copy, LayoutList } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { portalMessage } from "@/lib/share/share-message";

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

export interface PortalView {
  active: boolean;
  token: string;
  viewCount: number;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
}

/**
 * The owner's control for a client's portal: one private link that lists that client's issued quotations, invoices and credit notes.
 * Nothing is sent from here; the owner copies the link or a ready message and sends it themselves. "Opened" counts real page opens.
 */
export function ClientPortalPanel({ clientId, clientName, business, portal, unlinkedCount }: { clientId: string; clientName: string; business: string; portal: PortalView | null; /** Documents typed with this name but not linked to the client record: they are not on the portal. */ unlinkedCount: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const url = portal?.active && origin ? `${origin}/portal/${portal.token}` : "";

  async function call(method: "POST" | "DELETE", fallback: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/clients/${clientId}/portal`, { method });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? fallback);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  async function copy(what: "link" | "message") {
    try {
      await navigator.clipboard.writeText(what === "link" ? url : portalMessage({ clientName, business }, url));
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Could not copy automatically. Select the link and copy it.");
    }
  }

  return (
    <section aria-labelledby="portal-h" className="mb-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="portal-h" className="flex items-center gap-2 text-sm font-bold">
          <LayoutList className="size-4 text-indigo" aria-hidden /> Client portal
        </h2>
        {!portal?.active && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => call("POST", "We could not make the link. Please try again.")}>
            {portal ? "Turn the link back on" : "Create link"}
          </Button>
        )}
      </div>
      <p className="mt-2 break-words text-sm text-ink-2">
        One private link that lists this client&apos;s issued quotations, invoices and credit notes in one place: what needs their attention, what is still to pay, and the last 12 months. They open each document from there. They do not need an account.
      </p>
      <p className="mt-2 break-words rounded-md bg-warning-bg px-3 py-2 text-xs text-warning-ink">
        Anyone who has this link can see all of this client&apos;s current documents and balances. Send it only to them. You can turn it off or make a new one at any time.
      </p>
      {unlinkedCount > 0 && (
        <p className="mt-2 text-xs text-ink-3">
          {unlinkedCount} document{unlinkedCount === 1 ? " was" : "s were"} written with this client&apos;s name but not linked to this saved client, so {unlinkedCount === 1 ? "it is" : "they are"} not on the portal.
        </p>
      )}

      {portal?.active && (
        <div className="mt-3">
          <div className="flex flex-wrap gap-2">
            <input readOnly aria-label="Portal link" value={url} onFocus={(e) => e.currentTarget.select()} className="h-10 min-w-0 flex-1 basis-48 rounded-sm border border-border bg-canvas px-3 text-sm" />
            <Button size="sm" onClick={() => copy("link")} className="h-10">
              {copied === "link" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied === "link" ? "Copied" : "Copy"}
            </Button>
            <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-sm border border-border px-3 text-sm font-semibold hover:bg-lavender-soft">
              Preview
            </a>
          </div>
          <div className="mt-2">
            <Button size="sm" variant="secondary" onClick={() => copy("message")}>
              {copied === "message" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied === "message" ? "Message copied" : "Copy message with link"}
            </Button>
            <p className="mt-1 text-xs text-ink-3">Ready to paste into WhatsApp or SMS. You send it yourself.</p>
          </div>
          <p className="mt-3 text-sm" aria-live="polite">
            {portal.viewCount === 0 ? (
              <span className="text-ink-2">Not opened yet.</span>
            ) : (
              <span>
                <strong>Opened {portal.viewCount} time{portal.viewCount === 1 ? "" : "s"}</strong>
                <span className="text-ink-2"> · first {when(portal.firstViewedAt!)} · last {when(portal.lastViewedAt!)}</span>
              </span>
            )}
          </p>
          <p className="mt-1 text-xs text-ink-3">Counts real opens in a browser, at least 30 minutes apart. A preview inside WhatsApp, or your own visit, is not counted. Opening a document from the portal also makes that document&apos;s own link (a link you turned off stays off and is left out).</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => { if (window.confirm("Make a new portal link? The current link stops working straight away, and the open count starts again.")) void call("POST", "We could not make a new link."); }}>
              Make a new link
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm("Turn the portal off? Your client will no longer be able to open it.")) void call("DELETE", "We could not turn that off."); }}>
              Turn off
            </Button>
          </div>
        </div>
      )}
      {portal && !portal.active && <p className="mt-3 text-sm text-ink-2">The link is turned off. Nobody can open it.{portal.viewCount > 0 ? ` It was opened ${portal.viewCount} time${portal.viewCount === 1 ? "" : "s"} while it was on.` : ""}</p>}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
