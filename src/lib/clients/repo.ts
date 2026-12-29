import { and, asc, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { ClientData } from "./validation";

const { clients: t } = schema;

/** Safety cap per workspace. Real plan limits arrive with billing and are enforced here, on the server. */
export const MAX_CLIENTS_PER_WORKSPACE = 500;

export interface ClientRecord extends ClientData {
  id: string;
  updatedAt: Date;
}
export interface ClientListItem extends ClientRecord {
  documentCount: number;
}

const columns = {
  id: t.id,
  name: t.name,
  email: t.email,
  phone: t.phone,
  gstin: t.gstin,
  address: t.address,
  city: t.city,
  state: t.state,
  pincode: t.pincode,
  notes: t.notes,
  currency: t.currency,
  updatedAt: t.updatedAt,
};

// RULE: every query below filters by workspace_id. A client id alone is never enough.

export async function listClients(db: AppDb, workspaceId: string): Promise<ClientListItem[]> {
  return db
    .select({
      ...columns,
      // Written with explicit table names on purpose: in a one-table query Drizzle omits them, which would
      // make `id` here mean the documents table's own id.
      documentCount: sql<number>`(select count(*)::int from documents dd where dd.client_id = clients.id and dd.workspace_id = clients.workspace_id)`,
    })
    .from(t)
    .where(eq(t.workspaceId, workspaceId))
    .orderBy(asc(sql`lower(${t.name})`));
}

/** Just id and name, for the "saved client" picker in the document screens. */
export async function listClientOptions(
  db: AppDb,
  workspaceId: string,
): Promise<{ id: string; name: string; gstin: string | null; currency: string | null }[]> {
  return db
    .select({ id: t.id, name: t.name, gstin: t.gstin, currency: t.currency })
    .from(t)
    .where(eq(t.workspaceId, workspaceId))
    .orderBy(asc(sql`lower(${t.name})`));
}

export async function getClient(db: AppDb, workspaceId: string, id: string): Promise<ClientRecord | null> {
  const [row] = await db
    .select(columns)
    .from(t)
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

export async function createClient(
  db: AppDb,
  workspaceId: string,
  data: ClientData,
): Promise<{ ok: true; id: string } | { ok: false; reason: "limit" }> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(t)
    .where(eq(t.workspaceId, workspaceId));
  if (n >= MAX_CLIENTS_PER_WORKSPACE) return { ok: false, reason: "limit" };
  const [row] = await db.insert(t).values({ workspaceId, ...data }).returning({ id: t.id });
  return { ok: true, id: row.id };
}

export async function updateClient(db: AppDb, workspaceId: string, id: string, data: ClientData): Promise<boolean> {
  const rows = await db
    .update(t)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId)))
    .returning({ id: t.id });
  return rows.length > 0;
}

/** Documents that used this client are kept (their client_id becomes empty, their saved client name stays). */
export async function deleteClient(db: AppDb, workspaceId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(t)
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId)))
    .returning({ id: t.id });
  return rows.length > 0;
}

export async function clientExists(db: AppDb, workspaceId: string, id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId)))
    .limit(1);
  return !!row;
}
