import { documentStatuses, type DocumentType, type StoredStatus } from "@/db/schema/documents";

export { documentStatuses };
export type { StoredStatus };

/** What the user sees. "expired" and "overdue" are derived, never stored. */
export type DisplayStatus = StoredStatus | "expired" | "overdue" | "partial";

export function isStoredStatus(value: unknown): value is StoredStatus {
  return typeof value === "string" && (documentStatuses as readonly string[]).includes(value);
}

/** The statuses that make sense for each kind of document, in the order they are offered. */
export const STATUSES_BY_TYPE: Record<DocumentType, readonly StoredStatus[]> = {
  quotation: ["draft", "sent", "accepted", "rejected"],
  proposal: ["draft", "sent", "accepted", "rejected"],
  invoice: ["draft", "sent", "paid", "void"],
  /** "sent" means issued: only issued credit notes reduce what the client owes. */
  credit_note: ["draft", "sent", "void"],
};

export const statusesFor = (type: DocumentType): readonly StoredStatus[] => STATUSES_BY_TYPE[type];

/** Is this status allowed for this kind of document? (A quotation cannot be "paid", an invoice cannot be "accepted".) */
export const isStatusFor = (type: DocumentType, status: StoredStatus): boolean => STATUSES_BY_TYPE[type].includes(status);

/**
 * A quotation that is still draft or sent, and whose valid-until date has passed, shows as Expired.
 * Accepted and declined are final answers, so they never show as expired. Dates are YYYY-MM-DD, so
 * plain string comparison is correct.
 */
export function displayStatus(status: StoredStatus, validUntil: string | null | undefined, today: string): DisplayStatus {
  if ((status === "draft" || status === "sent") && validUntil && validUntil < today) return "expired";
  return status;
}

/**
 * An invoice that has been sent and not paid, whose due date has passed, shows as Overdue. A draft is not
 * overdue (it has not been sent), and paid or void invoices are settled.
 */
export function invoiceDisplayStatus(
  status: StoredStatus,
  dueDate: string | null | undefined,
  today: string,
  /** Money received, value of issued credit notes, and the invoice total, when known. Some money in, not all covered: "Part paid". */
  money?: { paid: bigint; credited?: bigint; total: bigint | null },
): DisplayStatus {
  if (status === "sent" && dueDate && dueDate < today) return "overdue"; // late wins: it still needs chasing
  if (status === "sent" && money && money.paid > 0n && money.total !== null && money.paid + (money.credited ?? 0n) < money.total) return "partial";
  return status;
}

/** The status to show for any saved document. */
export function summaryStatus(
  d: { type: DocumentType; status: StoredStatus; validUntil: string | null; dueDate: string | null; paidMinor?: bigint; creditedMinor?: bigint; totalMinor?: bigint | null },
  today: string,
): DisplayStatus {
  return d.type === "invoice" ? invoiceDisplayStatus(d.status, d.dueDate, today, { paid: d.paidMinor ?? 0n, credited: d.creditedMinor ?? 0n, total: d.totalMinor ?? null }) : displayStatus(d.status, d.validUntil, today);
}

/** Share of answered quotes that were accepted, as a whole percent. null until at least one is answered. */
export function winRatePercent(accepted: number, rejected: number): number | null {
  const answered = accepted + rejected;
  return answered === 0 ? null : Math.round((accepted / answered) * 100);
}
