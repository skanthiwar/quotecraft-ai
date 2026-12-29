import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { todayIst } from "@/lib/dates";
import { rateLimited } from "@/lib/rate-limit";
import { gstRegister, parseRange, registerCsv } from "@/lib/reports/gst-register";

/** The GST sales register for a date range, as a CSV file. Read-only; limited to the signed-in workspace. */
export async function GET(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "export");
  if (limited) return limited;

  const q = new URL(request.url).searchParams;
  const { from, to } = parseRange(q.get("from"), q.get("to"), todayIst());
  const csv = registerCsv(await gstRegister(getDb(), session.workspaceId, from, to));
  await audit(session, "report.export", `Downloaded the GST sales register (${from} to ${to})`);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="gst-sales-register-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
