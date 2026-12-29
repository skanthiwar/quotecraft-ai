"use client";

import { Repeat } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { describePlan, stageFor } from "@/lib/email/reminder-plan";
import { ReminderPlanFields } from "./reminder-plan-fields";
import { planToText, textToPlan, type PlanText } from "@/lib/email/reminder-plan-text";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

export interface AutoView {
  active: boolean;
  /** YYYY-MM-DD already formatted for display */
  nextLabel: string;
  sentCount: number;
  max: number;
  to: string;
  note: string | null;
  /** Date the last automatic reminder went out, already formatted, or null if none yet. */
  lastSentLabel?: string | null;
  /** True when a rule for the whole client created this schedule. */
  fromClient?: boolean;
}

const WORDING = { 1: "the friendly reminder", 2: "the second reminder", 3: "the final reminder" } as const;

/**
 * Automatic payment reminders for one invoice. Off unless the owner switches it on here. The plan is stated in words
 * before it is switched on: first reminder the day after the due date, then weekly, a few times, and it stops by itself.
 */
export function AutoReminderForm({
  documentId,
  configured,
  hasDueDate,
  defaultTo,
  defaultReplyTo,
  firstAfterDays,
  everyDays,
  max,
  auto,
}: {
  documentId: string;
  configured: boolean;
  hasDueDate: boolean;
  defaultTo: string;
  defaultReplyTo: string;
  firstAfterDays: number;
  everyDays: number;
  max: number;
  auto: AutoView | null;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(defaultTo);
  const [replyTo, setReplyTo] = useState(defaultReplyTo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planText, setPlanText] = useState<PlanText>(planToText({ firstAfterDays, everyDays, max }));

  async function call(method: "PUT" | "DELETE") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${documentId}/reminder-schedule`, { method, headers: { "content-type": "application/json" }, body: method === "PUT" ? JSON.stringify({ to, replyTo, ...(textToPlan(planText) ?? { firstAfterDays: NaN }) }) : undefined });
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

  const chosen = textToPlan(planText) ?? { firstAfterDays, everyDays, max };
  const plan = `We email your client a polite reminder: ${describePlan(chosen)}. The wording grows a little firmer each time: friendly, then a second reminder, then a final one. It never threatens or adds fees. It stops by itself when the invoice is paid or cancelled, and you can turn it off any time.`;

  return (
    <section aria-labelledby={`${id}-h`} className="mb-5 rounded-lg border border-border bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-sm font-bold">
          <Repeat className="size-4 text-indigo" aria-hidden /> Automatic reminders
        </h2>
        <span className="flex-1" />
        {configured && hasDueDate && auto?.active && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => call("DELETE")}>
            {busy ? "Turning off…" : "Turn off"}
          </Button>
        )}
        {configured && hasDueDate && !auto?.active && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {auto ? "Turn on again" : "Turn on"}
          </Button>
        )}
      </div>

      {!configured && <p className="mt-2 text-xs text-ink-3">Email sending is not switched on for this site yet, so reminders cannot be sent.</p>}
      {configured && !hasDueDate && <p className="mt-2 text-xs text-ink-3">Add a due date to this invoice to use automatic reminders. They count from the due date.</p>}

      {configured && hasDueDate && auto?.active && (
        <div className="mt-2 break-words text-sm text-ink-2">
          <p>
            <strong className="text-ink">On.</strong> Next ({WORDING[stageFor(auto.sentCount + 1, auto.max)]}) to <strong>{auto.to}</strong> on {auto.nextLabel}. {auto.sentCount} of {auto.max} sent{auto.lastSentLabel ? `, the last on ${auto.lastSentLabel}` : ""}.
          </p>
          {auto.fromClient && <p className="mt-1 text-xs text-ink-3">Set up by the automatic reminders you turned on for this client. You can turn this invoice off on its own.</p>}
          {auto.note && <p className="mt-1 text-xs text-warning-ink">Last problem: {auto.note}</p>}
          <p className="mt-1 text-xs text-ink-3">If you send a reminder yourself, the next automatic one waits for the gap, so your client is never chased twice in a few days.</p>
        </div>
      )}
      {configured && hasDueDate && auto && !auto.active && <p className="mt-2 text-sm text-ink-2">Off. {auto.note ?? ""}</p>}
      {configured && hasDueDate && !auto?.active && <p className="mt-2 text-xs text-ink-3">{plan}</p>}

      {open && (
        <div className="mt-3 grid gap-3">
          <ReminderPlanFields value={planText} onChange={setPlanText} />
          <label htmlFor={`${id}-to`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Send to
            <input id={`${id}-to`} type="email" inputMode="email" autoComplete="off" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} placeholder="client@company.com" />
          </label>
          <label htmlFor={`${id}-reply`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Replies come to
            <input id={`${id}-reply`} type="email" inputMode="email" autoComplete="off" className={inputClass} value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="you@yourbusiness.com" />
          </label>
          <p className="text-xs text-ink-3">Nothing is sent now. Please make sure the address is right: these emails go out without you reviewing each one.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !to || !replyTo} onClick={() => call("PUT")}>
              {busy ? "Saving…" : "Turn on automatic reminders"}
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
