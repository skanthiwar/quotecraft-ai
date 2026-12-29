"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/text-field";
import { formatIsoDate } from "@/lib/dates";

export interface DueView {
  id: string;
  dueDate: string;
  moreDue: number;
  label: string;
  category: string;
  clientName: string | null;
  /** Plain rupees as typed on the schedule, for the editable boxes. */
  amount: string;
  gst: string;
  amountText: string;
}

/**
 * Repeating expenses that are due. NOTHING here is counted in what you spent until you press Add. The amount can be changed first
 * (bills vary); Skip drops that date. Add and Skip work on the oldest due date of each schedule.
 */
export function RecurringDueCard({ items, canWrite }: { items: DueView[]; canWrite: boolean }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Repeating expenses that are due" className="mb-6 rounded-lg border border-warning-ink/20 bg-warning-bg p-4 shadow-sm">
      <h2 className="text-sm font-bold text-warning-ink">
        {items.length === 1 ? "1 repeating expense is due" : `${items.length} repeating expenses are due`}
      </h2>
      <p className="mt-1 text-xs text-warning-ink">Nothing is counted in what you spent until you press Add. Change the amount first if this month&apos;s bill was different.</p>
      <ul className="mt-3 grid gap-3">
        {items.map((it) => (
          <li key={`${it.id}-${it.dueDate}`}>
            <DueRow it={it} canWrite={canWrite} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DueRow({ it, canWrite }: { it: DueView; canWrite: boolean }) {
  const router = useRouter();
  const [amount, setAmount] = useState(it.amount);
  const [gst, setGst] = useState(it.gst);
  const [busy, setBusy] = useState<"add" | "skip" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go(kind: "add" | "skip") {
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch(`/api/expenses/recurring/${it.id}/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "add" ? { dueDate: it.dueDate, amount, gst } : { dueDate: it.dueDate }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.fields?.amount ?? data?.fields?.gst ?? data?.error ?? "Could not do that. Please try again.");
        if (res.status === 409) router.refresh();
        return;
      }
      router.refresh();
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="min-w-0 rounded-md border border-border bg-surface p-3">
      <p className="min-w-0 break-words text-sm font-semibold">
        {it.label} <span className="font-normal text-ink-2">· {it.category}{it.clientName ? ` · ${it.clientName}` : ""}</span>
      </p>
      <p className="text-xs text-ink-3">
        Due {formatIsoDate(it.dueDate)}, usually {it.amountText}
        {it.moreDue > 0 ? `. ${it.moreDue} more due after this one.` : ""}
      </p>
      {canWrite && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs font-semibold text-ink-2">
            Amount (₹)
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" maxLength={20} className={`${inputClass} w-32 border-border font-normal`} />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-ink-2">
            GST in it (₹)
            <input value={gst} onChange={(e) => setGst(e.target.value)} inputMode="decimal" maxLength={20} placeholder="Optional" className={`${inputClass} w-28 border-border font-normal`} />
          </label>
          <Button size="sm" disabled={busy !== null} onClick={() => go("add")}>{busy === "add" ? "Adding…" : "Add expense"}</Button>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => go("skip")}>{busy === "skip" ? "Skipping…" : "Skip this date"}</Button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs font-medium text-danger">{error}</p>}
    </div>
  );
}
