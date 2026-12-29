import { getDb } from "@/db";
import { clientIp } from "@/lib/audit";
import { consume } from "@/lib/rate-limit";
import { applyRazorpayState, claimEvent, releaseEvent } from "@/lib/billing/repo";
import { billingConfig, verifyWebhookSignature, type RzpSubscription } from "@/lib/billing/razorpay";
import { logEvent } from "@/lib/log";

/**
 * Razorpay tells us about payments here. Nothing is believed unless the signature over the EXACT raw body
 * matches our webhook secret. Each event id is handled once (retries are safe). The workspace is found by
 * Razorpay's subscription id that WE stored when the checkout began, never from the message's own contents.
 */
export async function POST(request: Request) {
  const cfg = billingConfig();
  if (!cfg) return Response.json({ error: "Not configured" }, { status: 503 });

  const within = await consume(getDb(), `billing-hook-ip:${clientIp(request.headers) ?? "unknown"}`, { limit: 600, windowSec: 60 }).then((r) => r.allowed, () => true);
  if (!within) return Response.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  const raw = await request.text();
  if (raw.length > 100_000) return Response.json({ error: "Too large" }, { status: 413 });
  if (!verifyWebhookSignature(raw, request.headers.get("x-razorpay-signature"), cfg.webhookSecret)) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }
  const eventId = request.headers.get("x-razorpay-event-id");
  let body: { event?: string; created_at?: number; payload?: { subscription?: { entity?: RzpSubscription } } };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const type = body.event ?? "";
  const entity = body.payload?.subscription?.entity;
  // Only subscription events matter. Anything else is acknowledged so Razorpay stops retrying it.
  if (!type.startsWith("subscription.") || !entity?.id || typeof entity.status !== "string" || !eventId) {
    return Response.json({ ok: true, ignored: true });
  }

  const db = getDb();
  if (!(await claimEvent(db, eventId, type))) return Response.json({ ok: true, duplicate: true });
  try {
    const eventAt = typeof body.created_at === "number" ? new Date(body.created_at * 1000) : null;
    const known = await applyRazorpayState(db, entity, eventAt);
    logEvent("info", "billing.webhook", { type, known });
    return Response.json({ ok: true });
  } catch (e) {
    await releaseEvent(db, eventId).catch(() => undefined);
    logEvent("error", "billing.webhook_failed", { type, message: e instanceof Error ? e.message : String(e) });
    return Response.json({ error: "Could not process" }, { status: 500 });
  }
}
