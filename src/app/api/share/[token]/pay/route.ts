import { getDb } from "@/db";
import { clientIp } from "@/lib/audit";
import { payNowText, startPayNow, type PayNowFailure } from "@/lib/payments/gateway";
import { consume } from "@/lib/rate-limit";

const STATUS: Record<PayNowFailure, number> = { not_found: 404, not_invoice: 422, not_open: 409, paid: 409, unavailable: 409, currency: 422, failed: 502 };

/**
 * "Pay now" on an invoice's private link. No sign-in: the link is the key. The amount is the invoice's saved balance, never anything
 * from the browser. Returns the address of the owner's Razorpay payment page. Limited per link and per address.
 */
export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const db = getDb();
  const ip = clientIp(request.headers);
  const perLink = await consume(db, `pay:${token.slice(0, 16)}`, { limit: 10, windowSec: 3600 });
  const perIp = await consume(db, `pay-ip:${ip ?? "unknown"}`, { limit: 20, windowSec: 3600 });
  if (!perLink.allowed || !perIp.allowed) {
    return Response.json({ error: "Too many attempts. Please wait a while and try again." }, { status: 429, headers: { "Retry-After": String(Math.max(perLink.retryAfterSec, perIp.retryAfterSec)) } });
  }
  const r = await startPayNow(db, token, new URL(request.url).origin);
  if (!r.ok) return Response.json({ error: r.message ?? payNowText(r.reason), reason: r.reason }, { status: STATUS[r.reason] });
  return Response.json({ ok: true, url: r.url }, { headers: { "Cache-Control": "no-store" } });
}
