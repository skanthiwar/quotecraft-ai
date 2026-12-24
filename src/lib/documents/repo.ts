import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { todayIst, yearOf } from "@/lib/dates";
import { schema, type AppDb } from "@/db";
import { documentTypes, type CounterType, type DocumentType, type StoredStatus } from "@/db/schema/documents";
import { isStatusFor } from "./status";
import { clientExists } from "@/lib/clients/repo";
import type { PreparedDocument } from "./prepare";

const { documents: t, documentCounters: counters } = schema;

const NUMBER_PREFIX: Partial<Record<CounterType, string>> = { quotation: "QT", invoice: "INV", receipt: "RCT" };

/**
 * Hands out the next number for this workspace/type/year, e.g. QT-2026-0007.
 * The upsert increments atomically; call it inside the saving transaction.
 * Numbers are never reused, so deleting a document leaves a gap (normal for numbered documents).
 */
export async function nextNumber(tx: Pick<AppDb, "insert">, workspaceId: string, type: CounterType): Promise<string | null> {
  const prefix = NUMBER_PREFIX[type];
  if (!prefix) return null; // proposals are not numbered
  const year = yearOf(todayIst());
  const [row] = await tx
    .insert(counters)
    .values({ workspaceId, type, year, last: 1 })
    .onConflictDoUpdate({ target: [counters.workspaceId, counters.type, counters.year], set: { last: sql`${counters.last} + 1` } })
    .returning({ last: counters.last });
  return `${prefix}-${year}-${String(row.last).padStart(4, "0")}`;
}

/** Safety cap per workspace. Real plan limits arrive with billing and are enforced here, on the server. */
export const MAX_DOCUMENTS_PER_WORKSPACE = 500;

export interface DocumentSummary {
  id: string;
  type: DocumentType;
  number: string | null;
  status: StoredStatus;
  /** Quotations only: the valid-until date (YYYY-MM-DD) from the content, or null when there is no expiry. */
  validUntil: string | null;
  /** Invoices only: the due date (YYYY-MM-DD), or null when none was set. */
  dueDate: string | null;
  /** Invoices: money received so far (0 for everything else). */
  paidMinor: bigint;
  title: string;
  clientName: string;
  currency: string | null;
  totalMinor: bigint | null;
  updatedAt: Date;
}

export interface StoredDocument extends Omit<DocumentSummary, "validUntil" | "dueDate" | "paidMinor"> {
  clientId: string | null;
  createdAt: Date;
  content: unknown;
}

// RULE: every query below filters by workspace_id. A document id alone is never enough.

export async function createDocument(
  db: AppDb,
  workspaceId: string,
  userId: string,
  doc: PreparedDocument,
): Promise<{ ok: true; id: string; number: string | null } | { ok: false; reason: "limit" | "client" }> {
  // A client id from the browser is only accepted if that client is in THIS workspace.
  if (doc.clientId && !(await clientExists(db, workspaceId, doc.clientId))) return { ok: false, reason: "client" };
  const [{ n }] = await db.select({ n: count() }).from(t).where(eq(t.workspaceId, workspaceId));
  if (n >= MAX_DOCUMENTS_PER_WORKSPACE) return { ok: false, reason: "limit" };
  // One transaction: the number is only consumed if the document is really saved.
  return db.transaction(async (tx) => {
    const number = await nextNumber(tx, workspaceId, doc.type);
    const [row] = await tx
      .insert(t)
      .values({ workspaceId, createdByUserId: userId, number, ...doc })
      .returning({ id: t.id });
    return { ok: true as const, id: row.id, number };
  });
}

