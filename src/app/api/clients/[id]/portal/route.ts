import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { createOrRotatePortal, revokePortal } from "@/lib/portal/repo";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();

/** Makes the client's portal link (or replaces it with a fresh one: the old address stops working at once). */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Client not found" }, { status: 404 });
  const result = await createOrRotatePortal(getDb(), session.workspaceId, id.data);
  if (!result.ok) return result.reason === "limit" ? Response.json({ error: "You have reached the limit of 100 client portals." }, { status: 429 }) : Response.json({ error: "Client not found" }, { status: 404 });
  await audit(session, "portal.create", "Made a client portal link", id.data);
  const { token, active, viewCount, firstViewedAt, lastViewedAt } = result.portal;
  return Response.json({ ok: true, portal: { token, active, viewCount, firstViewedAt, lastViewedAt } });
}

/** Turns the portal link off. The address stops working at once. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Client not found" }, { status: 404 });
  if (!(await revokePortal(getDb(), session.workspaceId, id.data))) return Response.json({ error: "There is no link to turn off." }, { status: 404 });
  await audit(session, "portal.revoke", "Turned off a client portal link", id.data);
  return Response.json({ ok: true });
}
