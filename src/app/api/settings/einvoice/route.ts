import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { setEinvoiceEnabled } from "@/lib/einvoice/record";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

const bodySchema = z.object({ enabled: z.boolean() });

/** Shows or hides the e-invoice tools. Changing it never touches a document. */
export async function PUT(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "settings");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const body = bodySchema.safeParse(await readJson(request).catch(() => null));
  if (!body.success) return Response.json({ error: "We could not read that request. Please try again." }, { status: 422 });
  await setEinvoiceEnabled(getDb(), session.workspaceId, body.data.enabled);
  await audit(session, body.data.enabled ? "einvoice.on" : "einvoice.off", body.data.enabled ? "Switched on e-invoicing" : "Switched off e-invoicing");
  return Response.json({ ok: true, enabled: body.data.enabled });
}
