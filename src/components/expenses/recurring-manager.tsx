"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/ui/text-field";
import { expenseCategories, expenseFrequencies } from "@/db/schema/expenses";
import { paymentMethods } from "@/db/schema/payments";
import { formatIsoDate } from "@/lib/dates";
import { categoryLabels } from "@/lib/expenses/categories";
import { expenseFrequencyLabels } from "@/lib/expenses/frequency-labels";
import { paymentMethodLabels } from "@/lib/payments/schemas";

export interface ScheduleView {
  id: string;
  active: boolean;
  frequency: string;
  startDate: string;
  endDate: string;
  nextDueDate: string;
  amount: string;
  amountText: string;
  gst: string;
  category: string;
  vendor: string;
  vendorGstin: string;
  method: string;
  note: string;
  clientId: string;
  clientName: string | null;
  /** True when the end date has passed the next due date: nothing more will fall due. */
  ended: boolean;
}

interface Values {
  frequency: string;
  startDate: string;
  endDate: string;
  amount: string;
  gst: string;
  category: string;
  vendor: string;
  vendorGstin: string;
  method: string;
  note: string;
  clientId: string;
}

const blank = (today: string): Values => ({ frequency: "monthly", startDate: today, endDate: "", amount: "", gst: "", category: "rent_office", vendor: "", vendorGstin: "", method: "bank_transfer", note: "", clientId: "" });

