"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatusBadge, statusLabels, type DocumentStatus } from "@/components/ui/badge";
import type { DocumentType } from "@/db/schema/documents";
import { statusesFor, type DisplayStatus, type StoredStatus } from "@/lib/documents/status";

/**
 * Lets the user record where a document stands. It is a manual record: nothing is sent or tracked
 * automatically, and the screen says so. "Expired" (quotations) and "Overdue" (invoices) show by themselves
 * once the valid-until or due date passes. Only statuses that fit the kind of document are offered.
 */
export function StatusControl({ id, type, status, shown }: { id: string; type: DocumentType; status: StoredStatus; shown: DisplayStatus }) {
  const router = useRouter();
  const [value, setValue] = useState<StoredStatus>(status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function change(next: StoredStatus) {
    const previous = value;
    setValue(next);
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/documents/${id}/status`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setValue(previous);
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  // The badge follows the saved choice, except that an overdue draft/sent quotation reads Expired.
  const badge: DocumentStatus = value === status ? shown : value;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusBadge status={badge} />
      <label className="sr-only" htmlFor={`status-${id}`}>Status</label>
      <select
        id={`status-${id}`}
        value={value}
        disabled={busy}
        onChange={(e) => change(e.target.value as StoredStatus)}
        className="h-8 rounded-sm border border-border bg-surface px-2 text-[13px] font-medium text-ink disabled:opacity-60"
      >
        {statusesFor(type).map((s) => (
          <option key={s} value={s}>
            Mark as {statusLabels[s]}
          </option>
        ))}
      </select>
      {error && <span role="alert" className="text-xs text-danger-ink">Could not update. Try again.</span>}
    </div>
  );
}
