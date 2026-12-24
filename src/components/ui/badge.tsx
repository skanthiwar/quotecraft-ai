/**
 * Document statuses. "Viewed" is intentionally absent until we have
 * real view tracking (see docs/decision-log.md).
 */
export type DocumentStatus =
  | "draft"
  | "sent"
  | "accepted"
  | "rejected"
  | "expired";

/** "rejected" is shown to the user as "Declined". */

const styles: Record<DocumentStatus, string> = {
  draft: "bg-[#eef0f6] text-ink-2",
  sent: "bg-lavender text-indigo-hover",
  accepted: "bg-success-bg text-success-ink",
  rejected: "bg-danger-bg text-danger-ink",
  expired: "bg-warning-bg text-warning-ink",
};

const labels: Record<DocumentStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  rejected: "Declined",
  expired: "Expired",
};

export const statusLabels = labels;

export function StatusBadge({ status }: { status: DocumentStatus }) {
  return (
    <span
      className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ${styles[status]}`}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {labels[status]}
    </span>
  );
}
