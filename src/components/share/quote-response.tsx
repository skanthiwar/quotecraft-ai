"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

const inputClass = "h-11 w-full rounded-sm border border-border bg-surface px-3 text-base font-normal sm:text-sm";

export interface QuoteResponseProps {
  token: string;
  sellerName: string;
  clientName: string;
  /** Already formatted, e.g. "₹1,70,392.00". */
  total: string;
  /** Already formatted valid-until date, or null when it has no expiry. */
  validUntil: string | null;
  respond: { open: boolean; expired: boolean; answer: { action: "accepted" | "declined"; name: string; at: string } | null };
  /** Only for design checks: starts with the accept form showing. */
  defaultMode?: "accept" | "decline" | null;
}

/**
 * Lets the client accept or decline a quotation from its private page. Nothing is sent until they type their name, tick
 * the box and press the button. The answer is final from their side: only the sender can reopen it. The wording does
 * not claim a legal signature: it records the client's confirmation, and the sender keeps the record.
 */
export function QuoteResponse({ token, sellerName, clientName, total, validUntil, respond, defaultMode = null }: QuoteResponseProps) {
  const router = useRouter();
  const id = useId();
  const [mode, setMode] = useState<"accept" | "decline" | null>(defaultMode);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"accepted" | "declined" | null>(null);

  async function submit() {
    if (!mode) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/share/${token}/respond`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: mode === "accept" ? "accepted" : "declined", name, note, confirm }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not save your answer. Please try again.");
      setDone(mode === "accept" ? "accepted" : "declined");
      setMode(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save your answer. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const answer = respond.answer ?? (done ? { action: done, name, at: "" } : null);
  if (answer) {
    const accepted = answer.action === "accepted";
    return (
      <section aria-label="Your answer" role="status" className={`mb-6 flex items-start gap-3 rounded-lg border p-4 ${accepted ? "border-success-ink/30 bg-success-bg text-success-ink" : "border-border bg-lavender-soft text-ink"}`}>
        {accepted ? <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden /> : <XCircle className="mt-0.5 size-5 shrink-0" aria-hidden />}
        <div className="min-w-0">
          <p className="font-semibold">{accepted ? "Quotation accepted" : "Quotation declined"}</p>
          <p className="break-words text-sm">
            {accepted ? "Accepted" : "Declined"} by {answer.name}
            {answer.at ? ` on ${answer.at}` : ""}. {sellerName} has been told. To change this, please contact {sellerName}.
          </p>
        </div>
      </section>
    );
  }

  if (respond.expired) {
    return (
      <section aria-label="Expired" className="mb-6 rounded-lg border border-border bg-warning-bg p-4 text-warning-ink">
        <p className="font-semibold">This quotation has expired</p>
        <p className="text-sm">It was valid until {validUntil}. Please contact {sellerName} for a new one.</p>
      </section>
    );
  }
  if (!respond.open) return null;

  return (
    <section aria-labelledby={`${id}-h`} className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <h2 id={`${id}-h`} className="text-lg font-bold">Your answer</h2>
      <p className="mt-1 text-sm text-ink-2">
        Happy with this quotation? Let {sellerName} know. {validUntil ? `It is open until ${validUntil}.` : ""}
      </p>

      {!mode && (
        <div className="mt-4 flex flex-wrap gap-3">
          <Button size="lg" onClick={() => setMode("accept")}>
            Accept quotation
          </Button>
          <Button size="lg" variant="secondary" onClick={() => setMode("decline")}>
            Decline
          </Button>
        </div>
      )}

      {mode && (
        <div className="mt-4 grid gap-3">
          <label htmlFor={`${id}-name`} className="grid gap-1.5 text-sm font-semibold text-ink-2">
            Your full name
            <input id={`${id}-name`} autoComplete="name" className={inputClass} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ramesh Kumar" />
          </label>
          <label htmlFor={`${id}-note`} className="grid gap-1.5 text-sm font-semibold text-ink-2">
            {mode === "accept" ? "A note for the sender (optional)" : "Why are you declining? (optional)"}
            <textarea id={`${id}-note`} rows={3} maxLength={500} className="w-full rounded-sm border border-border bg-surface px-3 py-2 text-base font-normal sm:text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === "accept" ? "e.g. Purchase order number, or when you would like to start" : "e.g. The price is higher than our budget"} />
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-indigo" />
            <span>
              {mode === "accept" ? (
                <>I, <strong>{name.trim() || "…"}</strong>, accept this quotation of <strong>{total}</strong> for <strong>{clientName}</strong>.</>
              ) : (
                <>I, <strong>{name.trim() || "…"}</strong>, decline this quotation for <strong>{clientName}</strong>.</>
              )}
            </span>
          </label>
          <div className="flex flex-wrap gap-3">
            <Button size="lg" disabled={busy || name.trim().length < 2 || !confirm} onClick={submit}>
              {busy ? "Saving…" : mode === "accept" ? "Confirm and accept" : "Confirm and decline"}
            </Button>
            <Button size="lg" variant="ghost" disabled={busy} onClick={() => { setMode(null); setError(null); }}>
              Back
            </Button>
          </div>
          <p className="text-xs text-ink-3">{sellerName} is told right away and keeps a record of your answer. Once you answer, only {sellerName} can change it.</p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
