import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { draftProposal, MAX_BRIEF, MIN_BRIEF } from "@/lib/ai/draft";
import { getProvider } from "@/lib/ai/provider";
import { runAi } from "@/lib/ai/service";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { todayIst } from "@/lib/dates";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";
import { LIMITS } from "@/lib/proposal/sections";

export const maxDuration = 60; // an AI call can take a while

const bodySchema = z.object({
  brief: z.string().trim().min(MIN_BRIEF, `Describe the project in a little more detail (at least ${MIN_BRIEF} characters).`).max(MAX_BRIEF),
  // The sections as the editor holds them right now. Only their ids, headings and whether they are empty matter.
  sections: z.array(z.object({ id: z.string().max(64), heading: z.string().max(LIMITS.heading), body: z.string().max(LIMITS.body) })).max(LIMITS.sections),
});

/** Drafts the empty, non-money sections of a proposal from a short project brief. */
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
    draftProposal(p, parsed.data),
  );
  if (!outcome.ok) return Response.json({ error: outcome.message, reason: outcome.reason }, { status: outcome.status });

  await audit(session, "ai.draft", `Used AI to draft ${Object.keys(outcome.data.bodies).length} proposal sections`);
  return Response.json({ ...outcome.data, usage: outcome.usage });
}
