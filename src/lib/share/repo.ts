import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { DocumentType, StoredStatus } from "@/db/schema/documents";

const { shareLinks: s, documents: d } = schema;

/** Documents a client can be sent a link to. */
export const SHAREABLE_TYPES = ["quotation", "invoice", "credit_note", "proposal"] as const satisfies readonly DocumentType[];
export type ShareableType = (typeof SHAREABLE_TYPES)[number];
export const isShareable = (t: string): t is ShareableType => (SHAREABLE_TYPES as readonly string[]).includes(t);

/** A visit counts as a new view only when the last one was at least this long ago, so a refresh does not inflate the count. */
export const VIEW_GAP_MINUTES = 30;

/** 32 random bytes as 43 URL-safe characters. */
export const newToken = () => randomBytes(32).toString("base64url");
export const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export interface ShareState {
  active: boolean;
  token: string;
  viewCount: number;
  firstViewedAt: Date | null;
  lastViewedAt: Date | null;
}

/** The link for one document, or null when none was ever made. RULE: workspace-scoped like every query. */
export async function getShare(db: AppDb, workspaceId: string, documentId: string): Promise<ShareState | null> {
  const [row] = await db
    .select({ active: s.active, token: s.token, viewCount: s.viewCount, firstViewedAt: s.firstViewedAt, lastViewedAt: s.lastViewedAt })
    .from(s)
    .where(and(eq(s.workspaceId, workspaceId), eq(s.documentId, documentId)))
    .limit(1);
  return row ?? null;
}

export type CreateResult = { ok: true; share: ShareState } | { ok: false; reason: "not_found" | "not_shareable" | "draft" | "void" };

/**
 * Makes the link for a document, or replaces it with a fresh one (the old address stops working immediately and
 * the view counts start again). Not offered for drafts or cancelled documents: a client should only ever be sent
 * something that has been issued.
 */
export async function createOrRotateShare(db: AppDb, workspaceId: string, documentId: string): Promise<CreateResult> {
  const [doc] = await db
    .select({ type: d.type, status: d.status })
    .from(d)
    .where(and(eq(d.id, documentId), eq(d.workspaceId, workspaceId)))
    .limit(1);
  if (!doc) return { ok: false, reason: "not_found" };
  if (!isShareable(doc.type)) return { ok: false, reason: "not_shareable" };
  if (doc.status === "draft") return { ok: false, reason: "draft" };
  if (doc.status === "void") return { ok: false, reason: "void" };

  const token = newToken();
  const [row] = await db
    .insert(s)
    .values({ workspaceId, documentId, token })
    .onConflictDoUpdate({
      target: s.documentId,
      set: { token, active: true, viewCount: 0, firstViewedAt: null, lastViewedAt: null, createdAt: sql`now()` },
    })
    .returning({ active: s.active, token: s.token, viewCount: s.viewCount, firstViewedAt: s.firstViewedAt, lastViewedAt: s.lastViewedAt });
  return { ok: true, share: row };
}

/** Turns the link off. The address stops working at once; the view counts are kept. False if there was no link. */
export async function revokeShare(db: AppDb, workspaceId: string, documentId: string): Promise<boolean> {
  const rows = await db.update(s).set({ active: false }).where(and(eq(s.workspaceId, workspaceId), eq(s.documentId, documentId))).returning({ id: s.id });
  return rows.length > 0;
}

export interface SharedDocument {
  linkId: string;
  workspaceId: string;
  document: { id: string; type: ShareableType; number: string | null; status: StoredStatus; title: string; clientId: string | null; clientName: string; currency: string | null; totalMinor: bigint | null; content: unknown; createdAt: Date; updatedAt: Date };
}

/**
 * The document behind a public link, or null when the token is unknown, turned off, or points at a document that is
 * now a draft or cancelled. The token is the ONLY thing the caller proves, so nothing else is trusted or returned
 * (no other documents, no client list).
 */
export async function findByToken(db: AppDb, token: string): Promise<SharedDocument | null> {
  if (!TOKEN_FORMAT.test(token)) return null;
  const [row] = await db
    .select({
      linkId: s.id,
      workspaceId: s.workspaceId,
      id: d.id, type: d.type, number: d.number, status: d.status, title: d.title, clientId: d.clientId, clientName: d.clientName,
      currency: d.currency, totalMinor: d.totalMinor, content: d.content, createdAt: d.createdAt, updatedAt: d.updatedAt,
    })
    .from(s)
    .innerJoin(d, and(eq(d.id, s.documentId), eq(d.workspaceId, s.workspaceId)))
    .where(and(eq(s.token, token), eq(s.active, true)))
    .limit(1);
  if (!row || !isShareable(row.type) || row.status === "draft" || row.status === "void") return null;
  const { linkId, workspaceId, ...document } = row;
  return { linkId, workspaceId, document: { ...document, type: row.type } };
}

/**
 * Counts one real view. Called by the opened page itself (never when a link is merely fetched), and never for the
 * owner's own visit (the caller passes `ownWorkspace` when the visitor is signed in to the same workspace).
 * A visit within VIEW_GAP_MINUTES of the last one only refreshes "last viewed". One statement, so two tabs opening
 * at once cannot both count.
 */
export async function recordView(db: AppDb, token: string, ownWorkspaceId: string | null): Promise<"counted" | "ignored"> {
  if (!TOKEN_FORMAT.test(token)) return "ignored";
  const gap = sql`now() - make_interval(mins => ${VIEW_GAP_MINUTES})`;
  const rows = await db
    .update(s)
    .set({
      viewCount: sql`case when ${s.lastViewedAt} is null or ${s.lastViewedAt} <= ${gap} then ${s.viewCount} + 1 else ${s.viewCount} end`,
      firstViewedAt: sql`coalesce(${s.firstViewedAt}, now())`,
      lastViewedAt: sql`now()`,
    })
    .where(and(eq(s.token, token), eq(s.active, true), ownWorkspaceId ? sql`${s.workspaceId} <> ${ownWorkspaceId}` : undefined))
    .returning({ id: s.id });
  return rows.length ? "counted" : "ignored";
}

/**
 * The document's share link token for the client portal: uses the link that is already there (never replaces it, so addresses
 * already sent keep working) or makes one if there is none yet. Returns null when the owner turned that link OFF on purpose
 * (the portal respects that), or the document is missing, not shareable, a draft or cancelled.
 */
export async function ensureShare(db: AppDb, workspaceId: string, documentId: string): Promise<string | null> {
  const [doc] = await db.select({ type: d.type, status: d.status }).from(d).where(and(eq(d.id, documentId), eq(d.workspaceId, workspaceId))).limit(1);
  if (!doc || !isShareable(doc.type) || doc.type === "proposal" || doc.status === "draft" || doc.status === "void") return null;
  await db.insert(s).values({ workspaceId, documentId, token: newToken() }).onConflictDoNothing({ target: s.documentId });
  const [row] = await db.select({ token: s.token, active: s.active }).from(s).where(and(eq(s.workspaceId, workspaceId), eq(s.documentId, documentId))).limit(1);
  return row?.active ? row.token : null;
}
