import { and, count, eq, gte } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { planFor } from "./entitlement";
import { PLANS, type PlanId, type PlanLimits } from "./plans";
import { billingEnabled, type RzpSubscription } from "./razorpay";
import { hasFullAccess, workspaceStartedAt, trialState } from "./trial";

const { subscriptions: s, billingEvents: ev, documents: d, recurringInvoices: ri } = schema;

export type SubscriptionRow = typeof s.$inferSelect;

export async function getSubscription(db: Pick<AppDb, "select">, workspaceId: string): Promise<SubscriptionRow | null> {
  const [row] = await db.select().from(s).where(eq(s.workspaceId, workspaceId)).limit(1);
  return row ?? null;
}

/** The plan this workspace has right now and what it allows. `billingOn` is injectable for tests. */
export async function planOf(db: Pick<AppDb, "select">, workspaceId: string, billingOn = billingEnabled(), now = new Date()): Promise<{ id: PlanId; limits: PlanLimits }> {
  if (!billingOn) return { id: "beta", limits: PLANS.beta };
  // The product owner's own workspace: the full allowance, no trial, no expiry.
  if (await hasFullAccess(db, workspaceId)) return { id: "beta", limits: PLANS.beta };
  let id = planFor(await getSubscription(db, workspaceId), true, now);
  if (id === "free") {
    // Never paid (or lapsed): the free introductory period counts for accounts that have not finished it.
    const at = await workspaceStartedAt(db, workspaceId);
    if (at && trialState({ signedUpAt: at, billingOn: true, subscribed: false, now }).phase === "trial") id = "trial";
  }
  return { id, limits: PLANS[id] };
}

/** Start of the calendar month (India time) containing `today` ("YYYY-MM-DD"), as a Date. */
export const monthStart = (today: string) => new Date(`${today.slice(0, 7)}-01T00:00:00+05:30`);

export async function documentsThisMonth(db: Pick<AppDb, "select">, workspaceId: string, today: string): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(d).where(and(eq(d.workspaceId, workspaceId), gte(d.createdAt, monthStart(today))));
  return n;
}

export async function schedulesRunning(db: Pick<AppDb, "select">, workspaceId: string): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(ri).where(eq(ri.workspaceId, workspaceId));
  return n;
}

const fromUnix = (v: number | null | undefined) => (typeof v === "number" && v > 0 ? new Date(v * 1000) : null);

/** Remembers a subscription we just created at Razorpay (status "created": not paid, so still Free). Replaces an older, ended one. */
export async function startSubscriptionRecord(db: AppDb, workspaceId: string, razorpaySubscriptionId: string): Promise<void> {
  await db
    .insert(s)
    .values({ workspaceId, razorpaySubscriptionId, status: "created" })
    .onConflictDoUpdate({
      target: s.workspaceId,
      set: { razorpaySubscriptionId, status: "created", currentPeriodEnd: null, cancelAtPeriodEnd: false, lastEventAt: null, updatedAt: new Date() },
    });
}

/**
 * Applies Razorpay's state of a subscription to the matching row. The row is found ONLY by Razorpay's
 * subscription id (written by us when we created it), never by anything in the message body, so a message
 * cannot attach itself to someone else's workspace. Returns false when we do not know that subscription.
 */
export async function applyRazorpayState(db: AppDb, sub: RzpSubscription, eventAt: Date | null = null): Promise<boolean> {
  const [row] = await db.select().from(s).where(eq(s.razorpaySubscriptionId, sub.id)).limit(1);
  if (!row) return false;
  if (eventAt && row.lastEventAt && eventAt < row.lastEventAt) return true; // an older message arriving late
  await db
    .update(s)
    .set({
      status: sub.status,
      currentPeriodEnd: fromUnix(sub.current_end) ?? row.currentPeriodEnd,
      cancelAtPeriodEnd: sub.status === "cancelled" ? true : row.cancelAtPeriodEnd,
      lastEventAt: eventAt ?? row.lastEventAt,
      updatedAt: new Date(),
    })
    .where(eq(s.workspaceId, row.workspaceId));
  return true;
}

export async function markCancelAtPeriodEnd(db: AppDb, workspaceId: string): Promise<void> {
  await db.update(s).set({ cancelAtPeriodEnd: true, updatedAt: new Date() }).where(eq(s.workspaceId, workspaceId));
}

/** True the first time an event id is seen, false for a repeat delivery. */
export async function claimEvent(db: AppDb, id: string, type: string): Promise<boolean> {
  const rows = await db.insert(ev).values({ id, type }).onConflictDoNothing().returning({ id: ev.id });
  return rows.length > 0;
}

/** Forget an event id (processing failed, so Razorpay's retry must be accepted again). */
export async function releaseEvent(db: AppDb, id: string): Promise<void> {
  await db.delete(ev).where(eq(ev.id, id));
}
