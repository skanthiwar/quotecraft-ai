import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { addDue } from "@/lib/expenses/recurring";
import { readJson } from "@/lib/http";
import { isValidIsoDate } from "@/lib/dates";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();

/** Works on the OLDEST due date of one repeating expense, which the caller names. If that date is no longer the current one (already handled in another tab), nothing happens and the caller is told to refresh. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return Response.json({ error: "Repeating expense not found" }, { status: 404 });

  const body = (await readJson(request).catch(() => null)) as { dueDate?: unknown; amount?: unknown; gst?: unknown } | null;
  const dueDate = typeof body?.dueDate === "string" ? body.dueDate : "";
  if (!isValidIsoDate(dueDate)) return Response.json({ error: "Choose the date to handle." }, { status: 422 });

  const r = await addDue(getDb(), session.workspaceId, session.user.id, id.data, dueDate, { amount: body?.amount, gst: body?.gst });
  if (!r.ok) {
    if (r.reason === "not_found") return Response.json({ error: "Repeating expense not found" }, { status: 404 });
    if (r.reason === "stale") return Response.json({ error: "That date was already handled. Refresh the page to see what is due now." }, { status: 409 });
    if (r.reason === "limit") return Response.json({ error: "You have reached the limit of expenses." }, { status: 403 });
    return Response.json({ error: "Please fix the highlighted fields", fields: r.fields }, { status: 422 });
  }
  await audit(session, "expense.recurring_add", "Added an expense from a repeating one", id.data);
  return Response.json({ ok: true, id: r.id ?? null });
}
