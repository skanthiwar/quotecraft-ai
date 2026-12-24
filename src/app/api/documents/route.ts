import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, MAX_DOCUMENTS_PER_WORKSPACE } from "@/lib/documents/repo";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";

// Creates a document in the SIGNED-IN user's workspace (taken from the session, never from the request).
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }

  const prepared = prepareDocument(json);
  if (!prepared.ok) return Response.json({ error: prepared.error, details: prepared.details }, { status: 422 });

  const result = await createDocument(getDb(), session.workspaceId, session.user.id, prepared.doc);
  if (!result.ok && result.reason === "client") {
    return Response.json({ error: "That client was not found." }, { status: 422 });
  }
  if (!result.ok) {
    return Response.json(
      { error: `You have reached the limit of ${MAX_DOCUMENTS_PER_WORKSPACE} saved documents. Delete some to save more.` },
      { status: 403 },
    );
  }
  return Response.json({ id: result.id, number: result.number }, { status: 201 });
}
