import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { sendInvoiceReminder } from "@/lib/email/reminder-service";
import { emailConfigured, FAILURE_MESSAGES } from "@/lib/email/send-document";
import { readJson } from "@/lib/http";
import { consume, rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const bodySchema = z.object({
  to: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  replyTo: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  message: z.string().max(600).default(""),
});

const STATUS: Record<string, number> = { not_found: 404, not_configured: 503, daily_limit: 429, too_soon: 429, rate_limited: 503, unavailable: 422 };

/**
 * Emails a payment reminder for one unpaid invoice (the private link, no attachment).
 * Needs a signed-in owner; only their own invoices; shares the hourly email limit with document emails, the daily cap
 * per workspace, and allows one reminder per invoice every few days.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Invoice not found" }, { status: 404 });

  if (!emailConfigured()) return Response.json({ error: FAILURE_MESSAGES.not_configured }, { status: 503 });

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) {
    const fields = body.error.issues.map((i) => i.path[0]);
    const error = fields.includes("to") ? "Enter a valid email address for your client." : fields.includes("replyTo") ? "Enter a valid email address for replies." : "Your message is too long. Keep it under 600 characters.";
    return Response.json({ error }, { status: 422 });
  }

  const hourly = await consume(getDb(), `email:${session.user.id}`, { limit: 10, windowSec: 3600 });
  if (!hourly.allowed) {
    return Response.json({ error: `You have sent a lot of emails in the last hour. Please wait ${Math.ceil(hourly.retryAfterSec / 60)} minutes.` }, { status: 429, headers: { "Retry-After": String(hourly.retryAfterSec) } });
  }

  const result = await sendInvoiceReminder(getDb(), session.workspaceId, id.data, { ...body.data, baseUrl: new URL(request.url).origin });
  if (!result.ok) return Response.json({ error: result.message, reason: result.reason }, { status: STATUS[result.reason] ?? 422 });
  await audit(session, "email.reminder", "Sent a payment reminder to a client", id.data);
  return Response.json({ ok: true });
}
