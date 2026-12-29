import { and, eq, gt, lte, or, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { subscriptionBlockMessage } from "./ownership-text";

export { handoverConsequences, receiveConsequences, subscriptionBlockMessage } from "./ownership-text";

const { ownershipTransfers: t, workspaceMembers: m, workspaces: w, user: u, subscriptions: sub, paymentGateways: gw, ownerDigests: dg } = schema;

/** How long an offer stays open. After that it is simply not valid. */
export const OFFER_DAYS = 7;

/** Razorpay states in which the OLD owner's card is still being charged. A cancelled subscription that is only running out its paid period does not block. */
const PAYING = ["active", "authenticated", "pending"];

/** Why this workspace cannot be handed over right now, or null. Used to explain it on screen before the owner tries. */
export async function handoverBlock(db: Pick<AppDb, "select">, workspaceId: string): Promise<string | null> {
  return (await subscriptionBlocks(db, workspaceId)) ? subscriptionBlockMessage : null;
}

// RULE: every query takes the workspace from the signed-in session. The person who accepts comes from the session, never from the request body.

export interface OpenOffer {
  id: string;
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  expiresAt: Date;
}

/** The open offer for this workspace, if it is still valid: not expired and the chosen person is still a member. */
export async function getOpenOffer(db: Pick<AppDb, "select">, workspaceId: string, now = new Date()): Promise<OpenOffer | null> {
  const from = db.select({ id: u.id, name: u.name }).from(u).as("from_u");
  const rows = await db
    .select({ id: t.id, fromUserId: t.fromUserId, fromName: from.name, toUserId: t.toUserId, toName: u.name, expiresAt: t.expiresAt })
    .from(t)
    .innerJoin(u, eq(u.id, t.toUserId))
    .innerJoin(from, eq(from.id, t.fromUserId))
    .innerJoin(m, and(eq(m.workspaceId, t.workspaceId), eq(m.userId, t.toUserId)))
    .where(and(eq(t.workspaceId, workspaceId), eq(t.status, "pending"), gt(t.expiresAt, now)))
    .limit(1);
  return rows[0] ?? null;
}

/** True when this person is the owner of a workspace that has an open offer. Such an owner cannot delete their account. */
export async function hasOpenOfferFrom(db: Pick<AppDb, "select">, userId: string, now = new Date()): Promise<boolean> {
  const rows = await db.select({ id: t.id }).from(t).where(and(eq(t.fromUserId, userId), eq(t.status, "pending"), gt(t.expiresAt, now))).limit(1);
  return rows.length > 0;
}

async function subscriptionBlocks(tx: Pick<AppDb, "select">, workspaceId: string): Promise<boolean> {
  const [row] = await tx.select({ status: sub.status }).from(sub).where(eq(sub.workspaceId, workspaceId)).limit(1);
  return !!row && PAYING.includes(row.status);
}

export type OfferResult =
  | { ok: true; id: string; expiresAt: Date; toName: string; toEmail: string; workspaceName: string }
  | { ok: false; reason: "forbidden" | "not_member" | "self" | "name" | "subscription" | "exists" };

/**
 * The owner offers the workspace to a current member. They must type the workspace's name. Refused while a paid subscription is being
 * charged, and while another offer is open. Nothing about ownership changes here.
 */
export async function offerOwnership(
  db: AppDb,
  workspaceId: string,
  actor: { userId: string },
  input: { toUserId: string; confirmName: string },
  now = new Date(),
): Promise<OfferResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from workspaces where id = ${workspaceId} for update`);
    const [ws] = await tx.select({ name: w.name, ownerUserId: w.ownerUserId }).from(w).where(eq(w.id, workspaceId)).limit(1);
    const [mine] = await tx.select({ role: m.role }).from(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, actor.userId))).limit(1);
    // Owner in BOTH places that record it.
    if (!ws || ws.ownerUserId !== actor.userId || mine?.role !== "owner") return { ok: false as const, reason: "forbidden" as const };
    if (input.toUserId === actor.userId) return { ok: false as const, reason: "self" as const };
    const [target] = await tx
      .select({ name: u.name, email: u.email })
      .from(m)
      .innerJoin(u, eq(u.id, m.userId))
      .where(and(eq(m.workspaceId, workspaceId), eq(m.userId, input.toUserId)))
      .limit(1);
    if (!target) return { ok: false as const, reason: "not_member" as const };
    if (input.confirmName.trim() !== ws.name.trim()) return { ok: false as const, reason: "name" as const };
    if (await subscriptionBlocks(tx, workspaceId)) return { ok: false as const, reason: "subscription" as const };

    // Close offers that are no longer valid (expired, or their person has left), so they cannot block a new one.
    await tx
      .update(t)
      .set({ status: "cancelled", resolvedAt: now })
      .where(
        and(
          eq(t.workspaceId, workspaceId),
          eq(t.status, "pending"),
          or(lte(t.expiresAt, now), sql`not exists (select 1 from workspace_members wm where wm.workspace_id = ${t.workspaceId} and wm.user_id = ${t.toUserId})`),
        ),
      );
    const [open] = await tx.select({ id: t.id }).from(t).where(and(eq(t.workspaceId, workspaceId), eq(t.status, "pending"))).limit(1);
    if (open) return { ok: false as const, reason: "exists" as const };

    const expiresAt = new Date(now.getTime() + OFFER_DAYS * 24 * 60 * 60 * 1000);
    const [row] = await tx.insert(t).values({ workspaceId, fromUserId: actor.userId, toUserId: input.toUserId, expiresAt }).returning({ id: t.id });
    return { ok: true as const, id: row.id, expiresAt, toName: target.name, toEmail: target.email, workspaceName: ws.name };
  });
}

/** The owner withdraws the open offer. */
export async function cancelOffer(db: AppDb, workspaceId: string, actor: { userId: string }, now = new Date()): Promise<"ok" | "forbidden" | "none"> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from workspaces where id = ${workspaceId} for update`);
    const [ws] = await tx.select({ ownerUserId: w.ownerUserId }).from(w).where(eq(w.id, workspaceId)).limit(1);
    if (!ws || ws.ownerUserId !== actor.userId) return "forbidden" as const;
    const rows = await tx
      .update(t)
      .set({ status: "cancelled", resolvedAt: now })
      .where(and(eq(t.workspaceId, workspaceId), eq(t.status, "pending")))
      .returning({ id: t.id });
    return rows.length ? ("ok" as const) : ("none" as const);
  });
}

