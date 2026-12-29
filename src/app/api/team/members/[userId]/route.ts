import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";
import { changeRole, removeMember } from "@/lib/team/repo";

const notFound = () => Response.json({ error: "Member not found" }, { status: 404 });
const forbidden = () => Response.json({ error: "You cannot change that person." }, { status: 403 });

/** Changes someone's role. */
export async function PUT(request: Request, ctx: { params: Promise<{ userId: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "team");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const { userId } = await ctx.params;
  const body = (await readJson(request).catch(() => null)) as { role?: unknown } | null;
  const role = typeof body?.role === "string" ? body.role : "";
  const r = await changeRole(getDb(), session.workspaceId, { userId: session.user.id, role: session.role }, userId, role);
  if (r === "not_found") return notFound();
  if (r === "forbidden") return forbidden();
  if (r === "role") return Response.json({ error: "You cannot give someone that role." }, { status: 422 });
  await audit(session, "team.role", `Changed a team member's role to ${role}`, userId);
  return Response.json({ ok: true });
}

/** Removes someone. They lose access on their next request. */
export async function DELETE(request: Request, ctx: { params: Promise<{ userId: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "team");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const { userId } = await ctx.params;
  const r = await removeMember(getDb(), session.workspaceId, { userId: session.user.id, role: session.role }, userId);
  if (r === "not_found") return notFound();
  if (r === "forbidden") return forbidden();
  await audit(session, "team.remove", "Removed a team member", userId);
  return Response.json({ ok: true });
}
