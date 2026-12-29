"use client";

import { Repeat } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { ReminderPlanFields } from "@/components/share/reminder-plan-fields";
import { textToPlan, type PlanText } from "@/lib/email/reminder-plan-text";
import { Button } from "@/components/ui/button";
import { describePlan } from "@/lib/email/reminder-plan";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

export interface ClientRuleView {
  to: string;
  /** The plan in plain words, already worked out on the server. */
  planLabel: string;
}

/**
 * Automatic payment reminders for ALL of one client's unpaid invoices. Off unless the owner turns it on. The wording says what will
 * happen before anything is saved: which invoices are covered now, that the ones already overdue start tomorrow, and that the
 * owner can turn it off for the whole client or for one invoice. Nothing is sent by switching it on.
 */
export function ClientRemindersForm({
  clientId,
  configured,
  defaultTo,
  defaultReplyTo,
  plan,
  coverage,
  rule,
  preview,
}: {
  clientId: string;
  configured: boolean;
  defaultTo: string;
  defaultReplyTo: string;
  plan: PlanText;
  /** What the rule would cover right now. */
  coverage: { covered: number; overdue: number; already: number; noDueDate: number };
  rule: ClientRuleView | null;
  preview?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(!!preview);
  const [to, setTo] = useState(defaultTo);
  const [replyTo, setReplyTo] = useState(defaultReplyTo);
  const [planText, setPlanText] = useState<PlanText>(plan);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(method: "PUT" | "DELETE") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/clients/${clientId}/auto-reminders`, { method, headers: { "content-type": "application/json" }, body: method === "PUT" ? JSON.stringify({ to, replyTo, ...(textToPlan(planText) ?? { firstAfterDays: NaN }) }) : undefined });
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

  const chosen = textToPlan(planText);
  const covers = coverage.covered === 0 ? "There are no unpaid invoices with a due date to cover right now; new ones are picked up automatically each morning." : `Right now this covers ${coverage.covered} unpaid invoice${coverage.covered === 1 ? "" : "s"}${coverage.overdue ? `, ${coverage.overdue} already overdue (those start tomorrow)` : ""}. Invoices sent later are picked up automatically each morning.`;

  const all = coverage.covered + coverage.already;
  const tracked = `Right now ${all === 0 ? "no unpaid invoice with a due date is covered" : `${all} unpaid invoice${all === 1 ? " is" : "s are"} covered`}. Invoices sent later are picked up automatically each morning.`;

  return (
    <section aria-labelledby={`${id}-h`} className="mb-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-sm font-bold">
          <Repeat className="size-4 text-indigo" aria-hidden /> Automatic reminders for this client
        </h2>
        <span className="flex-1" />
        {configured && rule && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => call("DELETE")}>
            {busy ? "Turning off…" : "Turn off"}
          </Button>
        )}
        {configured && !rule && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Turn on
          </Button>
        )}
      </div>

      {!configured && <p className="mt-2 text-xs text-ink-3">Email sending is not switched on for this site yet, so reminders cannot be sent.</p>}

      {configured && rule && (
        <div className="mt-2 break-words text-sm text-ink-2">
          <p>
            <strong className="text-ink">On.</strong> Every unpaid invoice for this client gets a polite reminder at <strong className="[overflow-wrap:anywhere]">{rule.to}</strong>: {rule.planLabel}. {tracked}
          </p>
          <p className="mt-1 text-xs text-ink-3">Each invoice shows its own reminders and can be turned off on its own. Turning this off stops the reminders it started.</p>
        </div>
      )}

      {configured && !rule && (
        <p className="mt-2 text-xs text-ink-3">
          One switch for all of this client&apos;s unpaid invoices instead of one invoice at a time. Each invoice follows the plan below, the wording grows a little firmer each time, and it stops by itself when the invoice is paid or cancelled. Nothing is sent when you turn it on. {covers}
        </p>
      )}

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
          <p className="text-xs text-ink-3">{chosen ? `Plan: ${describePlan(chosen)}. ` : ""}Please make sure the address is right: these emails go out without you reviewing each one.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !to || !replyTo} onClick={() => call("PUT")}>
              {busy ? "Saving…" : "Turn on for this client"}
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
