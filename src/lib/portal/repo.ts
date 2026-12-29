import { and, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { newToken, TOKEN_FORMAT, VIEW_GAP_MINUTES } from "@/lib/share/repo";

const { clientPortals: p, clients: c } = schema;

/** Most client portals one workspace can hold at once. It keeps a runaway script from filling the table. */
export const MAX_PORTALS = 100;

export interface PortalState {
  active: boolean;
  token: string;
  viewCount: number;
  firstViewedAt: Date | null;
  lastViewedAt: Date | null;
}

const columns = { active: p.active, token: p.token, viewCount: p.viewCount, firstViewedAt: p.firstViewedAt, lastViewedAt: p.lastViewedAt };

/** The portal for this client, or null when none was ever made. RULE: workspace-scoped like every query. */
export async function getPortal(db: AppDb, workspaceId: string, clientId: string): Promise<PortalState | null> {
  const [row] = await db.select(columns).from(p).where(and(eq(p.workspaceId, workspaceId), eq(p.clientId, clientId))).limit(1);
  return row ?? null;
}

export type PortalResult = { ok: true; portal: PortalState } | { ok: false; reason: "not_found" | "limit" };

/** Makes the portal link for a client, or replaces it with a fresh one (the old address stops working at once and the counts start again). */
export async function createOrRotatePortal(db: AppDb, workspaceId: string, clientId: string): Promise<PortalResult> {
  const [client] = await db.select({ id: c.id }).from(c).where(and(eq(c.id, clientId), eq(c.workspaceId, workspaceId))).limit(1);
  if (!client) return { ok: false, reason: "not_found" };
  if (!(await getPortal(db, workspaceId, clientId))) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(p).where(eq(p.workspaceId, workspaceId));
    if (n >= MAX_PORTALS) return { ok: false, reason: "limit" };
  }
  const [row] = await db
    .insert(p)
    .values({ workspaceId, clientId, token: newToken() })
    .onConflictDoUpdate({
      target: p.clientId,
      set: { token: newToken(), active: true, viewCount: 0, firstViewedAt: null, lastViewedAt: null, createdAt: sql`now()` },
    })
    .returning(columns);
  return { ok: true, portal: row };
}

/** Turns the link off. The address stops working at once; the counts are kept. False if there was no link. */
export async function revokePortal(db: AppDb, workspaceId: string, clientId: string): Promise<boolean> {
  const rows = await db.update(p).set({ active: false }).where(and(eq(p.workspaceId, workspaceId), eq(p.clientId, clientId))).returning({ id: p.id });
  return rows.length > 0;
}

export interface SharedPortal {
  workspaceId: string;
  clientId: string;
}

/** The portal behind a public link, or null when the token is unknown or turned off. The token is the ONLY thing the caller proves. */
export async function findPortalByToken(db: AppDb, token: string): Promise<SharedPortal | null> {
  if (!TOKEN_FORMAT.test(token)) return null;
  const [row] = await db.select({ workspaceId: p.workspaceId, clientId: p.clientId }).from(p).where(and(eq(p.token, token), eq(p.active, true))).limit(1);
  return row ?? null;
}

/** Counts one real view, exactly like a document link (not for the owner's own signed-in visit; within 30 minutes only refreshes "last viewed"). */
export async function recordPortalView(db: AppDb, token: string, ownWorkspaceId: string | null): Promise<"counted" | "ignored"> {
  if (!TOKEN_FORMAT.test(token)) return "ignored";
  const gap = sql`now() - make_interval(mins => ${VIEW_GAP_MINUTES})`;
  const rows = await db
    .update(p)
    .set({
      viewCount: sql`case when ${p.lastViewedAt} is null or ${p.lastViewedAt} <= ${gap} then ${p.viewCount} + 1 else ${p.viewCount} end`,
      firstViewedAt: sql`coalesce(${p.firstViewedAt}, now())`,
      lastViewedAt: sql`now()`,
    })
    .where(and(eq(p.token, token), eq(p.active, true), ownWorkspaceId ? sql`${p.workspaceId} <> ${ownWorkspaceId}` : undefined))
    .returning({ id: p.id });
  return rows.length ? "counted" : "ignored";
}