/** "not_found": no such document in this workspace (or another type). "client": the client is not in this workspace. */
export async function updateDocument(
  db: AppDb,
  workspaceId: string,
  id: string,
  doc: PreparedDocument,
): Promise<"ok" | "not_found" | "client"> {
  if (doc.clientId && !(await clientExists(db, workspaceId, doc.clientId))) return "client";
  return db.transaction(async (tx) => {
    const where = and(eq(t.id, id), eq(t.workspaceId, workspaceId), eq(t.type, doc.type));
    const [existing] = await tx.select({ number: t.number }).from(t).where(where).limit(1);
    if (!existing) return "not_found" as const;
    // Documents saved before numbering existed get their number the next time they are saved.
    const number = existing.number ?? (await nextNumber(tx, workspaceId, doc.type));
    await tx
      .update(t)
      .set({
        number,
        title: doc.title,
        clientName: doc.clientName,
        clientId: doc.clientId,
        currency: doc.currency,
        totalMinor: doc.totalMinor,
        content: doc.content,
        updatedAt: new Date(),
      })
      .where(where);
    return "ok" as const;
  });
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

export const summaryColumns = {
  id: t.id,
  type: t.type,
  number: t.number,
  status: t.status,
  validUntil: sql<string | null>`${t.content}->>'validUntil'`,
  dueDate: sql<string | null>`${t.content}->>'dueDate'`,
  // Explicit table names: Drizzle drops them inside single-table subqueries.
  paidMinor: sql<bigint>`(select coalesce(sum(payments.amount_minor), 0) from payments where payments.document_id = documents.id)`.mapWith((v) => BigInt(v ?? 0)),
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
  status: StoredStatus | null = null,
): Promise<DocumentSummary[]> {
  return db
    .select(summaryColumns)
    .from(t)
    .where(
      and(
        eq(t.workspaceId, workspaceId),
        type ? eq(t.type, type) : undefined,
        status ? eq(t.status, status) : undefined,
      ),
    )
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

/**
 * Changes only the status. Content, number and updated-at are untouched. False if the document is not in
 * this workspace, or the status does not fit its kind (a quotation cannot be "paid", an invoice cannot be "accepted").
 */
export async function setDocumentStatus(db: AppDb, workspaceId: string, id: string, status: StoredStatus): Promise<boolean> {
  const types = documentTypes.filter((type) => isStatusFor(type, status));
  const rows = await db
    .update(t)
    .set({ status, statusChangedAt: new Date() })
    .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId), inArray(t.type, types)))
    .returning({ id: t.id });
  return rows.length > 0;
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
  /** Sent, waiting for an answer. Counts are all documents; values are INR quotations only. */
  sent: number;
  sentInrMinor: bigint;
  accepted: number;
  acceptedInrMinor: bigint;
  rejected: number;
  invoices: number;
  /** Invoices sent and not yet paid (INR only for the value). Overdue ones are included: they are still unpaid. */
  unpaid: number;
  unpaidInrMinor: bigint;
  paid: number;
  paidInrMinor: bigint;
  /** Of the unpaid ones, how many are past their due date. */
  overdue: number;
}

export interface DashboardOptions {
  /** Today (YYYY-MM-DD in India), to decide which unpaid invoices are overdue. */
  today: string;
}

export async function getDashboardStats(db: AppDb, workspaceId: string, { today }: DashboardOptions = { today: todayIst() }): Promise<DashboardStats> {
  const [row] = await db
    .select({
      quotations: sql<number>`count(*) filter (where ${t.type} = 'quotation')::int`,
      proposals: sql<number>`count(*) filter (where ${t.type} = 'proposal')::int`,
      inr: sql<string | null>`sum(${t.totalMinor}) filter (where ${t.type} = 'quotation' and ${t.currency} = 'INR')`,
      other: sql<number>`count(*) filter (where ${t.type} = 'quotation' and ${t.currency} <> 'INR')::int`,
      sent: sql<number>`count(*) filter (where ${t.status} = 'sent' and ${t.type} <> 'invoice')::int`,
      sentInr: sql<string | null>`sum(${t.totalMinor}) filter (where ${t.status} = 'sent' and ${t.type} = 'quotation' and ${t.currency} = 'INR')`,
      accepted: sql<number>`count(*) filter (where ${t.status} = 'accepted')::int`,
      acceptedInr: sql<string | null>`sum(${t.totalMinor}) filter (where ${t.status} = 'accepted' and ${t.type} = 'quotation' and ${t.currency} = 'INR')`,
      rejected: sql<number>`count(*) filter (where ${t.status} = 'rejected')::int`,
      invoices: sql<number>`count(*) filter (where ${t.type} = 'invoice')::int`,
      unpaid: sql<number>`count(*) filter (where ${t.type} = 'invoice' and ${t.status} = 'sent')::int`,
      // Outstanding = total less what has been received so far.
      unpaidInr: sql<string | null>`sum(${t.totalMinor} - (select coalesce(sum(payments.amount_minor), 0) from payments where payments.document_id = documents.id)) filter (where ${t.type} = 'invoice' and ${t.status} = 'sent' and ${t.currency} = 'INR')`,
      paid: sql<number>`count(*) filter (where ${t.type} = 'invoice' and ${t.status} = 'paid')::int`,
      paidInr: sql<string | null>`sum(${t.totalMinor}) filter (where ${t.type} = 'invoice' and ${t.status} = 'paid' and ${t.currency} = 'INR')`,
      overdue: sql<number>`count(*) filter (where ${t.type} = 'invoice' and ${t.status} = 'sent' and ${t.content}->>'dueDate' < ${today})::int`,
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
    sent: row.sent,
    sentInrMinor: BigInt(row.sentInr ?? "0"),
    accepted: row.accepted,
    acceptedInrMinor: BigInt(row.acceptedInr ?? "0"),
    rejected: row.rejected,
    invoices: row.invoices,
    unpaid: row.unpaid,
    unpaidInrMinor: BigInt(row.unpaidInr ?? "0"),
    paid: row.paid,
    paidInrMinor: BigInt(row.paidInr ?? "0"),
    overdue: row.overdue,
  };
}
