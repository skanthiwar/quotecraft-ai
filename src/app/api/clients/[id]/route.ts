import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { deleteClient, updateClient } from "@/lib/clients/repo";
import { clientSchema } from "@/lib/clients/validation";
import { fieldErrors } from "@/lib/validation/field-errors";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";
import { audit } from "@/lib/audit";

const idSchema = z.uuid();
const notFound = () => Response.json({ error: "Client not found" }, { status: 404 });

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const parsed = clientSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Please fix the highlighted fields", fields: fieldErrors(parsed.error) }, { status: 422 });
  }
  // Matches on id AND workspace, so another account's client is simply "not found".
  const updated = await updateClient(getDb(), session.workspaceId, id.data, parsed.data);
  if (!updated) return notFound();
  await audit(session, "client.update", `Edited client ${parsed.data.name}`, id.data);
  return Response.json({ ok: true });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "delete");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  const deleted = await deleteClient(getDb(), session.workspaceId, id.data);
  if (!deleted) return notFound();
  await audit(session, "client.delete", "Deleted a client", id.data);
  return Response.json({ ok: true });
}
