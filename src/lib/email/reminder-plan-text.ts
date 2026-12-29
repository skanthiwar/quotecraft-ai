import type { ReminderPlan } from "./reminder-plan";

// Plain module (no "use client"): the client page (a server component) calls planToText(). Anything exported from a "use client" file is only a reference on the server.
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