/** The list of repeating expenses with a form to add or change one. Nothing here adds an expense by itself. */
export function RecurringManager({
  schedules,
  clients,
  today,
  canWrite,
  canDelete,
}: {
  schedules: ScheduleView[];
  clients: { id: string; name: string }[];
  today: string;
  canWrite: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [v, setV] = useState<Values>(blank(today));
  const [active, setActive] = useState(true);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const set = (k: keyof Values) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  const selectClass = (k: string) => `${inputClass} font-normal ${errors[k] ? "border-danger" : "border-border"}`;
  const err = (k: string) => (errors[k] ? <span role="alert" className="font-medium text-danger">{errors[k]}</span> : null);

  function startNew() {
    setV(blank(today));
    setActive(true);
    setErrors({});
    setStatus(null);
    setEditing("new");
  }
  function startEdit(s: ScheduleView) {
    setV({ frequency: s.frequency, startDate: s.startDate, endDate: s.endDate, amount: s.amount, gst: s.gst, category: s.category, vendor: s.vendor, vendorGstin: s.vendorGstin, method: s.method, note: s.note, clientId: s.clientId });
    setActive(s.active);
    setErrors({});
    setStatus(null);
    setEditing(s.id);
  }

  async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: { error?: string; fields?: Record<string, string> } | null }> {
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { ok: res.ok, data: await res.json().catch(() => null) };
    } catch {
      return { ok: false, data: { error: "Network problem. Please try again." } };
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setStatus(null);
    const r = editing === "new" ? await call("/api/expenses/recurring", "POST", v) : await call(`/api/expenses/recurring/${editing}`, "PUT", { ...v, active });
    setSaving(false);
    if (!r.ok) {
      setErrors(r.data?.fields ?? {});
      setStatus(r.data?.error ?? "Could not save. Please try again.");
      return;
    }
    setEditing(null);
    router.refresh();
  }

  async function toggle(s: ScheduleView) {
    const r = await call(`/api/expenses/recurring/${s.id}`, "PUT", {
      frequency: s.frequency, startDate: s.startDate, endDate: s.endDate, amount: s.amount, gst: s.gst, category: s.category, vendor: s.vendor, vendorGstin: s.vendorGstin, method: s.method, note: s.note, clientId: s.clientId, active: !s.active,
    });
    if (!r.ok) setStatus(r.data?.error ?? "Could not change it.");
    else router.refresh();
  }

  async function remove(id: string) {
    const r = await call(`/api/expenses/recurring/${id}`, "DELETE");
    setConfirmDelete(null);
    if (!r.ok && r.data) setStatus(r.data.error ?? "Could not delete it.");
    else router.refresh();
  }

  return (
    <div className="grid gap-5">
      {schedules.length === 0 && editing === null && (
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          No repeating expenses yet. Add rent, a subscription or a phone bill once, and it will be listed on the Expenses page each time it is due.
        </p>
      )}

      {schedules.length > 0 && (
        <ul className="grid gap-3">
          {schedules.map((s) => (
            <li key={s.id} className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{s.vendor || categoryLabels[s.category as keyof typeof categoryLabels]} <span className="font-normal text-ink-2">· {s.amountText}</span></p>
                  <p className="text-xs text-ink-3">
                    {expenseFrequencyLabels[s.frequency as keyof typeof expenseFrequencyLabels]} from {formatIsoDate(s.startDate)}
                    {s.endDate ? `, until ${formatIsoDate(s.endDate)}` : ""}
                    {s.clientName ? ` · ${s.clientName}` : ""}
                  </p>
                  <p className="mt-1 text-xs text-ink-2">
                    {!s.active ? "Paused: nothing will be listed." : s.ended ? "Finished: nothing more will fall due." : `Next due ${formatIsoDate(s.nextDueDate)}.`}
                  </p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => startEdit(s)}>Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => toggle(s)}>{s.active ? "Pause" : "Resume"}</Button>
                    {canDelete &&
                      (confirmDelete === s.id ? (
                        <>
                          <Button size="sm" variant="dark" onClick={() => remove(s.id)}>Delete it</Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>Cancel</Button>
                        </>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(s.id)}>Delete</Button>
                      ))}
                  </div>
                )}
              </div>
              {confirmDelete === s.id && <p className="mt-2 text-xs text-ink-2">Expenses already added from it stay. Only the schedule is removed.</p>}
            </li>
          ))}
        </ul>
      )}

      {status && editing === null && <p role="status" className="text-sm font-medium text-danger">{status}</p>}

      {canWrite && editing === null && (
        <div>
          <Button onClick={startNew}>+ Add a repeating expense</Button>
        </div>
      )}

      {editing !== null && (
        <form onSubmit={save} noValidate className="@container rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="text-lg font-bold">{editing === "new" ? "New repeating expense" : "Change repeating expense"}</h2>
          <p className="mt-1 text-xs text-ink-3">Rupees only. It never adds an expense by itself: each due date is listed on the Expenses page for you to add or skip.</p>
          <div className="mt-5 grid min-w-0 gap-4 @lg:grid-cols-2">
            <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
              How often *
              <select name="frequency" value={v.frequency} onChange={(e) => set("frequency")(e.target.value)} className={selectClass("frequency")}>
                {expenseFrequencies.map((f) => (
                  <option key={f} value={f}>{expenseFrequencyLabels[f]}</option>
                ))}
              </select>
              {err("frequency")}
            </label>
            <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
              First date *
              <input type="date" name="startDate" value={v.startDate} onChange={(e) => set("startDate")(e.target.value)} aria-invalid={errors.startDate ? true : undefined} className={selectClass("startDate")} />
              {err("startDate") ?? <span className="font-normal text-ink-3">A date in the past lists the months you have not added yet.</span>}
            </label>
            <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
              Last date
              <input type="date" name="endDate" value={v.endDate} onChange={(e) => set("endDate")(e.target.value)} aria-invalid={errors.endDate ? true : undefined} className={selectClass("endDate")} />
              {err("endDate") ?? <span className="font-normal text-ink-3">Optional. Leave empty to repeat until you stop it.</span>}
            </label>
            <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
              Category *
              <select name="category" value={v.category} onChange={(e) => set("category")(e.target.value)} className={selectClass("category")}>
                {expenseCategories.map((c) => (
                  <option key={c} value={c}>{categoryLabels[c]}</option>
                ))}
              </select>
              {err("category")}
            </label>
            <Field label="Usual amount (₹) *" name="amount" value={v.amount} onChange={set("amount")} error={errors.amount} inputMode="decimal" placeholder="e.g. 1180" hint="The full amount, GST included. You can change it each time." maxLength={20} />
            <Field label="GST included in it (₹)" name="gst" value={v.gst} onChange={set("gst")} error={errors.gst} inputMode="decimal" placeholder="e.g. 180" hint="Optional. Typed from the bill; not calculated." maxLength={20} />
            <Field label="Vendor" name="vendor" value={v.vendor} onChange={set("vendor")} error={errors.vendor} placeholder="Who you pay" maxLength={120} />
            <Field label="Vendor GSTIN" name="vendorGstin" value={v.vendorGstin} onChange={set("vendorGstin")} error={errors.vendorGstin} placeholder="Optional" maxLength={15} />
            <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
              Paid by *
              <select name="method" value={v.method} onChange={(e) => set("method")(e.target.value)} className={selectClass("method")}>
                {paymentMethods.map((m) => (
                  <option key={m} value={m}>{paymentMethodLabels[m]}</option>
                ))}
              </select>
              {err("method")}
            </label>
            <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
              For a client
              <select name="clientId" value={v.clientId} onChange={(e) => set("clientId")(e.target.value)} className={selectClass("clientId")}>
                <option value="">Not for one client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {err("clientId")}
            </label>
            <Field label="Note" name="note" value={v.note} onChange={set("note")} error={errors.note} placeholder="Optional" className="@lg:col-span-2" maxLength={200} />
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : editing === "new" ? "Add repeating expense" : "Save changes"}</Button>
            <Button type="button" variant="ghost" disabled={saving} onClick={() => setEditing(null)}>Cancel</Button>
            {status && <p role="status" className="text-sm font-medium text-danger">{status}</p>}
          </div>
        </form>
      )}
    </div>
  );
}
