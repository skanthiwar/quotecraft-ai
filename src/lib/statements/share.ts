import { and, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { isValidIsoDate } from "@/lib/dates";
import { newToken, TOKEN_FORMAT, VIEW_GAP_MINUTES } from "@/lib/share/repo";
import { clientCurrencies } from "./statement";

const { statementShares: s, clients: c } = schema;

/** Most statement links one workspace can hold at once. It keeps a runaway script from filling the table. */
export const MAX_STATEMENT_LINKS = 100;

export interface StatementPeriod {
  clientId: string;
  currency: string;
  from: string;
  to: string;
}

export interface StatementShareState {
  active: boolean;
  token: string;
  viewCount: number;
  firstViewedAt: Date | null;
  lastViewedAt: Date | null;
}

const columns = { active: s.active, token: s.token, viewCount: s.viewCount, firstViewedAt: s.firstViewedAt, lastViewedAt: s.lastViewedAt };

/** The link for this client, currency and period, or null. RULE: workspace-scoped like every query. */
export async function getStatementShare(db: AppDb, workspaceId: string, p: StatementPeriod): Promise<StatementShareState | null> {
  const [row] = await db
    .select(columns)
    .from(s)
    .where(and(eq(s.workspaceId, workspaceId), eq(s.clientId, p.clientId), eq(s.currency, p.currency), eq(s.fromDate, p.from), eq(s.toDate, p.to)))
    .limit(1);
  return row ?? null;
}

export type StatementShareFailure = "not_found" | "no_invoices" | "bad_period" | "limit";
export type StatementShareResult = { ok: true; share: StatementShareState } | { ok: false; reason: StatementShareFailure };

/**
 * Makes the link for a client's statement, or replaces it with a fresh one (the old address stops working at once
 * and the counts start again). The client must be in THIS workspace and have been billed in that currency, and the
 * period must be a real range, so a link can never point at nothing or at another account's data.
 */
export async function createOrRotateStatementShare(db: AppDb, workspaceId: string, p: StatementPeriod): Promise<StatementShareResult> {
  if (!isValidIsoDate(p.from) || !isValidIsoDate(p.to) || p.from > p.to) return { ok: false, reason: "bad_period" };
  const [client] = await db.select({ id: c.id }).from(c).where(and(eq(c.id, p.clientId), eq(c.workspaceId, workspaceId))).limit(1);
  if (!client) return { ok: false, reason: "not_found" };
  if (!(await clientCurrencies(db, workspaceId, p.clientId)).includes(p.currency)) return { ok: false, reason: "no_invoices" };

  const existing = await getStatementShare(db, workspaceId, p);
  if (!existing) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s).where(eq(s.workspaceId, workspaceId));
    if (n >= MAX_STATEMENT_LINKS) return { ok: false, reason: "limit" };
  }
  const token = newToken();
  const [row] = await db
    .insert(s)
    .values({ workspaceId, clientId: p.clientId, currency: p.currency, fromDate: p.from, toDate: p.to, token })
    .onConflictDoUpdate({
      target: [s.clientId, s.currency, s.fromDate, s.toDate],
      set: { token, active: true, viewCount: 0, firstViewedAt: null, lastViewedAt: null, createdAt: sql`now()` },
    })
    .returning(columns);
  return { ok: true, share: row };
}

/** Turns the link off. The address stops working at once; the counts are kept. False if there was no link. */
export async function revokeStatementShare(db: AppDb, workspaceId: string, p: StatementPeriod): Promise<boolean> {
  const rows = await db
    .update(s)
    .set({ active: false })
    .where(and(eq(s.workspaceId, workspaceId), eq(s.clientId, p.clientId), eq(s.currency, p.currency), eq(s.fromDate, p.from), eq(s.toDate, p.to)))
    .returning({ id: s.id });
  return rows.length > 0;
}

export interface SharedStatement {
  linkId: string;
  workspaceId: string;
  clientId: string;
  currency: string;
  from: string;
  to: string;
}

/**
 * The statement behind a public link, or null when the token is unknown or turned off. The token is the ONLY thing
 * the caller proves, so nothing else is trusted or returned (no other clients, no other periods).
 */
export async function findStatementByToken(db: AppDb, token: string): Promise<SharedStatement | null> {
  if (!TOKEN_FORMAT.test(token)) return null;
  const [row] = await db
    .select({ linkId: s.id, workspaceId: s.workspaceId, clientId: s.clientId, currency: s.currency, from: s.fromDate, to: s.toDate })
    .from(s)
    .where(and(eq(s.token, token), eq(s.active, true)))
    .limit(1);
  return row ?? null;
}

/**
 * Counts one real view, exactly like a document link: called by the opened page itself, never for the owner's own
 * signed-in visit, and a visit within VIEW_GAP_MINUTES of the last one only refreshes "last viewed".
 */
export async function recordStatementView(db: AppDb, token: string, ownWorkspaceId: string | null): Promise<"counted" | "ignored"> {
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
