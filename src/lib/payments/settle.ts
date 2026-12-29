import { and, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";

const { documents: d, payments: p } = schema;

type Q = Pick<AppDb, "select" | "update">;

/** Money received on an invoice, and the value of ISSUED credit notes against it (drafts and cancelled ones do not count). */
export async function settlementOf(tx: Q, workspaceId: string, invoiceId: string): Promise<{ received: bigint; credited: bigint }> {
  const [{ received }] = await tx
    .select({ received: sql<string>`coalesce(sum(${p.amountMinor}), 0)` })
    .from(p)
    .where(and(eq(p.workspaceId, workspaceId), eq(p.documentId, invoiceId)));
  const [{ credited }] = await tx
    .select({ credited: sql<string>`coalesce(sum(${d.totalMinor}), 0)` })
    .from(d)
    .where(and(eq(d.workspaceId, workspaceId), eq(d.type, "credit_note"), eq(d.status, "sent"), sql`${d.content}->>'invoiceId' = ${invoiceId}`));
  return { received: BigInt(received), credited: BigInt(credited) };
}

/** What is still owed. Negative means more came in (or was credited) than the invoice is for. */
export const owed = (total: bigint, s: { received: bigint; credited: bigint }) => total - s.received - s.credited;

/**
 * Keeps an invoice's status in step with its payments and credit notes. Call it inside the transaction that
 * changed them, after the change.
 *  - Draft or Sent, and received + credited now cover the total: Paid if any money was received, otherwise
 *    (fully credited, nothing paid) Cancelled.
 *  - Paid, but received + credited no longer cover the total (a payment or credit note was removed): back to Sent.
 * A manual Cancelled is never undone here.
 */
export async function reconcileInvoice(tx: Q, workspaceId: string, invoiceId: string): Promise<"paid" | "sent" | "draft" | "void" | "unchanged"> {
  const [doc] = await tx
    .select({ status: d.status, totalMinor: d.totalMinor, number: d.number })
    .from(d)
    .where(and(eq(d.id, invoiceId), eq(d.workspaceId, workspaceId), eq(d.type, "invoice")))
    .for("update")
    .limit(1);
  if (!doc || doc.totalMinor === null || doc.totalMinor <= 0n) return "unchanged";
  // A draft that was never issued has no number: it is not moved to Paid or Cancelled behind the owner's back (that would
  // issue it without a number). Payments and credit notes are only accepted on issued invoices, so this is a safety net.
  if (doc.status === "draft" && !doc.number) return "unchanged";
  const s = await settlementOf(tx, workspaceId, invoiceId);
  const covered = s.received + s.credited >= doc.totalMinor;

  let next: "paid" | "sent" | null = null;
  if ((doc.status === "draft" || doc.status === "sent") && covered) next = s.received > 0n ? "paid" : null;
  if (doc.status === "paid" && !covered) next = "sent";
  if (!next) {
    // Fully credited with nothing received: the invoice is effectively cancelled.
    if ((doc.status === "draft" || doc.status === "sent") && covered && s.received === 0n && s.credited > 0n) {
      await tx.update(d).set({ status: "void", statusChangedAt: new Date() }).where(eq(d.id, invoiceId));
      return "void";
    }
    return "unchanged";
  }
  await tx.update(d).set({ status: next, statusChangedAt: new Date() }).where(eq(d.id, invoiceId));
  return next;
}

/** All credit notes against one invoice (any status), oldest first. Workspace-scoped like every query. */
export async function listCreditNotes(db: Pick<AppDb, "select">, workspaceId: string, invoiceId: string) {
  return db
    .select({ id: d.id, number: d.number, totalMinor: d.totalMinor, status: d.status })
    .from(d)
    .where(and(eq(d.workspaceId, workspaceId), eq(d.type, "credit_note"), sql`${d.content}->>'invoiceId' = ${invoiceId}`))
    .orderBy(d.createdAt);
}

/** Value of issued credit notes against one invoice. */
export async function creditedOn(db: Q, workspaceId: string, invoiceId: string): Promise<bigint> {
  return (await settlementOf(db, workspaceId, invoiceId)).credited;
}
