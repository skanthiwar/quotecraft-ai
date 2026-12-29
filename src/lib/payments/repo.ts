import { and, asc, eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { PaymentMethod } from "@/db/schema/payments";
import { nextNumber } from "@/lib/documents/numbers";
import { owed, reconcileInvoice, settlementOf } from "./settle";

const { payments: p, documents: d } = schema;

export interface PaymentRow {
  id: string;
  receiptNumber: string;
  amountMinor: bigint;
  paidOn: string;
  method: PaymentMethod;
  note: string;
  createdAt: Date;
}

/** What is still owed after payments. Negative means the invoice was edited down below what was already received. */
export const balanceMinor = (total: bigint, paid: bigint) => total - paid;

/** Payments on one invoice, oldest first. RULE: workspace-scoped like every other query. */
export async function listPayments(db: AppDb, workspaceId: string, documentId: string): Promise<PaymentRow[]> {
  return db
    .select({ id: p.id, receiptNumber: p.receiptNumber, amountMinor: p.amountMinor, paidOn: p.paidOn, method: p.method, note: p.note, createdAt: p.createdAt })
    .from(p)
    .where(and(eq(p.workspaceId, workspaceId), eq(p.documentId, documentId)))
    .orderBy(asc(p.paidOn), asc(p.createdAt));
}

export const sumPayments = (rows: { amountMinor: bigint }[]) => rows.reduce((a, r) => a + r.amountMinor, 0n);

export type RecordResult =
  | { ok: true; id: string; receiptNumber: string; paidMinor: bigint; balanceMinor: bigint; status: string }
  | { ok: false; reason: "not_found" | "void" | "draft" | "too_much" | "no_total"; balanceMinor?: bigint };

/**
 * Records money received. One transaction: the invoice row is locked first, so two payments entered at
 * the same moment cannot together exceed the balance. A payment larger than the balance (total less what was
 * received and credited) is refused. The invoice's status is then brought up to date (Paid when settled).
 */
export async function recordPayment(
  db: AppDb,
  workspaceId: string,
  userId: string,
  input: { documentId: string; amountMinor: bigint; paidOn: string; method: PaymentMethod; note: string },
): Promise<RecordResult> {
  return db.transaction(async (tx) => {
    const [doc] = await tx
      .select({ status: d.status, totalMinor: d.totalMinor })
      .from(d)
      .where(and(eq(d.id, input.documentId), eq(d.workspaceId, workspaceId), eq(d.type, "invoice")))
      .for("update")
      .limit(1);
    if (!doc) return { ok: false, reason: "not_found" } as const;
    if (doc.status === "void") return { ok: false, reason: "void" } as const;
    // A draft has not been issued (no number, nothing sent to the client), so there is nothing to be paid yet.
    if (doc.status === "draft") return { ok: false, reason: "draft" } as const;
    if (doc.totalMinor === null) return { ok: false, reason: "no_total" } as const;

    const before = owed(doc.totalMinor, await settlementOf(tx, workspaceId, input.documentId));
    if (input.amountMinor > before) return { ok: false, reason: "too_much", balanceMinor: before < 0n ? 0n : before } as const;

    const receiptNumber = (await nextNumber(tx, workspaceId, "receipt"))!;
    const [row] = await tx
      .insert(p)
      .values({ workspaceId, documentId: input.documentId, receiptNumber, amountMinor: input.amountMinor, paidOn: input.paidOn, method: input.method, note: input.note, createdByUserId: userId })
      .returning({ id: p.id });

    await reconcileInvoice(tx, workspaceId, input.documentId);
    const after = await settlementOf(tx, workspaceId, input.documentId);
    const [now] = await tx.select({ status: d.status }).from(d).where(eq(d.id, input.documentId)).limit(1);
    return { ok: true, id: row.id, receiptNumber, paidMinor: after.received, balanceMinor: owed(doc.totalMinor, after), status: now.status } as const;
  });
}

/**
 * Removes a payment (entered by mistake). If that leaves the invoice not fully covered and it was marked Paid,
 * it goes back to Sent. The receipt number is not reused. False if it is not in this workspace.
 */
export async function deletePayment(db: AppDb, workspaceId: string, documentId: string, paymentId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [doc] = await tx
      .select({ id: d.id })
      .from(d)
      .where(and(eq(d.id, documentId), eq(d.workspaceId, workspaceId), eq(d.type, "invoice")))
      .for("update")
      .limit(1);
    if (!doc) return false;
    const gone = await tx
      .delete(p)
      .where(and(eq(p.id, paymentId), eq(p.workspaceId, workspaceId), eq(p.documentId, documentId)))
      .returning({ id: p.id });
    if (gone.length === 0) return false;
    await reconcileInvoice(tx, workspaceId, documentId);
    return true;
  });
}

export async function getPayment(db: AppDb, workspaceId: string, documentId: string, paymentId: string): Promise<PaymentRow | null> {
  const [row] = await db
    .select({ id: p.id, receiptNumber: p.receiptNumber, amountMinor: p.amountMinor, paidOn: p.paidOn, method: p.method, note: p.note, createdAt: p.createdAt })
    .from(p)
    .where(and(eq(p.id, paymentId), eq(p.workspaceId, workspaceId), eq(p.documentId, documentId)))
    .limit(1);
  return row ?? null;
}
