import { getDb } from "@/db";
import { exportAccountData } from "@/lib/account/export";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { rateLimited } from "@/lib/rate-limit";

/** Sends the signed-in user a copy of their own data as a JSON file. */
export async function GET(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "data_export");
  if (denied) return denied;
  const limited = await rateLimited(session, "export");
  if (limited) return limited;

  const data = await exportAccountData(getDb(), session.workspaceId, session.user.id);
  await audit(session, "account.export", "Downloaded a copy of account data");
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="quotecraft-data-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
