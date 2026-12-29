import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { todayIst } from "@/lib/dates";
import { rateLimited } from "@/lib/rate-limit";
import { parseRange } from "@/lib/reports/gst-register";
import { profitCsv, profitReport } from "@/lib/reports/profit";

/** The money in and out summary for a date range, as a CSV file. Read-only; limited to the signed-in workspace. */
export async function GET(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "export");
  if (limited) return limited;

  const q = new URL(request.url).searchParams;
  const { from, to } = parseRange(q.get("from"), q.get("to"), todayIst());
  const csv = profitCsv(await profitReport(getDb(), session.workspaceId, from, to));
  await audit(session, "report.export", `Downloaded the money in and out summary (${from} to ${to})`);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="money-in-and-out-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
