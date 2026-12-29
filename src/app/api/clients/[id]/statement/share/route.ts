import { z } from "zod";
import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { isValidIsoDate } from "@/lib/dates";
import { readJson } from "@/lib/http";
import { rateLimited } from "@/lib/rate-limit";
import { createOrRotateStatementShare, revokeStatementShare } from "@/lib/statements/share";

const idSchema = z.uuid();
const iso = z.string().refine(isValidIsoDate, "Enter a valid date");
const bodySchema = z.object({ currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/), from: iso, to: iso });

const MESSAGES = {
  not_found: "Client not found",
  no_invoices: "This client has no invoices in that currency, so there is no statement to share.",
  bad_period: "Choose a period that starts on or before the day it ends.",
  limit: "You have reached the limit of 100 statement links.",
} as const;
const STATUS = { not_found: 404, no_invoices: 422, bad_period: 422, limit: 429 } as const;

async function parse(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return { error: Response.json({ error: MESSAGES.not_found }, { status: 404 }) } as const;
  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return { error: Response.json({ error: "We could not read that request. Please try again." }, { status: 400 }) } as const;
  }
  const body = bodySchema.safeParse(json);
  if (!body.success) return { error: Response.json({ error: "Choose a currency and a valid period." }, { status: 422 }) } as const;
  return { period: { clientId: id.data, ...body.data } } as const;
}

/** Makes a private link to this client's statement for a period (or replaces it with a fresh one). */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const p = await parse(request, ctx);
  if (p.error) return p.error;
  const result = await createOrRotateStatementShare(getDb(), session.workspaceId, p.period);
  if (!result.ok) return Response.json({ error: MESSAGES[result.reason] }, { status: STATUS[result.reason] });
  await audit(session, "share.create", "Made a share link for a client statement", p.period.clientId);
  const { token, active, viewCount, firstViewedAt, lastViewedAt } = result.share;
  return Response.json({ ok: true, share: { token, active, viewCount, firstViewedAt, lastViewedAt } });
}

/** Turns the link off. The address stops working at once. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "write");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const p = await parse(request, ctx);
  if (p.error) return p.error;
  if (!(await revokeStatementShare(getDb(), session.workspaceId, p.period))) return Response.json({ error: "There is no link to turn off." }, { status: 404 });
  await audit(session, "share.revoke", "Turned off a client statement link", p.period.clientId);
  return Response.json({ ok: true });
}
