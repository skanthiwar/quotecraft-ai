import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { clientIp, recordAudit } from "@/lib/audit";
import { getSessionFromRequest } from "@/lib/auth/session";
import { todayIst, formatIsoDate } from "@/lib/dates";
import { paidNoticeEmailMessage } from "@/lib/email/paid-notice-email";
import { emailConfigured, sendDocumentMail } from "@/lib/email/send-document";
import { readJson } from "@/lib/http";
import { logEvent } from "@/lib/log";
import { formatMoney, MoneyError, parseMoney } from "@/lib/money";
import { submitPaymentClaim, type ClaimFailure } from "@/lib/payments/claims";
import { consume } from "@/lib/rate-limit";

// Control characters never belong in a typed name or reference.
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();

const bodySchema = z.object({
  name: z.string().transform(clean).pipe(z.string().min(2, "Please type your full name.").max(120, "That name is too long.")),
  amount: z.string().trim().min(1, "Please enter the amount you paid.").max(20, "That amount is too long."),
  paidOn: z.string().trim().min(1, "Please choose the date you paid."),
  reference: z.string().default("").transform(clean).pipe(z.string().max(60, "The reference is too long. Please keep it under 60 characters.")),
  // A deliberate act: the client confirms the statement is true.
  confirm: z.literal(true, { error: "Please tick the box to confirm." }),
});

const FAILURES: Record<ClaimFailure, { status: number; message: string }> = {
  not_found: { status: 404, message: "This link is no longer available." },
  not_invoice: { status: 422, message: "A payment notice can only be sent for an invoice." },
  owner: { status: 403, message: "You are signed in as the owner of this invoice. Open the link in a private window to try it as a client would." },
  not_open: { status: 409, message: "This invoice is not open for payment notices. Please contact the sender." },
  paid: { status: 409, message: "Nothing is owed on this invoice any more. Thank you." },
  bad_amount: { status: 422, message: "Please enter an amount above zero." },
  too_much: { status: 422, message: "That is more than the balance due." },
  bad_date: { status: 422, message: "Please choose the day you paid. It cannot be in the future." },
  too_many: { status: 429, message: "A few notices are already waiting for the sender to check. Please wait for them to reply." },
};

/**
 * A client tells the owner they have paid, from the invoice's private link. No sign-in: the link is the key. It is only a CLAIM: nothing is
 * marked paid, the owner checks their account and confirms. Limited per link and per address, requires a typed name, an amount that is
 * above zero and not more than the balance, a real past date and a ticked box. The owner is told by email when it is set up.
 */
export async function POST(request: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const db = getDb();
  const ip = clientIp(request.headers);

  const perLink = await consume(db, `paid:${token.slice(0, 16)}`, { limit: 10, windowSec: 3600 });
  const perIp = await consume(db, `paid-ip:${ip ?? "unknown"}`, { limit: 20, windowSec: 3600 });
  if (!perLink.allowed || !perIp.allowed) {
    return Response.json({ error: "Too many attempts. Please wait a while and try again." }, { status: 429, headers: { "Retry-After": String(Math.max(perLink.retryAfterSec, perIp.retryAfterSec)) } });
  }

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that. Please try again." }, { status: 400 });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) return Response.json({ error: body.error.issues[0]?.message ?? "Please check what you entered." }, { status: 422 });

  // The amount is typed as rupees (or the invoice's currency); it is turned into minor units here with the money engine's own parser.
  const [link] = await db
    .select({ currency: schema.documents.currency })
    .from(schema.shareLinks)
    .innerJoin(schema.documents, eq(schema.documents.id, schema.shareLinks.documentId))
    .where(eq(schema.shareLinks.token, token))
    .limit(1);
  let amountMinor: bigint;
  try {
    amountMinor = parseMoney(body.data.amount.replace(/,/g, ""), link?.currency ?? "INR");
  } catch (e) {
    return Response.json({ error: e instanceof MoneyError ? "Please enter the amount as a number, like 23600 or 23600.50." : "Please enter a valid amount." }, { status: 422 });
  }

  const session = await getSessionFromRequest(request).catch(() => null);
  const result = await submitPaymentClaim(db, token, { name: body.data.name, amountMinor, paidOn: body.data.paidOn, reference: body.data.reference }, session?.workspaceId ?? null);
  if (!result.ok) {
    const f = FAILURES[result.reason];
    return Response.json({ error: result.reason === "too_much" && result.balance ? `That is more than the balance due (${result.balance}).` : f.message, reason: result.reason }, { status: f.status });
  }

  // From here the notice is saved. Telling the owner is best effort: a failure must never undo or hide it.
  const inv = result.invoice;
  try {
    await recordAudit(db, { workspaceId: inv.workspaceId, userId: null, action: "payment.claim_received", targetId: inv.id, summary: `A client says they paid ${inv.number ?? "an invoice"}`, ip });
    if (emailConfigured()) {
      const [owner] = await db
        .select({ email: schema.user.email })
        .from(schema.workspaces)
        .innerJoin(schema.user, eq(schema.user.id, schema.workspaces.ownerUserId))
        .where(eq(schema.workspaces.id, inv.workspaceId))
        .limit(1);
      if (owner) {
        const mail = paidNoticeEmailMessage({
          payerName: body.data.name,
          clientName: inv.clientName,
          number: inv.number,
          amount: formatMoney(amountMinor, inv.currency),
          paidOn: formatIsoDate(body.data.paidOn),
          reference: body.data.reference,
          url: `${new URL(request.url).origin}/invoices/${inv.id}`,
        });
        const sent = await sendDocumentMail({ to: owner.email, replyTo: owner.email, fromName: "QuoteCraft", subject: mail.subject, text: mail.text, html: mail.html });
        if (!sent.ok) logEvent("warn", "paid_notice.notify_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
      }
    }
  } catch (e) {
    logEvent("warn", "paid_notice.after_save_failed", { message: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
  }
  return Response.json({ ok: true, today: todayIst() });
}
