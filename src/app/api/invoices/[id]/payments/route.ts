import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { getDocument } from "@/lib/documents/repo";
import { readJson } from "@/lib/http";
import { formatMoney } from "@/lib/money";
import { recordPayment } from "@/lib/payments/repo";
import { isFuture, paymentBodySchema, parsePaymentAmount } from "@/lib/payments/schemas";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();

/** Records money received against one of the signed-in user's invoices. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Invoice not found" }, { status: 404 });

  const body = paymentBodySchema.safeParse(await readJson(request).catch(() => null));
  if (!body.success) return Response.json({ error: "Please check the amount, date and method." }, { status: 422 });
  if (isFuture(body.data.paidOn)) return Response.json({ error: "A payment cannot be dated in the future. Record it when the money arrives." }, { status: 422 });

  const db = getDb();
  const doc = await getDocument(db, session.workspaceId, id.data, "invoice");
  if (!doc || !doc.currency) return Response.json({ error: "Invoice not found" }, { status: 404 });
  const amount = parsePaymentAmount(body.data.amount, doc.currency);
  if (!amount.ok) return Response.json({ error: amount.error }, { status: 422 });

  const r = await recordPayment(db, session.workspaceId, session.user.id, {
    documentId: id.data,
    amountMinor: amount.minor,
    paidOn: body.data.paidOn,
    method: body.data.method,
    note: body.data.note.trim(),
  });
  if (!r.ok) {
    if (r.reason === "too_much") {
      return Response.json({ error: `That is more than the balance. The invoice has ${formatMoney(r.balanceMinor ?? 0n, doc.currency)} left to pay.` }, { status: 422 });
    }
    if (r.reason === "draft") return Response.json({ error: "Mark the invoice as Sent first. A payment can only be recorded on an issued invoice." }, { status: 409 });
    if (r.reason === "void") return Response.json({ error: "This invoice is cancelled, so it cannot take payments." }, { status: 409 });
    return Response.json({ error: "Invoice not found" }, { status: 404 });
  }
  await audit(session, "payment.record", `Recorded a payment of ${formatMoney(amount.minor, doc.currency)} on ${doc.number ?? "an invoice"}`, id.data);
  return Response.json({ id: r.id, receiptNumber: r.receiptNumber, status: r.status }, { status: 201 });
}
