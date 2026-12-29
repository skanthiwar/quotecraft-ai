import { and, eq, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import type { CounterType } from "@/db/schema/documents";
import { financialYearStart, todayIst, yearOf } from "@/lib/dates";

const { documentCounters: counters, workspaces } = schema;

export const numberStyles = ["calendar", "financial"] as const;
export type NumberStyle = (typeof numberStyles)[number];

const NUMBER_PREFIX: Partial<Record<CounterType, string>> = { quotation: "QT", invoice: "INV", credit_note: "CN", receipt: "RCT" };

/** GST tax documents (invoices and credit notes) may be at most 16 characters: "INV-2026-27-9999" is exactly 16. */
export const MAX_TAX_SERIES = 9999;
const isTaxDocument = (type: CounterType) => type === "invoice" || type === "credit_note";

/**
 * Invoices and credit notes are numbered when they are ISSUED (leave Draft), not when first saved, so a draft that is thrown
 * away never leaves a hole in a series GST expects to be consecutive. Quotations (and receipts, made at the moment of payment)
 * keep being numbered as before: they are not tax documents.
 */
export const numberedOnIssue = (type: CounterType | string): boolean => type === "invoice" || type === "credit_note";

/** Thrown inside the saving transaction when a financial-year series has no legal number left. */
export class NumberSeriesFullError extends Error {
  constructor() {
    super("The invoice number series for this financial year is full.");
  }
}

/**
 * The counter row's `year` value. Calendar style keeps the plain year (2026), so every existing counter row is untouched.
 * Financial style uses start year x 100 + the last two digits of the end year (2026-27 is 202627), which can never equal a
 * calendar year, so the two series never collide.
 */
export function counterYear(style: NumberStyle, today: string): number {
  if (style === "calendar") return yearOf(today);
  const start = financialYearStart(today);
  return start * 100 + ((start + 1) % 100);
}

/** "2026" or "2026-27". */
export function yearLabel(style: NumberStyle, today: string): string {
  if (style === "calendar") return String(yearOf(today));
  const start = financialYearStart(today);
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export function formatNumber(type: CounterType, style: NumberStyle, today: string, last: number): string | null {
  const prefix = NUMBER_PREFIX[type];
  if (!prefix) return null;
  return `${prefix}-${yearLabel(style, today)}-${String(last).padStart(4, "0")}`;
}

export async function getNumberStyle(db: Pick<AppDb, "select">, workspaceId: string): Promise<NumberStyle> {
  const [row] = await db.select({ s: workspaces.numberStyle }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  return row?.s ?? "calendar";
}

export async function setNumberStyle(db: AppDb, workspaceId: string, style: NumberStyle): Promise<void> {
  await db.update(workspaces).set({ numberStyle: style }).where(eq(workspaces.id, workspaceId));
}

/** What the next number would be under `style`, without using it (for the settings page). */
export async function peekNextNumber(db: AppDb, workspaceId: string, style: NumberStyle, type: CounterType = "invoice", today: string = todayIst()): Promise<string> {
  const [row] = await db
    .select({ last: counters.last })
    .from(counters)
    .where(and(eq(counters.workspaceId, workspaceId), eq(counters.type, type), eq(counters.year, counterYear(style, today))))
    .limit(1);
  return formatNumber(type, style, today, (row?.last ?? 0) + 1)!;
}

/**
 * Hands out the next number for this workspace/type/year, e.g. QT-2026-0007 (calendar) or INV-2026-27-0007 (financial year).
 * The upsert increments atomically; call it inside the saving transaction.
 * Numbers are never reused, so deleting a document leaves a gap (normal for numbered documents).
 * Throws NumberSeriesFullError instead of issuing an invoice or credit note number longer than GST allows.
 */
export async function nextNumber(tx: Pick<AppDb, "insert" | "select">, workspaceId: string, type: CounterType): Promise<string | null> {
  if (!NUMBER_PREFIX[type]) return null; // proposals are not numbered
  const style = await getNumberStyle(tx, workspaceId);
  const today = todayIst();
  const [row] = await tx
    .insert(counters)
    .values({ workspaceId, type, year: counterYear(style, today), last: 1 })
    .onConflictDoUpdate({ target: [counters.workspaceId, counters.type, counters.year], set: { last: sql`${counters.last} + 1` } })
    .returning({ last: counters.last });
  if (style === "financial" && isTaxDocument(type) && row.last > MAX_TAX_SERIES) throw new NumberSeriesFullError();
  return formatNumber(type, style, today, row.last);
}

/**
 * Gives an invoice or credit note its number if it has none yet, and returns the number it now has. Call it inside the
 * transaction that takes the document out of Draft. The row is locked first, so two issues at the same moment cannot both
 * hand out a number to the same document, and a document that already has a number keeps it (a number is never changed,
 * removed or reused, even if the document goes back to Draft). Other kinds are returned as they are. Throws
 * NumberSeriesFullError when a financial-year series has no legal number left.
 */
export async function ensureNumber(tx: Pick<AppDb, "insert" | "select" | "update">, workspaceId: string, documentId: string): Promise<string | null> {
  const docs = schema.documents;
  const [row] = await tx
    .select({ type: docs.type, number: docs.number })
    .from(docs)
    .where(and(eq(docs.id, documentId), eq(docs.workspaceId, workspaceId)))
    .for("update")
    .limit(1);
  if (!row) return null;
  if (row.number || !numberedOnIssue(row.type)) return row.number;
  const number = await nextNumber(tx, workspaceId, row.type);
  await tx.update(docs).set({ number }).where(and(eq(docs.id, documentId), eq(docs.workspaceId, workspaceId)));
  return number;
}
