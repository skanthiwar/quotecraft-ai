import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { MAX_EXPENSES_PER_WORKSPACE, createExpense } from "@/lib/expenses/repo";
import { parseExpense } from "@/lib/expenses/schemas";
import { readJson } from "@/lib/http";
import { formatMoney } from "@/lib/money";
import { rateLimited } from "@/lib/rate-limit";

/** Adds an expense to the signed-in user's workspace. The workspace always comes from the session. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

  const parsed = parseExpense(await readJson(request).catch(() => null));
  if (!parsed.ok) return Response.json({ error: "Please fix the highlighted fields", fields: parsed.fields }, { status: 422 });

  const r = await createExpense(getDb(), session.workspaceId, session.user.id, parsed.data);
  if (!r.ok) {
    if (r.reason === "client") return Response.json({ error: "Please fix the highlighted fields", fields: { clientId: "Choose a client from the list." } }, { status: 422 });
    return Response.json({ error: `You have reached the limit of ${MAX_EXPENSES_PER_WORKSPACE} expenses.` }, { status: 403 });
  }
  await audit(session, "expense.create", `Added an expense of ${formatMoney(parsed.data.amountMinor, "INR")}`, r.id);
  return Response.json({ id: r.id }, { status: 201 });
}
