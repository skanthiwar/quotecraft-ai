import { and, count, desc, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { DocumentType } from "@/db/schema/documents";
import { clientExists } from "@/lib/clients/repo";
import type { PreparedDocument } from "./prepare";

const { documents: t } = schema;

/** Safety cap per workspace. Real plan limits arrive with billing and are enforced here, on the server. */
export const MAX_DOCUMENTS_PER_WORKSPACE = 500;

export interface DocumentSummary {
  id: string;
  type: DocumentType;
  title: string;
  clientName: string;
  currency: string | null;
  totalMinor: bigint | null;
  updatedAt: Date;
}

export interface StoredDocument extends DocumentSummary {
  clientId: string | null;
  content: unknown;
}

// RULE: every query below filters by workspace_id. A document id alone is never enough.

export async function createDocument(
  db: AppDb,
  workspaceId: string,
  userId: string,
  doc: PreparedDocument,
): Promise<{ ok: true; id: string } | { ok: false; reason: "limit" | "client" }> {
  // A client id from the browser is only accepted if that client is in THIS workspace.
  if (doc.clientId && !(await clientExists(db, workspaceId, doc.clientId))) return { ok: false, reason: "client" };
  const [{ n }] = await db.select({ n: count() }).from(t).where(eq(t.workspaceId, workspaceId));
  if (n >= MAX_DOCUMENTS_PER_WORKSPACE) return { ok: false, reason: "limit" };
  const [row] = await db
    .insert(t)
    .values({ workspaceId, createdByUserId: userId, ...doc })
    .returning({ id: t.id });
  return { ok: true, id: row.id };
}

/** "not_found": no such document in this workspace (or another type). "client": the client is not in this workspace. */
export async function updateDocument(
  db: AppDb,
  workspaceId: string,
  id: string,
  doc: PreparedDocument,
): Promise<"ok" | "not_found" | "client"> {
  if (doc.clientId && !(await clientExists(db, workspaceId, doc.clientId))) return "client";
  const rows = await db
    .update(t)
    .set({
      title: doc.title,
      clientName: doc.clientName,
      clientId: doc.clientId,
      currency: doc.currency,
      totalMinor: doc.totalMinor,
      content: doc.content,
      updatedAt: new Date(),
    })
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId), eq(t.type, doc.type)))
    .returning({ id: t.id });
  return rows.length > 0 ? "ok" : "not_found";
}

export async function getDocument(
  db: AppDb,
  workspaceId: string,
  id: string,
  type: DocumentType,
): Promise<StoredDocument | null> {
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId), eq(t.type, type)))
    .limit(1);
  return row ?? null;
}

const summaryColumns = {
  id: t.id,
  type: t.type,
  title: t.title,
  clientName: t.clientName,
  currency: t.currency,
  totalMinor: t.totalMinor,
  updatedAt: t.updatedAt,
};

export async function listDocuments(
  db: AppDb,
  workspaceId: string,
  type: DocumentType | null,
  limit = 100,
): Promise<DocumentSummary[]> {
  return db
    .select(summaryColumns)
    .from(t)
    .where(type ? and(eq(t.workspaceId, workspaceId), eq(t.type, type)) : eq(t.workspaceId, workspaceId))
    .orderBy(desc(t.updatedAt))
    .limit(limit);
}

/** The documents written for one client, newest first. */
export async function listDocumentsForClient(db: AppDb, workspaceId: string, clientId: string): Promise<DocumentSummary[]> {
  return db
    .select(summaryColumns)
    .from(t)
    .where(and(eq(t.workspaceId, workspaceId), eq(t.clientId, clientId)))
    .orderBy(desc(t.updatedAt))
    .limit(100);
}

export async function deleteDocument(db: AppDb, workspaceId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(t)
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId)))
    .returning({ id: t.id });
  return rows.length > 0;
}

export interface DashboardStats {
  quotations: number;
  proposals: number;
  clients: number;
  /** Sum of INR quotations only: other currencies cannot be added to rupees. */
  quotedInrMinor: bigint;
  hasNonInr: boolean;
}

export async function getDashboardStats(db: AppDb, workspaceId: string): Promise<DashboardStats> {
  const [row] = await db
    .select({
      quotations: sql<number>`count(*) filter (where ${t.type} = 'quotation')::int`,
      proposals: sql<number>`count(*) filter (where ${t.type} = 'proposal')::int`,
      inr: sql<string | null>`sum(${t.totalMinor}) filter (where ${t.type} = 'quotation' and ${t.currency} = 'INR')`,
      other: sql<number>`count(*) filter (where ${t.type} = 'quotation' and ${t.currency} <> 'INR')::int`,
    })
    .from(t)
    .where(eq(t.workspaceId, workspaceId));
  const [c] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.clients)
    .where(eq(schema.clients.workspaceId, workspaceId));
  return {
    clients: c.n,
    quotations: row.quotations,
    proposals: row.proposals,
    quotedInrMinor: BigInt(row.inr ?? "0"),
    hasNonInr: row.other > 0,
  };
}
