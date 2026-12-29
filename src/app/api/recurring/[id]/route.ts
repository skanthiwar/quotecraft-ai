import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";
import { deleteSchedule, setScheduleActive } from "@/lib/recurring/repo";
import { scheduleActiveSchema } from "@/lib/recurring/schemas";

const idSchema = z.uuid();
const notFound = () => Response.json({ error: "Schedule not found" }, { status: 404 });

/** Pause or resume a schedule. */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "automation");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  const body = scheduleActiveSchema.safeParse(await readJson(request).catch(() => null));
  if (!body.success) return Response.json({ error: "Invalid request" }, { status: 422 });
  if (!(await setScheduleActive(getDb(), session.workspaceId, id.data, body.data.active))) return notFound();
  await audit(session, "recurring.update", body.data.active ? "Resumed a repeating invoice" : "Paused a repeating invoice", id.data);
  return Response.json({ ok: true });
}

/** Stops repeating. Drafts already made stay. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "automation");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  if (!(await deleteSchedule(getDb(), session.workspaceId, id.data))) return notFound();
  await audit(session, "recurring.delete", "Stopped a repeating invoice", id.data);
  return Response.json({ ok: true });
}
