import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { todayIst } from "@/lib/dates";
import { rateLimited } from "@/lib/rate-limit";
import { GSTR1_TABLES, gstr1, gstr1Csv, parseGstr1Range, type Gstr1Table } from "@/lib/reports/gstr1";

/** One GSTR-1 table for a period as a CSV file. Read-only; limited to the signed-in workspace. Working data for an accountant, not a filed return. */
export async function GET(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "export");
  if (limited) return limited;

  const q = new URL(request.url).searchParams;
  const table = q.get("table") as Gstr1Table | null;
  if (!table || !GSTR1_TABLES.includes(table)) return Response.json({ error: "Choose a table to download." }, { status: 422 });
  const { from, to } = parseGstr1Range(q.get("from"), q.get("to"), todayIst());
  const csv = gstr1Csv(await gstr1(getDb(), session.workspaceId, from, to), table);
  await audit(session, "report.export", `Downloaded GSTR-1 table ${table} (${from} to ${to})`);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="gstr1-${table}-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
