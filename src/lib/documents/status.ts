import { documentStatuses, type StoredStatus } from "@/db/schema/documents";

export { documentStatuses };
export type { StoredStatus };

/** What the user sees. "expired" is derived, never stored. */
export type DisplayStatus = StoredStatus | "expired";

export function isStoredStatus(value: unknown): value is StoredStatus {
  return typeof value === "string" && (documentStatuses as readonly string[]).includes(value);
}

/**
 * A quotation that is still draft or sent, and whose valid-until date has passed, shows as Expired.
 * Accepted and declined are final answers, so they never show as expired. Dates are YYYY-MM-DD, so
 * plain string comparison is correct.
 */
export function displayStatus(status: StoredStatus, validUntil: string | null | undefined, today: string): DisplayStatus {
  if ((status === "draft" || status === "sent") && validUntil && validUntil < today) return "expired";
  return status;
}

/** Share of answered quotes that were accepted, as a whole percent. null until at least one is answered. */
export function winRatePercent(accepted: number, rejected: number): number | null {
  const answered = accepted + rejected;
  return answered === 0 ? null : Math.round((accepted / answered) * 100);
}
