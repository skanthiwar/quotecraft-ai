import { getDb } from "@/db";
import { clientIp } from "@/lib/audit";
import { handleGatewayWebhook } from "@/lib/payments/gateway";
import { consume } from "@/lib/rate-limit";

/**
 * Razorpay tells us here that a client paid an invoice, one address per owner. Nothing is believed unless the signature over the exact
 * raw body matches that owner's own secret. Always answers quickly; unknown or unsigned messages never say why they failed.
 */
export async function POST(request: Request, ctx: { params: Promise<{ hook: string }> }) {
  const { hook } = await ctx.params;
  // Generous (Razorpay retries and sends bursts) but finite: stops a script guessing addresses or flooding the signature check.
  const ok = await consume(getDb(), `hook-ip:${clientIp(request.headers) ?? "unknown"}`, { limit: 600, windowSec: 60 }).then((r) => r.allowed, () => true);
  if (!ok) return Response.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  const raw = await request.text();
  if (raw.length > 100_000) return Response.json({ error: "Too large" }, { status: 413 });
  const r = await handleGatewayWebhook(getDb(), hook, raw, request.headers.get("x-razorpay-signature"));
  if (!r.ok) return Response.json({ error: r.status === 404 ? "Not found" : r.status === 401 ? "Invalid signature" : "Could not process" }, { status: r.status });
  return Response.json({ ok: true, outcome: r.outcome });
}
