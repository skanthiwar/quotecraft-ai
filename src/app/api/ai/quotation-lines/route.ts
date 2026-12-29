import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { MAX_BRIEF, MIN_BRIEF, suggestLines } from "@/lib/ai/draft";
import { getProvider } from "@/lib/ai/provider";
import { runAi } from "@/lib/ai/service";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { todayIst } from "@/lib/dates";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";

export const maxDuration = 60;

const bodySchema = z.object({
  brief: z.string().trim().min(MIN_BRIEF, `Describe the project in a little more detail (at least ${MIN_BRIEF} characters).`).max(MAX_BRIEF),
});

/** Suggests quotation line items (descriptions and quantities only: never prices) from a short project brief. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "ai");
  if (limited) return limited;

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Please describe the project first." }, { status: 422 });

  const outcome = await runAi({ db: getDb(), provider: getProvider(), workspaceId: session.workspaceId, today: todayIst() }, (p) =>
    suggestLines(p, parsed.data),
  );
  if (!outcome.ok) return Response.json({ error: outcome.message, reason: outcome.reason }, { status: outcome.status });

  await audit(session, "ai.draft", `Used AI to suggest ${outcome.data.lines.length} quotation line items`);
  return Response.json({ ...outcome.data, usage: outcome.usage });
}
