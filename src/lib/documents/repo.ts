import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { todayIst } from "@/lib/dates";
import { schema, type AppDb } from "@/db";
import { documentTypes, type DocumentType, type StoredStatus } from "@/db/schema/documents";
import { documentsThisMonth, planOf } from "@/lib/billing/repo";
import { reconcileInvoice } from "@/lib/payments/settle";
import { NumberSeriesFullError, ensureNumber, nextNumber, numberedOnIssue } from "./numbers";
import { isStatusFor } from "./status";
import { clientExists } from "@/lib/clients/repo";
import { getEinvoiceRecord } from "@/lib/einvoice/record";
import { editLockedReason, issueProblem } from "./guards";
import type { PreparedDocument } from "./prepare";

const { documents: t } = schema;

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
  /** Invoices: the value of issued credit notes against it. */
  creditedMinor: bigint;
  title: string;
  clientName: string;
  currency: string | null;
  totalMinor: bigint | null;
  updatedAt: Date;
}

export interface StoredDocument extends Omit<DocumentSummary, "validUntil" | "dueDate" | "paidMinor" | "creditedMinor"> {
  clientId: string | null;
  createdAt: Date;
  content: unknown;
}

// RULE: every query below filters by workspace_id. A document id alone is never enough.

type Reader = Pick<AppDb, "select">;
export type CreditProblem = "credit_invoice" | "credit_limit";
export type CurrencyProblem = "currency_locked";
/** The document has an IRN from the e-invoice portal, so it can no longer be edited. */
export type EinvoiceProblem = "einvoice_locked" | "edit_locked";

/** True when changing this document's currency would change the meaning of something already recorded against it. */
async function currencyInUse(tx: Reader, workspaceId: string, id: string, status: string): Promise<boolean> {
  if (status !== "draft") return true;
  const { payments, documentResponses, paymentClaims, gatewayPayments } = schema;
  const has = async (table: typeof payments | typeof documentResponses | typeof paymentClaims | typeof gatewayPayments) => {
    const [r] = await tx.select({ n: count() }).from(table).where(and(eq(table.workspaceId, workspaceId), eq(table.documentId, id)));
    return (r?.n ?? 0) > 0;
  };
  if ((await has(payments)) || (await has(documentResponses)) || (await has(paymentClaims)) || (await has(gatewayPayments))) return true;
  const [cn] = await tx
    .select({ n: count() })
    .from(t)
    .where(and(eq(t.workspaceId, workspaceId), eq(t.type, "credit_note"), sql`${t.content}->>'invoiceId' = ${id}`));
  return (cn?.n ?? 0) > 0;
}

async function hasPayments(tx: Reader, workspaceId: string, id: string): Promise<boolean> {
  const [r] = await tx.select({ n: count() }).from(schema.payments).where(and(eq(schema.payments.workspaceId, workspaceId), eq(schema.payments.documentId, id)));
  return (r?.n ?? 0) > 0;
}

/** The invoice a credit note points at (from its saved content), or null. */
const invoiceIdOf = (content: unknown): string | null => {
  const v = (content as { invoiceId?: unknown } | null)?.invoiceId;
  return typeof v === "string" ? v : null;
};

/**
 * A credit note must point at an invoice in THIS workspace, in the same currency, and the credit notes against
 * one invoice (not cancelled) must never add up to more than the invoice is for. `excludeId` is the note being edited.
 */
async function creditProblem(tx: Reader, workspaceId: string, doc: PreparedDocument, excludeId?: string): Promise<CreditProblem | null> {
  if (doc.type !== "credit_note") return null;
  const invoiceId = invoiceIdOf(doc.content);
  if (!invoiceId) return "credit_invoice";
  const [inv] = await tx
    .select({ totalMinor: t.totalMinor, currency: t.currency, status: t.status })
    .from(t)
    .where(and(eq(t.id, invoiceId), eq(t.workspaceId, workspaceId), eq(t.type, "invoice")))
    .limit(1);
  // A credit note adjusts an ISSUED invoice: a draft has no number yet and has not been sent to anyone.
  if (!inv || inv.status === "draft" || inv.totalMinor === null || inv.currency !== doc.currency) return "credit_invoice";
  const [{ others }] = await tx
    .select({ others: sql<string>`coalesce(sum(${t.totalMinor}), 0)` })
    .from(t)
    .where(
      and(
        eq(t.workspaceId, workspaceId),
        eq(t.type, "credit_note"),
        sql`${t.status} <> 'void'`,
        sql`${t.content}->>'invoiceId' = ${invoiceId}`,
        excludeId ? sql`${t.id} <> ${excludeId}` : undefined,
      ),
    );
  return BigInt(others) + (doc.totalMinor ?? 0n) > inv.totalMinor ? "credit_limit" : null;
}

