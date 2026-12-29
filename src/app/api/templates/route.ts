import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { createTemplateFromDocument } from "@/lib/templates/repo";
import { createTemplateSchema } from "@/lib/templates/schemas";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";
import { audit } from "@/lib/audit";

/** Creates a template from one of the caller's saved documents. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const body = createTemplateSchema.safeParse(await readJson(request).catch(() => null));
  if (!body.success) {
    return Response.json({ error: body.error.issues[0]?.message ?? "Something in the form is not valid. Please check your entries and try again." }, { status: 422 });
  }
  const result = await createTemplateFromDocument(getDb(), session.workspaceId, session.user.id, {
    documentId: body.data.fromDocumentId,
    name: body.data.name,
    description: body.data.description,
  });
  if (result.ok) {
    await audit(session, "template.create", `Saved template ${body.data.name}`, result.id);
    return Response.json({ id: result.id }, { status: 201 });
  }
  if (result.reason === "limit") return Response.json({ error: "You have reached the template limit. Delete one first." }, { status: 403 });
  if (result.reason === "invalid") return Response.json({ error: "This document cannot be used as a template." }, { status: 422 });
  return Response.json({ error: "Document not found" }, { status: 404 });
}