export type RespondResult =
  | { ok: true; decision: "accept" | "decline"; fromName: string; toName: string; workspaceName: string }
  | { ok: false; reason: "invalid" | "subscription" };

/**
 * The chosen person says yes or no. They are identified by their own session. On YES, in ONE transaction that locks the workspace row (the
 * same lock role changes, removals and invitations use): the owner moves to the new person in both places that record it, the old owner becomes
 * an admin, the saved online-payment keys and the daily summary are removed, and the offer is closed. If anything is no longer true (offer
 * expired or closed, the old owner is no longer the owner, the new person left, a paid subscription started) nothing changes.
 */
export async function respondToOffer(db: AppDb, workspaceId: string, userId: string, decision: "accept" | "decline", now = new Date()): Promise<RespondResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from workspaces where id = ${workspaceId} for update`);
    const [offer] = await tx
      .select({ id: t.id, fromUserId: t.fromUserId })
      .from(t)
      .where(and(eq(t.workspaceId, workspaceId), eq(t.toUserId, userId), eq(t.status, "pending"), gt(t.expiresAt, now)))
      .limit(1);
    if (!offer) return { ok: false as const, reason: "invalid" as const };
    const [ws] = await tx.select({ name: w.name, ownerUserId: w.ownerUserId }).from(w).where(eq(w.id, workspaceId)).limit(1);
    const [from] = await tx.select({ name: u.name }).from(u).where(eq(u.id, offer.fromUserId)).limit(1);
    const [to] = await tx.select({ name: u.name }).from(u).where(eq(u.id, userId)).limit(1);
    const [fromMember] = await tx.select({ role: m.role }).from(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, offer.fromUserId))).limit(1);
    const [toMember] = await tx.select({ role: m.role }).from(m).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, userId))).limit(1);
    const names = { fromName: from?.name ?? "The owner", toName: to?.name ?? "You", workspaceName: ws?.name ?? "the workspace" };

    if (decision === "decline") {
      await tx.update(t).set({ status: "declined", resolvedAt: now }).where(eq(t.id, offer.id));
      return { ok: true as const, decision, ...names };
    }
    // Still true? The old owner must still be the owner (in both places) and the new person still a member.
    if (!ws || ws.ownerUserId !== offer.fromUserId || fromMember?.role !== "owner" || !toMember) {
      await tx.update(t).set({ status: "cancelled", resolvedAt: now }).where(eq(t.id, offer.id));
      return { ok: false as const, reason: "invalid" as const };
    }
    if (await subscriptionBlocks(tx, workspaceId)) return { ok: false as const, reason: "subscription" as const };

    await tx.update(w).set({ ownerUserId: userId }).where(eq(w.id, workspaceId));
    await tx.update(m).set({ role: "owner" }).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, userId)));
    await tx.update(m).set({ role: "admin" }).where(and(eq(m.workspaceId, workspaceId), eq(m.userId, offer.fromUserId)));
    // These belong to the previous owner's own accounts and addresses.
    await tx.delete(gw).where(eq(gw.workspaceId, workspaceId));
    await tx.delete(dg).where(eq(dg.workspaceId, workspaceId));
    await tx.update(t).set({ status: "accepted", resolvedAt: now }).where(eq(t.id, offer.id));
    return { ok: true as const, decision, ...names };
  });
}

