import { z } from "zod";
import { getDb } from "@/db";
import { paymentMethods } from "@/db/schema/payments";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { readJson } from "@/lib/http";
import { dismissClaim, recordClaim } from "@/lib/payments/claims";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("record"), method: z.enum(paymentMethods).default("upi"), amount: z.string().max(20).optional() }),
  z.object({ action: z.literal("dismiss") }),
]);

/** The owner deals with a client's "I have paid" notice: record it as a real payment (after checking their account), or dismiss it. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string; claimId: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const params = await ctx.params;
  const invoiceId = idSchema.safeParse(params.id);
  const claimId = idSchema.safeParse(params.claimId);
  if (!invoiceId.success || !claimId.success) return Response.json({ error: "Payment notice not found" }, { status: 404 });

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) return Response.json({ error: "Choose to record the payment or dismiss the notice." }, { status: 422 });

  const db = getDb();
  if (body.data.action === "record") {
    const res = await recordClaim(db, session.workspaceId, session.user.id, invoiceId.data, claimId.data, body.data.method, body.data.amount);
    if (!res.ok) return Response.json({ error: res.message, reason: res.reason }, { status: res.reason === "not_found" ? 404 : 409 });
    await audit(session, "payment.claim_recorded", "Recorded a payment from a client's notice", invoiceId.data);
    return Response.json({ ok: true });
  }
  const res = await dismissClaim(db, session.workspaceId, invoiceId.data, claimId.data);
  if (!res.ok) return Response.json({ error: res.message, reason: res.reason }, { status: res.reason === "not_found" ? 404 : 409 });
  await audit(session, "payment.claim_dismissed", "Dismissed a client's payment notice", invoiceId.data);
  return Response.json({ ok: true });
}
