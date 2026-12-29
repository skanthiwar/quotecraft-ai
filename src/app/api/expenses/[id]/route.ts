import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { deleteExpense, updateExpense } from "@/lib/expenses/repo";
import { parseExpense } from "@/lib/expenses/schemas";
import { readJson } from "@/lib/http";
import { formatMoney } from "@/lib/money";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();
const notFound = () => Response.json({ error: "Expense not found" }, { status: 404 });

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return notFound();

  const parsed = parseExpense(await readJson(request).catch(() => null));
  if (!parsed.ok) return Response.json({ error: "Please fix the highlighted fields", fields: parsed.fields }, { status: 422 });

  // Matches on id AND workspace, so another account's expense is simply "not found".
  const r = await updateExpense(getDb(), session.workspaceId, id.data, parsed.data);
  if (r === "not_found") return notFound();
  if (r === "client") return Response.json({ error: "Please fix the highlighted fields", fields: { clientId: "Choose a client from the list." } }, { status: 422 });
  await audit(session, "expense.update", `Edited an expense of ${formatMoney(parsed.data.amountMinor, "INR")}`, id.data);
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
  if (!(await deleteExpense(getDb(), session.workspaceId, id.data))) return notFound();
  await audit(session, "expense.delete", "Deleted an expense", id.data);
  return Response.json({ ok: true });
}
