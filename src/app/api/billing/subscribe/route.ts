import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { getSubscription, startSubscriptionRecord } from "@/lib/billing/repo";
import { planFor } from "@/lib/billing/entitlement";
import { billingEnabled, createSubscription } from "@/lib/billing/razorpay";
import { logEvent } from "@/lib/log";
import { rateLimited } from "@/lib/rate-limit";

/** Starts a Pro subscription and returns Razorpay's own payment page to send the customer to. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "billing");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  if (!billingEnabled()) return Response.json({ error: "Payments are not switched on yet." }, { status: 503 });

  const db = getDb();
  const existing = await getSubscription(db, session.workspaceId);
  if (existing && planFor(existing, true) === "pro" && !existing.cancelAtPeriodEnd) {
    return Response.json({ error: "You are already on Pro." }, { status: 409 });
  }
  try {
    const sub = await createSubscription(session.workspaceId);
    if (!sub.short_url?.startsWith("https://")) throw new Error("No payment page returned");
    await startSubscriptionRecord(db, session.workspaceId, sub.id);
    await audit(session, "billing.subscribe", "Started the Pro subscription checkout", null);
    return Response.json({ url: sub.short_url });
  } catch (e) {
    logEvent("error", "billing.subscribe_failed", { message: e instanceof Error ? e.message : String(e) });
    return Response.json({ error: "We could not start the payment page just now. Please try again in a moment." }, { status: 502 });
  }
}
