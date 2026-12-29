import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { deletePayment } from "@/lib/payments/repo";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();

/** Removes a payment that was entered by mistake. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string; paymentId: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "delete");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const { id, paymentId } = await ctx.params;
  const a = idSchema.safeParse(id);
  const b = idSchema.safeParse(paymentId);
  if (!a.success || !b.success) return Response.json({ error: "Payment not found" }, { status: 404 });
  const done = await deletePayment(getDb(), session.workspaceId, a.data, b.data);
  if (!done) return Response.json({ error: "Payment not found" }, { status: 404 });
  await audit(session, "payment.delete", "Deleted a payment from an invoice", a.data);
  return Response.json({ ok: true });
}
