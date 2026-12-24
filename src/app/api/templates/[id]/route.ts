import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { deleteTemplate } from "@/lib/templates/repo";
import { rateLimited } from "@/lib/rate-limit";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = z.uuid().safeParse((await ctx.params).id);
  const deleted = id.success && (await deleteTemplate(getDb(), session.workspaceId, id.data));
  return deleted ? Response.json({ ok: true }) : Response.json({ error: "Template not found" }, { status: 404 });
}