export async function createDocument(
  db: AppDb,
  workspaceId: string,
  userId: string,
  doc: PreparedDocument,
): Promise<{ ok: true; id: string; number: string | null } | { ok: false; reason: "limit" | "plan" | "client" | "series_full" | CreditProblem }> {
  // A client id from the browser is only accepted if that client is in THIS workspace.
  if (doc.clientId && !(await clientExists(db, workspaceId, doc.clientId))) return { ok: false, reason: "client" };
  const [{ n }] = await db.select({ n: count() }).from(t).where(eq(t.workspaceId, workspaceId));
  if (n >= MAX_DOCUMENTS_PER_WORKSPACE) return { ok: false, reason: "limit" };
  // The plan's monthly allowance of new documents (Free). Checked on the server, so it cannot be skipped from the browser.
  const plan = await planOf(db, workspaceId);
  if (plan.limits.documentsPerMonth !== null && (await documentsThisMonth(db, workspaceId, todayIst())) >= plan.limits.documentsPerMonth) {
    return { ok: false, reason: "plan" };
  }
  // One transaction: the number is only consumed if the document is really saved.
  try {
    return await db.transaction(async (tx) => {
      const problem = await creditProblem(tx, workspaceId, doc);
      if (problem) return { ok: false as const, reason: problem };
      // Invoices and credit notes are numbered when issued (see ensureNumber), so a discarded draft leaves no gap.
      const number = numberedOnIssue(doc.type) ? null : await nextNumber(tx, workspaceId, doc.type);
      const [row] = await tx
        .insert(t)
        .values({ workspaceId, createdByUserId: userId, number, ...doc })
        .returning({ id: t.id });
      return { ok: true as const, id: row.id, number };
    });
  } catch (e) {
    // The whole transaction was rolled back, so no number was used up.
    if (e instanceof NumberSeriesFullError) return { ok: false, reason: "series_full" };
    throw e;
  }
}

/** "not_found": no such document in this workspace (or another type). "client": the client is not in this workspace. */
export async function updateDocument(
  db: AppDb,
  workspaceId: string,
  id: string,
  doc: PreparedDocument,
): Promise<"ok" | "not_found" | "client" | "series_full" | CreditProblem | CurrencyProblem | EinvoiceProblem> {
  if (doc.clientId && !(await clientExists(db, workspaceId, doc.clientId))) return "client";
  try {
    return await updateInTransaction(db, workspaceId, id, doc);
  } catch (e) {
    if (e instanceof NumberSeriesFullError) return "series_full";
    throw e;
  }
}

