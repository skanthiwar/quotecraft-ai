import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { deleteSchedule, parseSchedulePlan, updateSchedule } from "@/lib/expenses/recurring";
import { parseExpenseTemplate } from "@/lib/expenses/schemas";
import { readJson } from "@/lib/http";
import { formatMoney } from "@/lib/money";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const notFound = () => Response.json({ error: "Repeating expense not found" }, { status: 404 });

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();

  const body = await readJson(request).catch(() => null);
  const tpl = parseExpenseTemplate(body);
  const plan = parseSchedulePlan(body);
  if (!tpl.ok || !plan.ok) {
    const fields = { ...(tpl.ok ? {} : tpl.fields), ...(plan.ok ? {} : plan.fields) };
    return Response.json({ error: "Please fix the highlighted fields", fields }, { status: 422 });
  }
  const active = (body as { active?: unknown } | null)?.active !== false;
  const r = await updateSchedule(getDb(), session.workspaceId, id.data, tpl.data, plan.plan, active);
  if (r === "not_found") return notFound();
  if (r === "client") return Response.json({ error: "Please fix the highlighted fields", fields: { clientId: "Choose a client from the list." } }, { status: 422 });
  await audit(session, "expense.recurring_update", `Changed a repeating expense of ${formatMoney(tpl.data.amountMinor, "INR")}`, id.data);
  return Response.json({ ok: true });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "delete");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();
  // Expenses already added from it stay: only the schedule goes.
  if (!(await deleteSchedule(getDb(), session.workspaceId, id.data))) return notFound();
  await audit(session, "expense.recurring_delete", "Deleted a repeating expense", id.data);
  return Response.json({ ok: true });
}
