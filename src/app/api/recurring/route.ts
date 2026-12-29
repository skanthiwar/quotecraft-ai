import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";
import { createSchedule, MAX_SCHEDULES_PER_WORKSPACE } from "@/lib/recurring/repo";
import { earliestStart, newScheduleSchema } from "@/lib/recurring/schemas";

/** Starts repeating one of the signed-in user's invoices. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "automation");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

  const body = newScheduleSchema.safeParse(await readJson(request).catch(() => null));
  if (!body.success) return Response.json({ error: "Please check the how-often choice and the dates." }, { status: 422 });
  const { sourceId, frequency, startDate, endDate = null, dueDays } = body.data;
  if (startDate < earliestStart()) return Response.json({ error: "The first draft cannot be made before tomorrow. Pick a later start date." }, { status: 422 });
  if (endDate && endDate < startDate) return Response.json({ error: "The end date cannot be before the start date." }, { status: 422 });

  const r = await createSchedule(getDb(), session.workspaceId, { sourceDocumentId: sourceId, frequency, startDate, endDate, dueDays });
  if (!r.ok) {
    if (r.reason === "exists") return Response.json({ error: "This invoice already repeats. Stop the current schedule first." }, { status: 409 });
    if (r.reason === "limit") return Response.json({ error: `Your plan allows ${MAX_SCHEDULES_PER_WORKSPACE} repeating invoices at most, and fewer on the Free plan. Upgrade in Settings → Plan & billing to add more.` }, { status: 403 });
    return Response.json({ error: "Invoice not found" }, { status: 404 });
  }
  await audit(session, "recurring.create", `Started a ${frequency} repeating invoice`, sourceId);
  return Response.json({ id: r.id }, { status: 201 });
}
