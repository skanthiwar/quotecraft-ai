import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { setNumberStyle } from "@/lib/documents/numbers";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

const bodySchema = z.object({ style: z.enum(["calendar", "financial"]) });

/** Chooses how NEW document numbers look. Numbers already issued are never changed. */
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
  const body = bodySchema.safeParse(json);
  if (!body.success) return Response.json({ error: "We could not read that request. Please try again." }, { status: 422 });

  await setNumberStyle(getDb(), session.workspaceId, body.data.style);
  await audit(session, "numbering.style", body.data.style === "financial" ? "Switched new document numbers to financial-year style (INV-2026-27-0001)" : "Switched new document numbers to calendar-year style (INV-2026-0001)");
  return Response.json({ ok: true, style: body.data.style });
}
