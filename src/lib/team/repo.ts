import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { inviteRoles, type InviteRole, type WorkspaceRole } from "@/db/schema/workspace";
import { assignableRoles, canManage } from "@/lib/auth/permissions";

const { workspaceMembers: m, workspaceInvites: inv, workspaces: w, user: u } = schema;

/** People in one workspace, the owner included. A named constant, checked on the server. Per-seat pricing comes with billing. */
export const MAX_MEMBERS = 5;
export const MAX_PENDING_INVITES = 20;
export const INVITE_DAYS = 7;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const normaliseEmail = (e: string) => e.trim().toLowerCase();

// RULE: every query takes the workspace from the signed-in session. Nothing here trusts a workspace id from a request body.

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: Date;
}

export async function listMembers(db: AppDb, workspaceId: string): Promise<Member[]> {
  const rows = await db
    .select({ userId: m.userId, name: u.name, email: u.email, role: m.role, joinedAt: m.createdAt })
    .from(m)
    .innerJoin(u, eq(u.id, m.userId))
    .where(eq(m.workspaceId, workspaceId))
    .orderBy(asc(m.createdAt));
  // The owner first, then by when they joined.
  return rows.sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));
}

export interface PendingInvite {
  id: string;
  email: string;
  role: InviteRole;
  expiresAt: Date;
  createdAt: Date;
}

export async function listPendingInvites(db: AppDb, workspaceId: string, now = new Date()): Promise<PendingInvite[]> {
  return db
    .select({ id: inv.id, email: inv.email, role: inv.role, expiresAt: inv.expiresAt, createdAt: inv.createdAt })
    .from(inv)
    .where(and(eq(inv.workspaceId, workspaceId), isNull(inv.acceptedAt), isNull(inv.cancelledAt), gt(inv.expiresAt, now)))
    .orderBy(asc(inv.createdAt));
}

export type InviteResult =
  | { ok: true; id: string; token: string; expiresAt: Date }
  | { ok: false; reason: "role" | "email" | "already_member" | "full" | "too_many_invites" };

/**
 * Invites an email address. A newer invitation to the same address replaces the older one (the old link stops working).
 * `actorRole` decides which roles may be handed out: an admin cannot invite another admin.
 */
export async function createInvite(
  db: AppDb,
  workspaceId: string,
  actor: { userId: string; role: WorkspaceRole },
  input: { email: string; role: string },
  now = new Date(),
): Promise<InviteResult> {
  const email = normaliseEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) return { ok: false, reason: "email" };
  const role = input.role as InviteRole;
  if (!(inviteRoles as readonly string[]).includes(role) || !assignableRoles(actor.role).includes(role)) return { ok: false, reason: "role" };

  return db.transaction(async (tx) => {
    // Serialise invitations for this workspace so two quick requests cannot both pass the seat cap.
    await tx.execute(sql`select id from workspaces where id = ${workspaceId} for update`);
    const [mine] = await tx.select({ id: u.id }).from(u).where(sql`lower(${u.email}) = ${email}`).limit(1);
    if (mine) {
      const [existing] = await tx.select({ id: m.userId }).from(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, mine.id))).limit(1);
      if (existing) return { ok: false as const, reason: "already_member" as const };
    }
    const pendingWhere = and(eq(inv.workspaceId, workspaceId), isNull(inv.acceptedAt), isNull(inv.cancelledAt), gt(inv.expiresAt, now));
    const pending = await tx.select({ id: inv.id, email: inv.email }).from(inv).where(pendingWhere);
    const replacing = pending.filter((p) => p.email === email);
    const [{ n: members }] = await tx.select({ n: sql<number>`count(*)::int` }).from(m).where(eq(m.workspaceId, workspaceId));
    // Pending invitations hold a seat, so the cap holds even if everyone accepts.
    if (members + (pending.length - replacing.length) >= MAX_MEMBERS) return { ok: false as const, reason: "full" as const };
    if (pending.length - replacing.length >= MAX_PENDING_INVITES) return { ok: false as const, reason: "too_many_invites" as const };

    if (replacing.length) await tx.update(inv).set({ cancelledAt: now }).where(and(eq(inv.workspaceId, workspaceId), inArray(inv.id, replacing.map((r) => r.id))));
    const token = newToken();
    const expiresAt = new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000);
    const [row] = await tx
      .insert(inv)
      .values({ workspaceId, email, role, tokenHash: hashToken(token), invitedByUserId: actor.userId, expiresAt })
      .returning({ id: inv.id });
    return { ok: true as const, id: row.id, token, expiresAt };
  });
}

export async function cancelInvite(db: AppDb, workspaceId: string, id: string, now = new Date()): Promise<boolean> {
  const rows = await db
    .update(inv)
    .set({ cancelledAt: now })
    .where(and(eq(inv.id, id), eq(inv.workspaceId, workspaceId), isNull(inv.acceptedAt), isNull(inv.cancelledAt)))
    .returning({ id: inv.id });
  return rows.length > 0;
}

export interface InvitePreview {
  workspaceName: string;
  role: InviteRole;
  email: string;
}

/** What an invitation link is for. Null for anything that is not a live invitation (unknown, used, cancelled, expired): they look the same. */
export async function previewInvite(db: AppDb, token: string, now = new Date()): Promise<InvitePreview | null> {
  if (!token || token.length > 100) return null;
  const [row] = await db
    .select({ workspaceName: w.name, role: inv.role, email: inv.email })
    .from(inv)
    .innerJoin(w, eq(w.id, inv.workspaceId))
    .where(and(eq(inv.tokenHash, hashToken(token)), isNull(inv.acceptedAt), isNull(inv.cancelledAt), gt(inv.expiresAt, now)))
    .limit(1);
  return row ?? null;
}

