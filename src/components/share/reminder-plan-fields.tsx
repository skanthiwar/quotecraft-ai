"use client";

import { useId } from "react";
import { PLAN_LIMITS } from "@/lib/email/reminder-plan";
import type { PlanText } from "@/lib/email/reminder-plan-text";

const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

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
