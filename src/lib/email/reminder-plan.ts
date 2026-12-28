import { z } from "zod";
import { addDays } from "@/lib/dates";

/**
 * The shape of an automatic reminder plan: how many days after the due date the first one goes, the gap between the next
 * ones, and how many in all. The limits are deliberate: a gap shorter than the 3-day cooldown would be refused anyway, and
 * more than 6 reminders stops being a reminder and starts being pressure. Checked on the server every time.
 */
export interface ReminderPlan {
  firstAfterDays: number;
  everyDays: number;
  max: number;
}

export const DEFAULT_PLAN: ReminderPlan = { firstAfterDays: 1, everyDays: 7, max: 3 };
export const PLAN_LIMITS = { firstAfterDays: { min: 0, max: 30 }, everyDays: { min: 3, max: 30 }, max: { min: 1, max: 6 } } as const;

const whole = (min: number, max: number, what: string) => z.number({ error: `Enter ${what}.` }).int(`Enter ${what}.`).min(min, `${what} must be at least ${min}.`).max(max, `${what} can be at most ${max}.`);

export const planSchema = z.object({
  firstAfterDays: whole(PLAN_LIMITS.firstAfterDays.min, PLAN_LIMITS.firstAfterDays.max, "the days before the first reminder"),
  everyDays: whole(PLAN_LIMITS.everyDays.min, PLAN_LIMITS.everyDays.max, "the days between reminders"),
  max: whole(PLAN_LIMITS.max.min, PLAN_LIMITS.max.max, "how many reminders"),
});

/** The date a schedule's first reminder goes: `first` days after the due date, but never today, so switching it on sends nothing at once. */
export function firstRunDate(dueDate: string, first: number, today: string): string {
  const wanted = addDays(dueDate, first);
  const tomorrow = addDays(today, 1);
  return wanted > tomorrow ? wanted : tomorrow;
}

/** Which wording the n-th automatic reminder (1-based) uses: friendly first, a firmer one in between, "final" for the last of several. */
export function stageFor(n: number, max: number): 1 | 2 | 3 {
  if (n <= 1) return 1;
  if (n >= max) return 3;
  return 2;
}

/** The plan in plain words, for the screens. */
export function describePlan(p: ReminderPlan): string {
  const first = p.firstAfterDays === 0 ? "on the due date" : `${p.firstAfterDays} day${p.firstAfterDays === 1 ? "" : "s"} after the due date`;
  if (p.max === 1) return `one reminder, ${first}`;
  return `the first ${first}, then every ${p.everyDays} days, ${p.max} in all`;
}