export type AcceptResult =
  | { ok: true; workspaceId: string; role: WorkspaceRole; alreadyMember: boolean }
  | { ok: false; reason: "invalid" | "email_mismatch" | "full" };

/**
 * Joins the signed-in person to the workspace. They must be signed in with the invited email (sign-in already needs a verified email).
 * The invitation is used up in the same transaction as the membership, so it cannot be used twice.
 */
export async function acceptInvite(db: AppDb, user: { id: string; email: string }, token: string, now = new Date()): Promise<AcceptResult> {
  if (!token || token.length > 100) return { ok: false, reason: "invalid" };
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: inv.id, workspaceId: inv.workspaceId, email: inv.email, role: inv.role })
      .from(inv)
      .where(and(eq(inv.tokenHash, hashToken(token)), isNull(inv.acceptedAt), isNull(inv.cancelledAt), gt(inv.expiresAt, now)))
      .limit(1);
    if (!row) return { ok: false as const, reason: "invalid" as const };
    if (normaliseEmail(user.email) !== row.email) return { ok: false as const, reason: "email_mismatch" as const };

    await tx.execute(sql`select id from workspaces where id = ${row.workspaceId} for update`);
    const [existing] = await tx.select({ role: m.role }).from(m).where(and(eq(m.workspaceId, row.workspaceId), eq(m.userId, user.id))).limit(1);
    if (!existing) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(m).where(eq(m.workspaceId, row.workspaceId));
      if (n >= MAX_MEMBERS) return { ok: false as const, reason: "full" as const };
    }
    // Use it up. If another request just did, this matches nothing and we stop.
    const used = await tx
      .update(inv)
      .set({ acceptedAt: now })
      .where(and(eq(inv.id, row.id), isNull(inv.acceptedAt), isNull(inv.cancelledAt)))
      .returning({ id: inv.id });
    if (!used.length) return { ok: false as const, reason: "invalid" as const };
    if (existing) return { ok: true as const, workspaceId: row.workspaceId, role: existing.role, alreadyMember: true };
    await tx.insert(m).values({ workspaceId: row.workspaceId, userId: user.id, role: row.role });
    return { ok: true as const, workspaceId: row.workspaceId, role: row.role as WorkspaceRole, alreadyMember: false };
  });
}

export type ChangeResult = "ok" | "not_found" | "forbidden" | "role";

/** Changes a member's role. Nobody changes their own role, the owner's role never changes, and the owner role is never handed out. */
export async function changeRole(
  db: AppDb,
  workspaceId: string,
  actor: { userId: string; role: WorkspaceRole },
  targetUserId: string,
  newRole: string,
): Promise<ChangeResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from workspaces where id = ${workspaceId} for update`);
    const [target] = await tx.select({ role: m.role }).from(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, targetUserId))).limit(1);
    if (!target) return "not_found" as const;
    if (targetUserId === actor.userId || !canManage(actor.role, target.role)) return "forbidden" as const;
    if (!(assignableRoles(actor.role) as readonly string[]).includes(newRole)) return "role" as const;
    await tx.update(m).set({ role: newRole as WorkspaceRole }).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, targetUserId)));
    return "ok" as const;
  });
}

/** Removes a member. Access ends on their very next request. Their documents stay with the workspace. */
export async function removeMember(
  db: AppDb,
  workspaceId: string,
  actor: { userId: string; role: WorkspaceRole },
  targetUserId: string,
): Promise<"ok" | "not_found" | "forbidden"> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from workspaces where id = ${workspaceId} for update`);
    const [target] = await tx.select({ role: m.role }).from(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, targetUserId))).limit(1);
    if (!target) return "not_found" as const;
    if (targetUserId === actor.userId || !canManage(actor.role, target.role)) return "forbidden" as const;
    await tx.delete(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, targetUserId)));
    return "ok" as const;
  });
}

/** A member leaves by themselves. The owner cannot leave (transferring ownership comes later). Their personal workspace is untouched. */
export async function leaveWorkspace(db: AppDb, workspaceId: string, userId: string): Promise<"ok" | "owner" | "not_found"> {
  const [mine] = await db.select({ role: m.role }).from(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, userId))).limit(1);
  if (!mine) return "not_found";
  if (mine.role === "owner") return "owner";
  await db.delete(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, userId)));
  return "ok";
}

export interface MyWorkspace {
  id: string;
  name: string;
  role: WorkspaceRole;
}

/** Every workspace this person belongs to (for the switcher). */
export async function listMyWorkspaces(db: AppDb, userId: string): Promise<MyWorkspace[]> {
  const rows = await db
    .select({ id: w.id, name: w.name, role: m.role, joinedAt: m.createdAt })
    .from(m)
    .innerJoin(w, eq(w.id, m.workspaceId))
    .where(eq(m.userId, userId))
    .orderBy(asc(m.createdAt));
  return rows.sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner")).map(({ joinedAt: _j, ...r }) => (void _j, r));
}

/** True when the workspace has people other than the owner. An owner with a team cannot delete their account. */
export async function hasOtherMembers(db: AppDb, workspaceId: string): Promise<boolean> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(m).where(and(eq(m.workspaceId, workspaceId), sql`${m.role} <> 'owner'`));
  return n > 0;
}
