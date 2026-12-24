"use client";

import { Repeat } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { recurringFrequencies, type RecurringFrequency } from "@/db/schema/recurring";
import { frequencyLabels } from "@/lib/recurring/schedule";

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmt = (iso: string) => dateFmt.format(new Date(`${iso}T00:00:00Z`));
const inputClass = "h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal";

export interface ScheduleView {
  id: string;
  frequency: RecurringFrequency;
  nextRunDate: string;
  endDate: string | null;
  dueDays: number;
  active: boolean;
  createdCount: number;
  lastRunDate: string | null;
  lastError: string | null;
}

/** Repeat a saved invoice: makes a DRAFT copy on each date. Nothing is ever sent; the owner reviews each draft. */
export function RecurringPanel({ invoiceId, schedule, tomorrow }: { invoiceId: string; schedule: ScheduleView | null; tomorrow: string }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [frequency, setFrequency] = useState<RecurringFrequency>("monthly");
  const [startDate, setStartDate] = useState(tomorrow);
  const [endDate, setEndDate] = useState("");
  const [dueDays, setDueDays] = useState("15");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(url: string, init: RequestInit, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { ...init, headers: { "content-type": "application/json" } });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? fallback);
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  const start = () =>
    call("/api/recurring", { method: "POST", body: JSON.stringify({ sourceId: invoiceId, frequency, startDate, endDate: endDate || null, dueDays: Number(dueDays) }) }, "We could not start that. Please try again.");

  return (
    <section aria-label="Repeat this invoice" className="mb-6 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Repeat className="size-4 text-indigo" aria-hidden /> Repeat this invoice
        </h2>
        <span className="flex-1" />
        {!schedule && !open && (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Set up repeat
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-3">
        On each date QuoteCraft creates a <strong>draft</strong> copy of this invoice, using its lines as saved at that time. Nothing is sent to your client: you review each draft and issue it yourself.
      </p>

      {schedule && (
        <div className="mt-3 text-sm">
          <p className="font-semibold">
            {frequencyLabels[schedule.frequency]}
            {!schedule.active && <span className="ml-2 rounded-full bg-lavender-soft px-2 py-0.5 text-xs font-semibold text-ink-2">{schedule.endDate && schedule.nextRunDate > schedule.endDate ? "Finished" : "Paused"}</span>}
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-ink-2">
            {schedule.active && <li>Next draft: <strong>{fmt(schedule.nextRunDate)}</strong> (early morning, India time)</li>}
            <li>Due {schedule.dueDays} days after each invoice date{schedule.endDate ? ` · repeats until ${fmt(schedule.endDate)}` : " · no end date"}</li>
            <li>{schedule.createdCount} draft{schedule.createdCount === 1 ? "" : "s"} made{schedule.lastRunDate ? `, last on ${fmt(schedule.lastRunDate)}` : ""}</li>
          </ul>
          {schedule.lastError && <p role="alert" className="mt-2 rounded-md bg-warning-bg px-3 py-2 text-xs text-warning-ink">{schedule.lastError}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => call(`/api/recurring/${schedule.id}`, { method: "PATCH", body: JSON.stringify({ active: !schedule.active }) }, "We could not change that.")}>
              {schedule.active ? "Pause" : "Resume"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Stop repeating this invoice? Drafts already made stay where they are.")) void call(`/api/recurring/${schedule.id}`, { method: "DELETE" }, "We could not stop that.");
              }}
            >
              Stop repeating
            </Button>
          </div>
        </div>
      )}

      {open && !schedule && (
        <div className="mt-4 grid gap-3 rounded-md border border-border p-4 sm:grid-cols-2">
          <label htmlFor={`${id}-f`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            How often
            <select id={`${id}-f`} className={inputClass} value={frequency} onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}>
              {recurringFrequencies.map((f) => (
                <option key={f} value={f}>{frequencyLabels[f]}</option>
              ))}
            </select>
          </label>
          <label htmlFor={`${id}-s`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            First draft on
            <input id={`${id}-s`} type="date" min={tomorrow} className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label htmlFor={`${id}-e`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Stop after (optional)
            <input id={`${id}-e`} type="date" min={startDate} className={inputClass} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <label htmlFor={`${id}-d`} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Payment due after (days)
            <input id={`${id}-d`} inputMode="numeric" className={inputClass} value={dueDays} onChange={(e) => setDueDays(e.target.value.replace(/\D/g, "").slice(0, 3))} />
          </label>
          {error && <p role="alert" className="text-sm text-danger-ink sm:col-span-2">{error}</p>}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button disabled={busy || !startDate || dueDays === ""} onClick={start}>{busy ? "Saving…" : "Start repeating"}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {!open && error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
