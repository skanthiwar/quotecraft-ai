import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { rateLimited } from "@/lib/rate-limit";
import { cancelInvite } from "@/lib/team/repo";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "team");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = z.uuid().safeParse((await ctx.params).id);
  if (!id.success || !(await cancelInvite(getDb(), session.workspaceId, id.data))) return Response.json({ error: "Invitation not found" }, { status: 404 });
  await audit(session, "team.invite_cancel", "Cancelled an invitation", id.data);
  return Response.json({ ok: true });
}
