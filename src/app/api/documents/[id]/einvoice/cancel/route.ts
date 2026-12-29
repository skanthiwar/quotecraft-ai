import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { cancelIrn, cancelReasons } from "@/lib/einvoice/record";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const bodySchema = z.object({
  reason: z.enum(Object.keys(cancelReasons) as [keyof typeof cancelReasons, ...(keyof typeof cancelReasons)[]]),
  remarks: z.string().trim().max(100).default(""),
  // A deliberate act: the owner confirms the IRN was already cancelled on the portal.
  confirm: z.literal(true),
});

/** Records that the IRN was cancelled on the portal (allowed there only within 24 hours). The portal itself is cancelled by the owner, there. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Document not found" }, { status: 404 });
  const body = bodySchema.safeParse(await readJson(request).catch(() => null));
  if (!body.success) return Response.json({ error: "Choose a reason and tick the box to confirm you already cancelled it on the portal." }, { status: 422 });
  const result = await cancelIrn(getDb(), session.workspaceId, id.data, body.data.reason, body.data.remarks);
  if (!result.ok) return Response.json({ error: result.message }, { status: result.reason === "not_found" ? 404 : result.reason === "too_late" ? 422 : 409 });
  await audit(session, "einvoice.cancel", "Recorded that an IRN was cancelled on the e-invoice portal", id.data);
  return Response.json({ ok: true });
}
