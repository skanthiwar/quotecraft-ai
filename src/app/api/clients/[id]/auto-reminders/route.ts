import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { disableClientRule, enableClientRule } from "@/lib/email/client-reminder-rules";
import { DEFAULT_PLAN, planSchema } from "@/lib/email/reminder-plan";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const bodySchema = z.object({
  to: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  replyTo: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  firstAfterDays: planSchema.shape.firstAfterDays.default(DEFAULT_PLAN.firstAfterDays),
  everyDays: planSchema.shape.everyDays.default(DEFAULT_PLAN.everyDays),
  max: planSchema.shape.max.default(DEFAULT_PLAN.max),
});
const STATUS: Record<string, number> = { not_found: 404, not_configured: 503 };

/** Switches automatic reminders ON for all of one client's unpaid invoices. Nothing is sent now. */
export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "automation");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Client not found" }, { status: 404 });

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) {
    const planIssue = body.error.issues.find((i) => ["firstAfterDays", "everyDays", "max"].includes(String(i.path[0])));
    if (planIssue) return Response.json({ error: planIssue.message }, { status: 422 });
    const fields = body.error.issues.map((i) => i.path[0]);
    return Response.json({ error: fields.includes("to") ? "Enter a valid email address for your client." : "Enter a valid email address for replies." }, { status: 422 });
  }

  const result = await enableClientRule(getDb(), session.workspaceId, id.data, { to: body.data.to, replyTo: body.data.replyTo, plan: { firstAfterDays: body.data.firstAfterDays, everyDays: body.data.everyDays, max: body.data.max }, baseUrl: new URL(request.url).origin });
  if (!result.ok) return Response.json({ error: result.message, reason: result.reason }, { status: STATUS[result.reason] ?? 422 });
  await audit(session, "reminder.client_on", `Turned on automatic payment reminders for a client (${result.created} invoice${result.created === 1 ? "" : "s"} covered now)`, id.data);
  return Response.json({ ok: true, created: result.created });
}

/** Switches it OFF, and stops the reminders that rule created. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "automation");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Client not found" }, { status: 404 });
  if (!(await disableClientRule(getDb(), session.workspaceId, id.data))) return Response.json({ error: "Automatic reminders are not on for this client." }, { status: 404 });
  await audit(session, "reminder.client_off", "Turned off automatic payment reminders for a client", id.data);
  return Response.json({ ok: true });
}
