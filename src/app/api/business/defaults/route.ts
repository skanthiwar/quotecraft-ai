import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { defaultsSchema } from "@/lib/business/defaults";
import { saveDocumentDefaults } from "@/lib/business/profile";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";
import { fieldErrors } from "@/lib/validation/field-errors";

// Saves what a new document starts from, for the SIGNED-IN user's workspace (taken from the session, never the request).
export async function PUT(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "settings");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const parsed = defaultsSchema.safeParse(json);
  if (!parsed.success) return Response.json({ error: "Please fix the highlighted fields", fields: fieldErrors(parsed.error) }, { status: 422 });

  await saveDocumentDefaults(getDb(), session.workspaceId, parsed.data);
  await audit(session, "defaults.update", "Updated the document defaults");
  return Response.json({ ok: true });
}
