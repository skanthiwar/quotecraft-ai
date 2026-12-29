import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { resolveGatewayPayment } from "@/lib/payments/gateway";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();

/** The owner marks a flagged online payment as dealt with. It never records money: that is done in Payments, by hand, if it really arrived. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string; paymentId: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const params = await ctx.params;
  const invoiceId = idSchema.safeParse(params.id);
  const paymentId = idSchema.safeParse(params.paymentId);
  if (!invoiceId.success || !paymentId.success) return Response.json({ error: "Online payment not found" }, { status: 404 });
  const r = await resolveGatewayPayment(getDb(), session.workspaceId, invoiceId.data, paymentId.data);
  if (r === "not_found") return Response.json({ error: "Online payment not found" }, { status: 404 });
  if (r === "not_flagged") return Response.json({ error: "That one has already been dealt with." }, { status: 409 });
  await audit(session, "gateway.payment_resolved", "Marked a flagged online payment as dealt with", invoiceId.data);
  return Response.json({ ok: true });
}
