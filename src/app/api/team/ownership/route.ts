import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { sendEmail } from "@/lib/email/send-email";
import { ownershipOfferEmail } from "@/lib/email/templates";
import { readJson } from "@/lib/http";
import { logEvent } from "@/lib/log";
import { rateLimited } from "@/lib/rate-limit";
import { OFFER_DAYS, cancelOffer, offerOwnership, subscriptionBlockMessage } from "@/lib/team/ownership";

/** The owner offers the workspace to one current member. Nothing changes until that person accepts. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "ownership");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

  const body = (await readJson(request).catch(() => null)) as { userId?: unknown; confirmName?: unknown } | null;
  const toUserId = typeof body?.userId === "string" ? body.userId : "";
  const confirmName = typeof body?.confirmName === "string" ? body.confirmName : "";

  const r = await offerOwnership(getDb(), session.workspaceId, { userId: session.user.id }, { toUserId, confirmName });
  if (!r.ok) {
    const message = {
      forbidden: "Only the owner can hand the workspace over.",
      not_member: "Choose a person who is already in this workspace.",
      self: "You already own this workspace. Choose someone else.",
      name: "Type the workspace name exactly as it is shown, to confirm.",
      subscription: subscriptionBlockMessage,
      exists: "An offer is already waiting for an answer. Cancel it first if you want to offer the workspace to someone else.",
    }[r.reason];
    const status = r.reason === "forbidden" ? 403 : r.reason === "exists" || r.reason === "subscription" ? 409 : 422;
    return Response.json({ error: message }, { status });
  }

  // Best effort: the offer already exists and is shown in the person's Settings. Only the reason goes to the log (never an address).
  let emailSent = true;
  try {
    await sendEmail(ownershipOfferEmail({ to: r.toEmail, workspaceName: r.workspaceName, fromName: session.user.name, days: OFFER_DAYS, url: `${new URL(request.url).origin}/settings` }));
  } catch (e) {
    emailSent = false;
    logEvent("warn", "team.ownership_email_failed", { reason: (e instanceof Error ? e.message : "").slice(0, 200) });
  }
  await audit(session, "team.ownership_offer", `Offered the workspace to ${r.toName}${emailSent ? "" : " (email could not be sent)"}`, r.id);
  return Response.json({ id: r.id, emailSent }, { status: 201 });
}

/** The owner withdraws the open offer. */
export async function DELETE(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "ownership");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;
  const r = await cancelOffer(getDb(), session.workspaceId, { userId: session.user.id });
  if (r === "forbidden") return Response.json({ error: "Only the owner can do this." }, { status: 403 });
  if (r === "none") return Response.json({ error: "There is no offer waiting." }, { status: 404 });
  await audit(session, "team.ownership_cancel", "Cancelled the offer to hand the workspace over");
  return Response.json({ ok: true });
}
