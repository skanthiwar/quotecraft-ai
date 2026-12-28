"use client";

import { useId } from "react";
import { PLAN_LIMITS, type ReminderPlan } from "@/lib/email/reminder-plan";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

/**
 * The three numbers of an automatic reminder plan, as text boxes so a field can be cleared while typing. The server checks the
 * limits again; the min and max here only guide the keyboard. `value` holds the raw text.
 */
export type PlanText = { firstAfterDays: string; everyDays: string; max: string };

export const planToText = (p: ReminderPlan): PlanText => ({ firstAfterDays: String(p.firstAfterDays), everyDays: String(p.everyDays), max: String(p.max) });

/** The numbers for the request, or null when one is blank or not a whole number (the server then gives its own message). */
export function textToPlan(t: PlanText): ReminderPlan | null {
  const n = (s: string) => (/^\d{1,3}$/.test(s.trim()) ? Number(s) : NaN);
  const p = { firstAfterDays: n(t.firstAfterDays), everyDays: n(t.everyDays), max: n(t.max) };
  return Object.values(p).some(Number.isNaN) ? null : p;
}

export function ReminderPlanFields({ value, onChange }: { value: PlanText; onChange: (v: PlanText) => void }) {
  const id = useId();
  const field = (key: keyof PlanText, label: string, hint: string) => (
    <label htmlFor={`${id}-${key}`} className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
      {label}
      <input id={`${id}-${key}`} type="text" inputMode="numeric" autoComplete="off" className={inputClass} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
      <span className="font-normal text-ink-3">{hint}</span>
    </label>
  );
  const L = PLAN_LIMITS;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {field("firstAfterDays", "First reminder, days after the due date", `${L.firstAfterDays.min} to ${L.firstAfterDays.max}. 0 is the due date itself.`)}
      {field("everyDays", "Then every (days)", `${L.everyDays.min} to ${L.everyDays.max}.`)}
      {field("max", "Reminders in all", `${L.max.min} to ${L.max.max}.`)}
    </div>
  );
}
