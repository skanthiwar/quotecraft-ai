import { getDb } from "@/db";
import { audit } from "@/lib/audit";
import { denyUnless, roleLabels } from "@/lib/auth/permissions";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { sendEmail } from "@/lib/email/send-email";
import { invitationEmail } from "@/lib/email/templates";
import { readJson } from "@/lib/http";
import { logEvent } from "@/lib/log";
import { rateLimited } from "@/lib/rate-limit";
import { INVITE_DAYS, MAX_MEMBERS, MAX_PENDING_INVITES, createInvite } from "@/lib/team/repo";
import { schema } from "@/db";
import { eq } from "drizzle-orm";

/** Invites someone by email. Owner and admins only; an admin can only invite members and accountants. */
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "team");
  if (denied) return denied;
  const limited = await rateLimited(session, "write");
  if (limited) return limited;

  const body = (await readJson(request).catch(() => null)) as { email?: unknown; role?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email : "";
  const role = typeof body?.role === "string" ? body.role : "";

  const db = getDb();
  const r = await createInvite(db, session.workspaceId, { userId: session.user.id, role: session.role }, { email, role });
  if (!r.ok) {
    const message = {
      email: "Enter a valid email address.",
      role: "You cannot invite someone with that role.",
      already_member: "That person is already in this workspace.",
      full: `A workspace can have up to ${MAX_MEMBERS} people, counting invitations that are waiting. Cancel an invitation or remove someone first.`,
      too_many_invites: `You can have at most ${MAX_PENDING_INVITES} invitations waiting at once.`,
    }[r.reason];
    return Response.json({ error: message }, { status: r.reason === "full" || r.reason === "too_many_invites" ? 403 : 422 });
  }

  const [ws] = await db.select({ name: schema.workspaces.name }).from(schema.workspaces).where(eq(schema.workspaces.id, session.workspaceId)).limit(1);
  const url = `${new URL(request.url).origin}/join/${r.token}`;
  try {
    await sendEmail(invitationEmail({ to: email.trim().toLowerCase(), workspaceName: ws?.name ?? "a workspace", inviterName: session.user.name, roleLabel: roleLabels[role as keyof typeof roleLabels], url, days: INVITE_DAYS }));
  } catch (e) {
    // The invitation exists, the email did not go: say so plainly and offer the link so it can be sent another way.
    // The reason goes to the server log (never the address or the link) so it can be found when someone asks why.
    const detail = e instanceof Error ? e.message : "";
    logEvent("warn", "team.invite_email_failed", { reason: detail.slice(0, 200) });
    // Until a sending domain is verified, Resend only delivers to the account owner's own address. Say that, not a vague failure.
    const testMode = /only send testing emails|your own email address/i.test(detail);
    const error = testMode
      ? "The invitation was saved, but the sender is still Resend's test address, which can only email your own address. Verify your domain in Resend to email teammates. For now, copy the link and send it yourself."
      : "The invitation was saved, but the email could not be sent. You can copy the link and send it yourself.";
    await audit(session, "team.invite", `Invited ${email.trim().toLowerCase()} as ${role} (email could not be sent)`, r.id);
    return Response.json({ id: r.id, emailSent: false, link: url, error }, { status: 202 });
  }
  await audit(session, "team.invite", `Invited ${email.trim().toLowerCase()} as ${role}`, r.id);
  return Response.json({ id: r.id, emailSent: true }, { status: 201 });
}
