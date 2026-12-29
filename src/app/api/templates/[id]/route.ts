import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { deleteTemplate } from "@/lib/templates/repo";
import { rateLimited } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "delete");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = z.uuid().safeParse((await ctx.params).id);
  const deleted = id.success && (await deleteTemplate(getDb(), session.workspaceId, id.data));
  if (!deleted) return Response.json({ error: "Template not found" }, { status: 404 });
  await audit(session, "template.delete", "Deleted a template", id.success ? id.data : null);
  return Response.json({ ok: true });
}
