import { and, eq, ne, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { WORKSPACE_BILL_QUOTA_BYTES, formatBytes, type BillMime } from "./bill";

const { expenseBills: b, expenses: e } = schema;

// RULE: every query filters by workspace_id. An expense id alone is never enough.

export interface BillInfo {
  mime: BillMime;
  fileName: string;
  sizeBytes: number;
  uploadedAt: Date;
}

/** Bytes of bills one workspace is keeping. */
export async function billUsage(db: AppDb, workspaceId: string): Promise<number> {
  const [r] = await db.select({ n: sql<string>`coalesce(sum(${b.sizeBytes}), 0)::text` }).from(b).where(eq(b.workspaceId, workspaceId));
  return Number(r.n);
}

export type SaveBillResult = { ok: true } | { ok: false; reason: "not_found" } | { ok: false; reason: "quota"; message: string };

/**
 * Keeps one bill with an expense, replacing the one that was there. The quota is checked inside a transaction that locks the
 * workspace row, so two uploads at the same moment cannot both squeeze under it.
 */
export async function saveBill(
  db: AppDb,
  workspaceId: string,
  userId: string,
  expenseId: string,
  file: { bytes: Buffer; mime: BillMime; fileName: string },
): Promise<SaveBillResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from workspaces where id = ${workspaceId} for update`);
    const [exp] = await tx.select({ id: e.id }).from(e).where(and(eq(e.id, expenseId), eq(e.workspaceId, workspaceId))).limit(1);
    if (!exp) return { ok: false as const, reason: "not_found" as const };
    // What is used by the OTHER bills: replacing this expense's bill frees its old space first.
    const [other] = await tx.select({ n: sql<string>`coalesce(sum(${b.sizeBytes}), 0)::text` }).from(b).where(and(eq(b.workspaceId, workspaceId), ne(b.expenseId, expenseId)));
    const used = Number(other.n);
    if (used + file.bytes.length > WORKSPACE_BILL_QUOTA_BYTES) {
      return {
        ok: false as const,
        reason: "quota" as const,
        message: `Your bills use ${formatBytes(used)} of ${formatBytes(WORKSPACE_BILL_QUOTA_BYTES)}. Remove an old bill to make room.`,
      };
    }
    const values = { workspaceId, mime: file.mime, fileName: file.fileName, sizeBytes: file.bytes.length, data: file.bytes, uploadedByUserId: userId, uploadedAt: new Date() };
    await tx
      .insert(b)
      .values({ expenseId, ...values })
      .onConflictDoUpdate({ target: b.expenseId, set: values });
    return { ok: true as const };
  });
}

export async function getBill(db: AppDb, workspaceId: string, expenseId: string): Promise<(BillInfo & { data: Buffer }) | null> {
  const [row] = await db
    .select({ mime: b.mime, fileName: b.fileName, sizeBytes: b.sizeBytes, uploadedAt: b.uploadedAt, data: b.data })
    .from(b)
    .where(and(eq(b.expenseId, expenseId), eq(b.workspaceId, workspaceId)))
    .limit(1);
  return row ? { ...row, mime: row.mime as BillMime } : null;
}

/** What is known about the bill without loading its bytes. */
export async function getBillInfo(db: AppDb, workspaceId: string, expenseId: string): Promise<BillInfo | null> {
  const [row] = await db
    .select({ mime: b.mime, fileName: b.fileName, sizeBytes: b.sizeBytes, uploadedAt: b.uploadedAt })
    .from(b)
    .where(and(eq(b.expenseId, expenseId), eq(b.workspaceId, workspaceId)))
    .limit(1);
  return row ? { ...row, mime: row.mime as BillMime } : null;
}

export async function removeBill(db: AppDb, workspaceId: string, expenseId: string): Promise<boolean> {
  const rows = await db.delete(b).where(and(eq(b.expenseId, expenseId), eq(b.workspaceId, workspaceId))).returning({ id: b.expenseId });
  return rows.length > 0;
}
