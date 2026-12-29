import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { isValidIsoDate } from "@/lib/dates";
import { cancelScheduledSend, scheduleInvoiceSend } from "@/lib/email/scheduled-send";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const bodySchema = z.object({
  sendDate: z.string().refine(isValidIsoDate, "Choose a valid date."),
  to: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  replyTo: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  message: z.string().max(600).default(""),
});

const STATUS: Record<string, number> = { not_found: 404, not_configured: 503, bad_date: 422, not_open: 422, no_total: 422 };

/** Schedules ONE send of an invoice on a future date. Nothing is sent now. */
export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "automation");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Invoice not found" }, { status: 404 });

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) {
    const fields = body.error.issues.map((i) => i.path[0]);
    const error = fields.includes("sendDate") ? "Choose a valid date." : fields.includes("to") ? "Enter a valid email address for your client." : fields.includes("replyTo") ? "Enter a valid email address for replies." : "Your message is too long. Keep it under 600 characters.";
    return Response.json({ error }, { status: 422 });
  }

  const result = await scheduleInvoiceSend(getDb(), session.workspaceId, id.data, { ...body.data, baseUrl: new URL(request.url).origin });
  if (!result.ok) return Response.json({ error: result.message, reason: result.reason }, { status: STATUS[result.reason] ?? 422 });
  await audit(session, "invoice.send_scheduled", `Scheduled an invoice to be emailed on ${result.sendDate}`, id.data);
  return Response.json({ ok: true, sendDate: result.sendDate });
}

/** Cancels a waiting scheduled send. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "automation");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Invoice not found" }, { status: 404 });
  if (!(await cancelScheduledSend(getDb(), session.workspaceId, id.data))) return Response.json({ error: "There is no scheduled send waiting for this invoice." }, { status: 404 });
  await audit(session, "invoice.send_cancelled", "Cancelled a scheduled invoice send", id.data);
  return Response.json({ ok: true });
}
