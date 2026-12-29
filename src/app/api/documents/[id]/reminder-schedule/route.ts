import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { disableAutoReminders, enableAutoReminders } from "@/lib/email/auto-reminders";
import { readJson } from "@/lib/http";
import { DEFAULT_PLAN, planSchema } from "@/lib/email/reminder-plan";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const bodySchema = z.object({
  to: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  replyTo: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  // The plan is optional: left out, the default (first the day after the due date, then weekly, 3 in all) is used.
  firstAfterDays: planSchema.shape.firstAfterDays.default(DEFAULT_PLAN.firstAfterDays),
  everyDays: planSchema.shape.everyDays.default(DEFAULT_PLAN.everyDays),
  max: planSchema.shape.max.default(DEFAULT_PLAN.max),
});

const STATUS: Record<string, number> = { not_found: 404, not_configured: 503 };

/** Switches automatic payment reminders ON for one invoice. Nothing is sent now: the first one goes the day after the due date. */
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
    const planIssue = body.error.issues.find((i) => ["firstAfterDays", "everyDays", "max"].includes(String(i.path[0])));
    if (planIssue) return Response.json({ error: planIssue.message }, { status: 422 });
    return Response.json({ error: fields.includes("to") ? "Enter a valid email address for your client." : "Enter a valid email address for replies." }, { status: 422 });
  }

  const result = await enableAutoReminders(getDb(), session.workspaceId, id.data, { to: body.data.to, replyTo: body.data.replyTo, plan: { firstAfterDays: body.data.firstAfterDays, everyDays: body.data.everyDays, max: body.data.max }, baseUrl: new URL(request.url).origin });
  if (!result.ok) return Response.json({ error: result.message, reason: result.reason }, { status: STATUS[result.reason] ?? 422 });
  await audit(session, "reminder.auto_on", "Turned on automatic payment reminders for an invoice", id.data);
  return Response.json({ ok: true, nextRunDate: result.nextRunDate });
}

/** Switches them OFF. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "automation");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Invoice not found" }, { status: 404 });
  if (!(await disableAutoReminders(getDb(), session.workspaceId, id.data))) return Response.json({ error: "Automatic reminders are not on for this invoice." }, { status: 404 });
  await audit(session, "reminder.auto_off", "Turned off automatic payment reminders for an invoice", id.data);
  return Response.json({ ok: true });
}
