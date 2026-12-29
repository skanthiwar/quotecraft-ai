import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { prepareDocument } from "@/lib/documents/prepare";
import { createDocument, MAX_DOCUMENTS_PER_WORKSPACE } from "@/lib/documents/repo";
import { creditMessage, seriesFullMessage } from "@/lib/documents/credit";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";
import { audit } from "@/lib/audit";

// Creates a document in the SIGNED-IN user's workspace (taken from the session, never from the request).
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

  const prepared = prepareDocument(json);
  if (!prepared.ok) return Response.json({ error: prepared.error, details: prepared.details }, { status: 422 });

  const result = await createDocument(getDb(), session.workspaceId, session.user.id, prepared.doc);
  if (!result.ok && result.reason === "client") {
    return Response.json({ error: "That client was not found." }, { status: 422 });
  }
  if (!result.ok && result.reason === "plan") {
    return Response.json({ error: "You have used this month's new documents on the Free plan. Upgrade to Pro in Settings → Plan & billing, or wait until the 1st.", upgrade: true }, { status: 402 });
  }
  if (!result.ok && result.reason === "series_full") return Response.json({ error: seriesFullMessage }, { status: 422 });
  if (!result.ok && (result.reason === "credit_invoice" || result.reason === "credit_limit")) {
    return Response.json({ error: creditMessage(result.reason) }, { status: 422 });
  }
  if (!result.ok) {
    return Response.json(
      { error: `You have reached the limit of ${MAX_DOCUMENTS_PER_WORKSPACE} saved documents. Delete some to save more.` },
      { status: 403 },
    );
  }
  await audit(session, "document.create", `Created ${prepared.doc.type} ${result.number ?? (prepared.doc.title || "(untitled)")}`, result.id);
  return Response.json({ id: result.id, number: result.number }, { status: 201 });
}
