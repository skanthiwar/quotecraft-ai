import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { setDigestEnabled } from "@/lib/email/owner-digest";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

const bodySchema = z.object({ enabled: z.boolean() });

/** Switches the owner's daily summary email on or off. Turning it on sends nothing at once. */
export async function PUT(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "digest");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) return Response.json({ error: "We could not read that request. Please try again." }, { status: 422 });

  const result = await setDigestEnabled(getDb(), session.workspaceId, session.user.id, body.data.enabled, new URL(request.url).origin);
  if (!result.ok) return Response.json({ error: result.message, reason: result.reason }, { status: 503 });
  await audit(session, body.data.enabled ? "digest.on" : "digest.off", body.data.enabled ? "Switched on the daily summary email" : "Switched off the daily summary email");
  return Response.json({ ok: true, enabled: body.data.enabled });
}
