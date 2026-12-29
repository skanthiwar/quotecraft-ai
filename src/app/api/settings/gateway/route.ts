import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { readJson } from "@/lib/http";
import { connectGateway, disconnectGateway, setGatewayAutoReceipt, setGatewayEnabled } from "@/lib/payments/gateway";
import { consume, rateLimited } from "@/lib/rate-limit";

const connectSchema = z.object({ keyId: z.string().max(60), keySecret: z.string().max(100) });
const enableSchema = z.union([z.object({ enabled: z.boolean() }), z.object({ autoReceipt: z.boolean() })]);

const unreadable = () => Response.json({ error: "We could not read that request. Please try again." }, { status: 422 });

/** Save the owner's own Razorpay keys. They are tested against Razorpay first, stored encrypted and never shown again. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "gateway");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  // Guessing keys is the only abuse here: allow only a few tries an hour per account.
  const tries = await consume(getDb(), `gateway-connect:${session.user.id}`, { limit: 8, windowSec: 3600 });
  if (!tries.allowed) return Response.json({ error: "Too many tries. Please wait a while and try again." }, { status: 429, headers: { "Retry-After": String(tries.retryAfterSec) } });
  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const body = connectSchema.safeParse(json);
  if (!body.success) return unreadable();
  const r = await connectGateway(getDb(), session.workspaceId, session.user.id, body.data);
  if (!r.ok) return Response.json({ error: r.message, reason: r.reason }, { status: r.reason === "unavailable" ? 503 : r.reason === "razorpay" ? 502 : 422 });
  await audit(session, "gateway.connect", `Connected Razorpay (${r.mode} keys)`);
  return Response.json({ ok: true, mode: r.mode, hookToken: r.hookToken, webhookSecret: r.webhookSecret }, { headers: { "Cache-Control": "no-store" } });
}

/** Switch the Pay now button on or off. */
export async function PUT(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "gateway");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const body = enableSchema.safeParse(json);
  if (!body.success) return unreadable();
  if ("autoReceipt" in body.data) {
    if (!(await setGatewayAutoReceipt(getDb(), session.workspaceId, body.data.autoReceipt))) return Response.json({ error: "Connect Razorpay first." }, { status: 404 });
    await audit(session, body.data.autoReceipt ? "gateway.receipt_on" : "gateway.receipt_off", body.data.autoReceipt ? "Switched on automatic receipts for online payments" : "Switched off automatic receipts for online payments");
    return Response.json({ ok: true, autoReceipt: body.data.autoReceipt });
  }
  if (!(await setGatewayEnabled(getDb(), session.workspaceId, body.data.enabled))) return Response.json({ error: "Connect Razorpay first." }, { status: 404 });
  await audit(session, body.data.enabled ? "gateway.enable" : "gateway.disable", body.data.enabled ? "Switched on Pay now" : "Switched off Pay now");
  return Response.json({ ok: true, enabled: body.data.enabled });
}

/** Forget the keys. */
export async function DELETE(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "gateway");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  await disconnectGateway(getDb(), session.workspaceId);
  await audit(session, "gateway.disconnect", "Disconnected Razorpay");
  return Response.json({ ok: true });
}
