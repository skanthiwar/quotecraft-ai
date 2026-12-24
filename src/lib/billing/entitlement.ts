import type { PlanId } from "./plans";

export interface SubscriptionState {
  status: string;
  currentPeriodEnd: Date | null;
}

/**
 * Which plan a subscription earns RIGHT NOW. Pro while Razorpay says it is active, or in a failed-payment
 * retry ("pending"), or paused/cancelled but already paid up to a date that has not passed. Everything else
 * (never paid, halted after failed retries, expired, completed) is Free.
 * `billingOn` false means no Razorpay keys: everyone is on the generous "beta" plan.
 */
export function planFor(sub: SubscriptionState | null, billingOn: boolean, now: Date = new Date()): PlanId {
  if (!billingOn) return "beta";
  if (!sub) return "free";
  if (sub.status === "active" || sub.status === "pending") return "pro";
  const paidUp = sub.currentPeriodEnd !== null && sub.currentPeriodEnd.getTime() > now.getTime();
  if ((sub.status === "cancelled" || sub.status === "paused") && paidUp) return "pro";
  return "free";
}
