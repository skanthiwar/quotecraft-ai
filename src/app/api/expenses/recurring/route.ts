import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { MAX_EXPENSE_SCHEDULES, createSchedule, parseSchedulePlan } from "@/lib/expenses/recurring";
import { parseExpenseTemplate } from "@/lib/expenses/schemas";
import { readJson } from "@/lib/http";
import { formatMoney } from "@/lib/money";
import { rateLimited } from "@/lib/rate-limit";

/** Adds a repeat schedule for an expense. It never adds an expense by itself: the owner adds each due date on the Expenses page. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

  const body = await readJson(request).catch(() => null);
  const tpl = parseExpenseTemplate(body);
  const plan = parseSchedulePlan(body);
  if (!tpl.ok || !plan.ok) {
    const fields = { ...(tpl.ok ? {} : tpl.fields), ...(plan.ok ? {} : plan.fields) };
    return Response.json({ error: "Please fix the highlighted fields", fields }, { status: 422 });
  }
  const r = await createSchedule(getDb(), session.workspaceId, session.user.id, tpl.data, plan.plan);
  if (!r.ok) {
    if (r.reason === "client") return Response.json({ error: "Please fix the highlighted fields", fields: { clientId: "Choose a client from the list." } }, { status: 422 });
    return Response.json({ error: `You have reached the limit of ${MAX_EXPENSE_SCHEDULES} repeating expenses.` }, { status: 403 });
  }
  await audit(session, "expense.recurring_create", `Set up a repeating expense of ${formatMoney(tpl.data.amountMinor, "INR")}`, r.id);
  return Response.json({ id: r.id }, { status: 201 });
}
