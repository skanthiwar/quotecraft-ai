import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { todayIst } from "@/lib/dates";
import { expensesCsv, parseExpenseFilter } from "@/lib/expenses/csv";
import { listExpenses } from "@/lib/expenses/repo";
import { rateLimited } from "@/lib/rate-limit";

const EXPORT_CAP = 5000;

/** Every expense in a date range (and optional category or client) as a CSV file. Read-only; signed-in workspace only. */
export async function GET(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "export");
  if (limited) return limited;

  const f = parseExpenseFilter(new URL(request.url).searchParams, todayIst());
  const rows = await listExpenses(getDb(), session.workspaceId, f, EXPORT_CAP);
  await audit(session, "report.export", `Downloaded the expense list (${f.from} to ${f.to})`);
  return new Response(expensesCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="expenses-${f.from}-to-${f.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
