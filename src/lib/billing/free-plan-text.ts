import { PLANS } from "./plans";

/**
 * The plain-language wording of what the Free plan means after the free trial. One place, built from the real plan limits
 * (plans.ts), so the pop-up, the trial-ending email and the usage line can never disagree with what the server enforces.
 * A plain module (no "use client"), used by server and browser code.
 */

const free = PLANS.free;
const trial = PLANS.trial;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** What is different once the trial is over and nobody has subscribed. */
export function whatChangesOnFree(): string[] {
  return [
    `${free.documentsPerMonth} new documents a month (the trial has no monthly cap)`,
    `${free.aiDraftsPerMonth} AI drafts a month (${trial.aiDraftsPerMonth} on the trial)`,
    `${free.recurringSchedules} repeating ${plural(free.recurringSchedules, "invoice", "invoices")} at a time (up to ${trial.recurringSchedules} on the trial)`,
  ];
}

/** What never goes away, trial or not. Every line here is true today: none of it is limited by the plan. */
export const WHAT_STAYS_YOURS: string[] = [
  "Your account, your sign-in and every document you have made",
  "Opening and editing what you already have, and downloading its PDF",
  "Share links and client portals you have already sent",
  "You can download all your data from Settings, any time",
];

export type UsageLevel = "ok" | "near" | "reached";

/** "near" from 80% of the limit, "reached" at the limit. */
export function usageLevel(used: number, limit: number): UsageLevel {
  if (limit <= 0 || used >= limit) return "reached";
  return used / limit >= 0.8 ? "near" : "ok";
}

export interface FreeUsage {
  docsUsed: number;
  docsLimit: number;
  aiUsed: number;
  aiLimit: number;
}

/** The numbers and the worst state of the two monthly limits that people actually run into. */
export function freeUsageSummary(u: FreeUsage): { docs: string; ai: string; level: UsageLevel; message: string } {
  const docsLevel = usageLevel(u.docsUsed, u.docsLimit);
  const aiLevel = usageLevel(u.aiUsed, u.aiLimit);
  const rank: Record<UsageLevel, number> = { ok: 0, near: 1, reached: 2 };
  const level = rank[docsLevel] >= rank[aiLevel] ? docsLevel : aiLevel;
  const docs = `${Math.min(u.docsUsed, u.docsLimit)} of ${u.docsLimit} new documents`;
  const ai = `${Math.min(u.aiUsed, u.aiLimit)} of ${u.aiLimit} AI drafts`;
  let message = "";
  if (docsLevel === "reached") message = "You have used this month's new documents. You can make more from the 1st, or on Pro.";
  else if (aiLevel === "reached") message = "You have used this month's AI drafts. They come back on the 1st, or on Pro.";
  else if (level === "near") message = "You are close to this month's limit.";
  return { docs, ai, level, message };
}