async function updateInTransaction(db: AppDb, workspaceId: string, id: string, doc: PreparedDocument): Promise<"ok" | "not_found" | "client" | CreditProblem | CurrencyProblem | EinvoiceProblem> {
  return db.transaction(async (tx) => {
    const where = and(eq(t.id, id), eq(t.workspaceId, workspaceId), eq(t.type, doc.type));
    const [existing] = await tx.select({ number: t.number, content: t.content, currency: t.currency, status: t.status }).from(t).where(where).limit(1);
    if (!existing) return "not_found" as const;
    // Once the e-invoice portal has given an IRN the portal's copy must keep matching ours.
    if (await getEinvoiceRecord(tx, workspaceId, id)) return "einvoice_locked" as const;
    // The currency can only change while nothing depends on it: the document is still a draft with no payments,
    // payment notices, client reply or credit note. Otherwise those amounts would silently change meaning.
    if (existing.currency && doc.currency && existing.currency !== doc.currency && (await currencyInUse(tx, workspaceId, id, existing.status))) return "currency_locked" as const;
    // An answered quotation, or a paid / cancelled / part-paid invoice, is a record: its content no longer changes.
    if (editLockedReason(doc.type, existing.status, doc.type === "invoice" && (await hasPayments(tx, workspaceId, id)))) return "edit_locked" as const;
    // A credit note stays attached to the invoice it was written for.
    if (doc.type === "credit_note" && invoiceIdOf(existing.content) !== invoiceIdOf(doc.content)) return "credit_invoice" as const;
    const problem = await creditProblem(tx, workspaceId, doc, id);
    if (problem) return problem;
    // Documents saved before numbering existed get their number the next time they are saved.
    // Quotations get their number on first save. Invoices and credit notes only once issued: a draft stays unnumbered, and an
    // issued one that somehow has no number (very old data) gets it now.
    const number = existing.number ?? (!numberedOnIssue(doc.type) || existing.status !== "draft" ? await nextNumber(tx, workspaceId, doc.type) : null);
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
    // An issued credit note whose amount changed changes what the invoice owes.
    if (doc.type === "credit_note") await reconcileInvoice(tx, workspaceId, invoiceIdOf(doc.content)!);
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
  // Issued credit notes against an invoice (alias cn so it is not confused with the outer documents row).
  creditedMinor: sql<bigint>`(select coalesce(sum(cn.total_minor), 0) from documents cn where cn.type = 'credit_note' and cn.status = 'sent' and cn.workspace_id = documents.workspace_id and cn.content->>'invoiceId' = documents.id::text)`.mapWith((v) => BigInt(v ?? 0)),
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

export type StatusResult = "ok" | "not_found" | "series_full" | "einvoice_registered" | { incomplete: string };

/**
 * Changes the status, and says why when it cannot. The document's number and content are untouched, except that an invoice or
 * credit note that is being ISSUED (marked Sent or Paid) is given its number first, in the same transaction, so either both
 * happen or neither (see `ensureNumber`). "not_found": the document is not in this workspace, or the status does not fit its kind
 * (a quotation cannot be "paid", an invoice cannot be "accepted"). "series_full": no legal number is left in the financial-year series.
 */
export async function changeDocumentStatus(db: AppDb, workspaceId: string, id: string, status: StoredStatus): Promise<StatusResult> {
  const types = documentTypes.filter((type) => isStatusFor(type, status));
  try {
    return await db.transaction(async (tx) => {
      // A document with a live IRN cannot be cancelled until the IRN is cancelled on the portal and recorded here.
      if (status === "void") {
        const rec = await getEinvoiceRecord(tx, workspaceId, id);
        if (rec && rec.status === "registered") return "einvoice_registered" as const;
      }
      if (status === "sent" || status === "paid") {
        const [exists] = await tx.select({ id: t.id }).from(t).where(and(eq(t.id, id), eq(t.workspaceId, workspaceId), inArray(t.type, types))).limit(1);
        if (!exists) return "not_found" as const;
        // Only complete documents can be issued: a client name, a quantity on every line and a total above zero.
        const [doc] = await tx.select({ type: t.type, content: t.content, totalMinor: t.totalMinor }).from(t).where(eq(t.id, id)).limit(1);
        const why = doc ? issueProblem(doc.type, doc.content, doc.totalMinor) : null;
        if (why) return { incomplete: why };
        await ensureNumber(tx, workspaceId, id);
      }
      const rows = await tx
        .update(t)
        .set({ status, statusChangedAt: new Date() })
        .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId), inArray(t.type, types)))
        .returning({ type: t.type, content: t.content });
      if (rows.length === 0) return "not_found" as const;
      // Issuing or cancelling a credit note changes what its invoice owes.
      const invoiceId = rows[0].type === "credit_note" ? invoiceIdOf(rows[0].content) : null;
      if (invoiceId) await reconcileInvoice(tx, workspaceId, invoiceId);
      return "ok" as const;
    });
  } catch (e) {
    if (e instanceof NumberSeriesFullError) return "series_full";
    throw e;
  }
}

/** True when the status was changed. Use `changeDocumentStatus` when the reason for a failure matters. */
export async function setDocumentStatus(db: AppDb, workspaceId: string, id: string, status: StoredStatus): Promise<boolean> {
  return (await changeDocumentStatus(db, workspaceId, id, status)) === "ok";
}

export type DeleteResult = "ok" | "not_found" | "numbered";

/**
 * Deletes a document. An invoice or credit note that has a number is never deleted: it is part of a series GST expects to be
 * consecutive, so it is Cancelled instead (the number stays and shows as cancelled). Drafts without a number, quotations and
 * proposals can always be deleted.
 */
export async function removeDocument(db: AppDb, workspaceId: string, id: string): Promise<DeleteResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ type: t.type, number: t.number }).from(t).where(and(eq(t.id, id), eq(t.workspaceId, workspaceId))).for("update").limit(1);
    if (!row) return "not_found" as const;
    if (numberedOnIssue(row.type) && row.number) return "numbered" as const;
    const rows = await tx
      .delete(t)
      .where(and(eq(t.id, id), eq(t.workspaceId, workspaceId)))
      .returning({ type: t.type, content: t.content });
    if (rows.length === 0) return "not_found" as const;
    const invoiceId = rows[0].type === "credit_note" ? invoiceIdOf(rows[0].content) : null;
    if (invoiceId) await reconcileInvoice(tx, workspaceId, invoiceId);
    return "ok" as const;
  });
}

/** True when the document was deleted. Use `removeDocument` when the reason for a refusal matters. */
export async function deleteDocument(db: AppDb, workspaceId: string, id: string): Promise<boolean> {
  return (await removeDocument(db, workspaceId, id)) === "ok";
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
      unpaidInr: sql<string | null>`sum(${t.totalMinor} - (select coalesce(sum(payments.amount_minor), 0) from payments where payments.document_id = documents.id) - (select coalesce(sum(cn.total_minor), 0) from documents cn where cn.type = 'credit_note' and cn.status = 'sent' and cn.workspace_id = documents.workspace_id and cn.content->>'invoiceId' = documents.id::text)) filter (where ${t.type} = 'invoice' and ${t.status} = 'sent' and ${t.currency} = 'INR')`,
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
