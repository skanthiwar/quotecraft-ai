import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { createClient, MAX_CLIENTS_PER_WORKSPACE } from "@/lib/clients/repo";
import { clientSchema } from "@/lib/clients/validation";
import { fieldErrors } from "@/lib/validation/field-errors";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";
import { audit } from "@/lib/audit";

// The workspace always comes from the session, never from the request.
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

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

  const result = await createClient(getDb(), session.workspaceId, parsed.data);
  if (!result.ok) {
    return Response.json(
      { error: `You have reached the limit of ${MAX_CLIENTS_PER_WORKSPACE} clients.` },
      { status: 403 },
    );
  }
  await audit(session, "client.create", `Added client ${parsed.data.name}`, result.id);
  return Response.json({ id: result.id }, { status: 201 });
}
