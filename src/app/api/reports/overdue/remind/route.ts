import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { BULK_MAX, sendBulkReminders } from "@/lib/email/bulk-reminders";
import { emailConfigured, FAILURE_MESSAGES } from "@/lib/email/send-document";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

const bodySchema = z.object({
  invoiceIds: z.array(z.uuid()).min(1, "Choose at least one invoice.").max(BULK_MAX, `You can remind up to ${BULK_MAX} invoices at a time.`),
  replyTo: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address for replies.")),
  // A deliberate act: the screen shows who will be emailed first, and this must be true.
  confirm: z.literal(true, { error: "Please confirm before sending." }),
  // true: one email per client listing all their chosen invoices. false (default): one email per invoice.
  combine: z.boolean().default(false),
});

/**
 * Sends a payment reminder for several unpaid invoices at once, each to its own client's SAVED email. The browser sends
 * only invoice ids: it can never choose an address. Needs a signed-in owner and is limited like every other write.
 * See `sendBulkReminders` for the per-invoice rules and the limits that stop a batch early.
 */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  if (!emailConfigured()) return Response.json({ error: FAILURE_MESSAGES.not_configured }, { status: 503 });

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) return Response.json({ error: body.error.issues[0]?.message ?? "Please check what you entered." }, { status: 422 });

  const result = await sendBulkReminders(getDb(), session.workspaceId, session.user.id, body.data.invoiceIds, { replyTo: body.data.replyTo, baseUrl: new URL(request.url).origin, combine: body.data.combine });
  if (result.sent > 0) await audit(session, "email.reminder", `Sent payment reminders for ${result.sent} invoice${result.sent === 1 ? "" : "s"} at once (${result.emails} email${result.emails === 1 ? "" : "s"})`);
  return Response.json({ ok: true, sent: result.sent, emails: result.emails, stoppedBecause: result.stoppedBecause, outcomes: result.outcomes });
}
