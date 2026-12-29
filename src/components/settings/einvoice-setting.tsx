"use client";

import { FileCheck2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Switch for the e-invoice tools. Off unless the business says it must issue e-invoices, so small customers never see them. */
export function EinvoiceSetting({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/einvoice", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: next }) });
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
    <section aria-labelledby="einv-h" className="mt-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="einv-h" className="flex items-center gap-2 text-sm font-bold">
          <FileCheck2 className="size-4 text-indigo" aria-hidden /> E-invoicing (IRN)
        </h2>
        <Button size="sm" variant={enabled ? "ghost" : "primary"} disabled={busy} onClick={() => toggle(!enabled)}>
          {busy ? "Saving…" : enabled ? "Turn off" : "Turn on"}
        </Button>
      </div>
      <p className="mt-2 break-words text-sm text-ink-2">
        {enabled ? <strong className="text-ink">On. </strong> : "Off. "}
        E-invoicing is a government rule for businesses with a yearly turnover above about ₹5 crore: each invoice to a business with a GSTIN is registered on the
        government e-invoice portal, which gives it an IRN and a QR code. Most small businesses do not need it. Turn this on only if it applies to you, and ask your
        accountant to confirm.
      </p>
      <p className="mt-2 break-words text-xs text-ink-3">
        When on, each issued invoice and credit note gets an E-invoice section: you download a file, upload it on the portal, and paste the answer back. QuoteCraft AI
        does not connect to the portal itself. Once an IRN is recorded, the document is locked.
      </p>
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
