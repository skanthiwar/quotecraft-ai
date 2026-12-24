import { sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { CounterType } from "@/db/schema/documents";
import { todayIst, yearOf } from "@/lib/dates";

const { documentCounters: counters } = schema;

const NUMBER_PREFIX: Partial<Record<CounterType, string>> = { quotation: "QT", invoice: "INV", credit_note: "CN", receipt: "RCT" };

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
