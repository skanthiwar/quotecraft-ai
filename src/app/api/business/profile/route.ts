import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { saveBusinessProfile } from "@/lib/business/profile";
import { profileSchema } from "@/lib/business/validation";

// Saves the business profile of the SIGNED-IN user's workspace. The workspace
// comes from the session, never from the request, so nobody can write to another one.
export async function PUT(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = profileSchema.safeParse(json);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      fields[key] ??= issue.message;
    }
    return Response.json({ error: "Please fix the highlighted fields", fields }, { status: 422 });
  }

  await saveBusinessProfile(getDb(), session.workspaceId, parsed.data);
  return Response.json({ ok: true });
}
