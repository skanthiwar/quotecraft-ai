"use client";

import { BellRing } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

export interface BulkItem {
  id: string;
  number: string;
  clientName: string;
  email: string | null;
  blocked: "no_email" | "link_off" | "recent_reminder" | null;
  balance: string;
  overdue: boolean;
  daysOverdue: number;
}

type Outcome = { invoiceId: string; status: "sent" | "skipped" | "failed" | "not_attempted"; to?: string; message?: string };

const REASONS: Record<NonNullable<BulkItem["blocked"]>, string> = {
  no_email: "No saved client email",
  link_off: "Share link is off",
  recent_reminder: "Reminded recently",
};

/**
 * Pick several unpaid invoices, review exactly who will be emailed, then send. Nothing is sent until the owner has seen
 * the list and pressed Send. The browser sends invoice ids only: each reminder goes to that client's saved email.
 */
export function BulkReminderForm({ items, configured, sandbox, defaultReplyTo, left, max, preview }: { items: BulkItem[]; configured: boolean; sandbox: boolean; defaultReplyTo: string; left: number; max: number; /** Only for design checks: start open at a given step. */ preview?: { step: "pick" | "review" | "done"; picked: string[]; outcomes?: Outcome[]; stopped?: string } }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(!!preview);
  const [picked, setPicked] = useState<string[]>(preview?.picked ?? []);
  const [step, setStep] = useState<"pick" | "review" | "done">(preview?.step ?? "pick");
  const [replyTo, setReplyTo] = useState(defaultReplyTo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>(preview?.outcomes ?? []);
  const [stopped, setStopped] = useState<string | null>(preview?.stopped ?? null);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const ready = items.filter((i) => !i.blocked);
  const chosen = picked.map((p) => byId.get(p)!).filter(Boolean);
  const atMax = picked.length >= max;

  const toggle = (i: BulkItem) => setPicked((p) => (p.includes(i.id) ? p.filter((x) => x !== i.id) : p.length >= max ? p : [...p, i.id]));
  const selectOverdue = () => setPicked(ready.filter((i) => i.overdue).slice(0, max).map((i) => i.id));

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/reports/overdue/remind", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ invoiceIds: picked, replyTo, confirm: true }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not send those. Please try again.");
      setOutcomes(data.outcomes ?? []);
      setStopped(data.stoppedBecause ?? null);
      setStep("done");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not send those. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setOpen(false);
    setStep("pick");
    setPicked([]);
    setOutcomes([]);
    setStopped(null);
    setError(null);
  }

  return (
    <section aria-labelledby={`${id}-h`} className="mb-6 rounded-lg border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-sm font-bold">
          <BellRing className="size-4 text-indigo" aria-hidden /> Remind several clients at once
        </h2>
        <span className="flex-1" />
        {configured && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)} disabled={left === 0 || ready.length === 0}>
            Choose invoices
          </Button>
        )}
      </div>
      <p className="mt-2 text-xs text-ink-3">
        Sends one polite reminder per invoice to that client&apos;s saved email. You choose the invoices and see who will be emailed before anything goes out. Up to {max} at a time; nothing is sent automatically.
      </p>
      {!configured && <p className="mt-2 text-xs text-ink-3">Email sending is not switched on for this site yet.</p>}
      {configured && sandbox && (
        <p role="note" className="mt-2 rounded-md bg-warning-bg px-3 py-2 text-xs text-warning-ink">
          The sender is still the email service&apos;s test address, so it can only deliver to <strong>your own</strong> address. To email clients, your sender domain has to be verified first.
        </p>
      )}

      {open && step === "pick" && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-ink-2">
            <span>{picked.length} selected (up to {max}) · {left} email{left === 1 ? "" : "s"} left today</span>
            <span className="flex-1" />
            <button type="button" className="font-semibold text-indigo hover:underline" onClick={selectOverdue}>Select overdue</button>
            <button type="button" className="font-semibold text-indigo hover:underline" onClick={() => setPicked([])}>Clear</button>
          </div>
          <ul className="divide-y divide-border rounded-md border border-border">
            {items.map((i) => {
              const disabled = i.blocked !== null || (!picked.includes(i.id) && atMax);
              return (
                <li key={i.id} className="flex items-start gap-3 px-3 py-2.5">
                  <input id={`${id}-${i.id}`} type="checkbox" className="mt-1 size-4 shrink-0" checked={picked.includes(i.id)} disabled={disabled} onChange={() => toggle(i)} />
                  <label htmlFor={`${id}-${i.id}`} className={`min-w-0 flex-1 text-sm ${i.blocked ? "text-ink-3" : ""}`}>
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-semibold">{i.number}</span>
                      <span className="min-w-0 [overflow-wrap:anywhere]">{i.clientName}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-ink-3 [overflow-wrap:anywhere]">
                      {i.blocked ? REASONS[i.blocked] : i.email}
                      {" · "}
                      <span className={i.overdue ? "font-semibold text-danger-ink" : ""}>{i.overdue ? `${i.daysOverdue} day${i.daysOverdue === 1 ? "" : "s"} overdue` : "Not overdue yet"}</span>
                    </span>
                  </label>
                  <span className="num shrink-0 text-sm font-semibold">{i.balance}</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={picked.length === 0} onClick={() => setStep("review")}>Review {picked.length || ""} reminder{picked.length === 1 ? "" : "s"}</Button>
            <Button size="sm" variant="ghost" onClick={reset}>Cancel</Button>
          </div>
        </div>
      )}

      {open && step === "review" && (
        <div className="mt-4 grid gap-3">
          <p className="text-sm font-semibold">You are about to email {chosen.length} client{chosen.length === 1 ? "" : "s"}:</p>
          <ul className="divide-y divide-border rounded-md border border-border text-sm">
            {chosen.map((i) => (
              <li key={i.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2">
                <span className="font-semibold">{i.number}</span>
                <span className="min-w-0 flex-1 basis-40 text-ink-2 [overflow-wrap:anywhere]">{i.clientName} · {i.email}</span>
                <span className="num font-semibold">{i.balance}</span>
              </li>
            ))}
          </ul>
          <label htmlFor={`${id}-reply`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Replies come to
            <input id={`${id}-reply`} type="email" inputMode="email" autoComplete="off" className={inputClass} value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="you@yourbusiness.com" />
          </label>
          <p className="text-xs text-ink-3">Each email is a separate, polite reminder with that invoice&apos;s balance, due date and private link. It uses one of your {left} emails left today for each. A client with several invoices gets one email per invoice.</p>
          {error && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !replyTo || chosen.length === 0} onClick={send}>{busy ? "Sending…" : `Send ${chosen.length} reminder${chosen.length === 1 ? "" : "s"}`}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setStep("pick")}>Back</Button>
          </div>
        </div>
      )}

      {open && step === "done" && (
        <div className="mt-4 grid gap-3">
          <p role="status" className="text-sm font-semibold">
            {outcomes.filter((o) => o.status === "sent").length} of {outcomes.length} reminder{outcomes.length === 1 ? "" : "s"} sent.
          </p>
          <ul className="divide-y divide-border rounded-md border border-border text-sm">
            {outcomes.map((o) => {
              const i = byId.get(o.invoiceId);
              return (
                <li key={o.invoiceId} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2">
                  <span className="font-semibold">{i?.number ?? "Invoice"}</span>
                  <span className={`min-w-0 flex-1 basis-40 [overflow-wrap:anywhere] ${o.status === "sent" ? "text-success-ink" : "text-danger-ink"}`}>
                    {o.status === "sent" ? `Sent to ${o.to}` : o.status === "skipped" ? `Not sent: ${o.message}` : o.status === "not_attempted" ? "Not sent (stopped early)" : `Failed: ${o.message}`}
                  </span>
                </li>
              );
            })}
          </ul>
          {stopped && <p role="note" className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-ink">{stopped}</p>}
          <p className="text-xs text-ink-3">&quot;Sent&quot; means the email service accepted it. We cannot see whether it was delivered or read.</p>
          <div><Button size="sm" variant="secondary" onClick={reset}>Done</Button></div>
        </div>
      )}
    </section>
  );
}
