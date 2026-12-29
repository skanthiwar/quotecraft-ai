import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { saveBusinessProfile } from "@/lib/business/profile";
import { fieldErrors } from "@/lib/validation/field-errors";
import { profileSchema } from "@/lib/business/validation";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";
import { audit } from "@/lib/audit";

// Saves the business profile of the SIGNED-IN user's workspace. The workspace
// comes from the session, never from the request, so nobody can write to another one.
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

  const parsed = profileSchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Please fix the highlighted fields", fields: fieldErrors(parsed.error) }, { status: 422 });
  }

  await saveBusinessProfile(getDb(), session.workspaceId, parsed.data);
  await audit(session, "profile.update", "Updated the business profile");
  return Response.json({ ok: true });
}
