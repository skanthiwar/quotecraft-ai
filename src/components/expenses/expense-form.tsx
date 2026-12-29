"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/ui/text-field";
import { expenseCategories } from "@/db/schema/expenses";
import { paymentMethods } from "@/db/schema/payments";
import { CURRENCIES } from "@/lib/money/currencies";
import { categoryLabels } from "@/lib/expenses/categories";
import { paymentMethodLabels } from "@/lib/payments/schemas";
import { BillBox, type BillSummary } from "./bill-box";
import { uploadBill } from "./prepare-bill-file";

export interface ExpenseValues {
  spentOn: string;
  amount: string;
  gst: string;
  category: string;
  vendor: string;
  vendorGstin: string;
  billNumber: string;
  method: string;
  note: string;
  clientId: string;
  /** The bill's own currency and amount, when it was not in rupees. Reference only. */
  originalCurrency: string;
  originalAmount: string;
}

export const emptyExpense = (today: string): ExpenseValues => ({
  spentOn: today, amount: "", gst: "", category: "software", vendor: "", vendorGstin: "", billNumber: "", method: "bank_transfer", note: "", clientId: "", originalCurrency: "", originalAmount: "",
});

/** Add (no expenseId) or edit (expenseId given) one expense. The server checks every field again. */
export function ExpenseForm({
  expenseId,
  initial,
  clients,
  today,
  viewOnly = false,
  canDelete = true,
  bill = null,
}: {
  expenseId?: string;
  initial: ExpenseValues;
  clients: { id: string; name: string }[];
  today: string;
  /** A role that may read but not change: inputs are disabled and the buttons are hidden. The server refuses writes too. */
  viewOnly?: boolean;
  /** Deleting needs the "delete" permission: members can edit but not delete. */
  canDelete?: boolean;
  /** The bill kept with this expense (edit only). */
  bill?: BillSummary | null;
}) {
  const router = useRouter();
  const [v, setV] = useState<ExpenseValues>(initial);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pickedBill, setPickedBill] = useState<File | null>(null);
  const set = (k: keyof ExpenseValues) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  const selectClass = (k: string) => `${inputClass} font-normal ${errors[k] ? "border-danger" : "border-border"}`;
  const err = (k: string) => (errors[k] ? <span role="alert" className="font-medium text-danger">{errors[k]}</span> : null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    setErrors({});
    try {
      const res = await fetch(expenseId ? `/api/expenses/${expenseId}` : "/api/expenses", {
        method: expenseId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(v),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrors(data?.fields ?? {});
        setStatus({ kind: "error", text: data?.error ?? "Could not save. Please try again." });
        return;
      }
      // A bill chosen on a NEW expense is sent now that the expense exists. If it fails, the expense is kept and the next page says so.
      if (!expenseId && pickedBill && data?.id) {
        const problem = await uploadBill(data.id, pickedBill);
        router.push(problem ? `/expenses/${data.id}?bill=failed` : "/expenses");
      } else {
        router.push("/expenses");
      }
      router.refresh();
    } catch {
      setStatus({ kind: "error", text: "Network problem. Please try again." });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!expenseId) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/expenses/${expenseId}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error();
      router.push("/expenses");
      router.refresh();
    } catch {
      setStatus({ kind: "error", text: "Could not delete the expense." });
      setDeleting(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="@container rounded-lg border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-lg font-bold">{expenseId ? "Expense details" : "New expense"}</h2>
      <p className="mt-1 text-xs text-ink-3">Rupees only. Enter what left your account, and the GST part from the bill if it shows one.</p>

      <fieldset disabled={viewOnly} className="m-0 mt-5 grid min-w-0 gap-4 border-0 p-0 @lg:grid-cols-2">
        <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
          Date *
          <input type="date" name="spentOn" value={v.spentOn} max={today} onChange={(e) => set("spentOn")(e.target.value)} aria-invalid={errors.spentOn ? true : undefined} className={selectClass("spentOn")} />
          {err("spentOn")}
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
        <Field label="Amount paid (₹) *" name="amount" value={v.amount} onChange={set("amount")} error={errors.amount} inputMode="numeric" placeholder="e.g. 1180" hint="The full amount, GST included." maxLength={20} />
        <Field label="GST included in it (₹)" name="gst" value={v.gst} onChange={set("gst")} error={errors.gst} inputMode="numeric" placeholder="e.g. 180" hint="Optional. Type it from the bill; it is not calculated." maxLength={20} />
        <Field label="Vendor" name="vendor" value={v.vendor} onChange={set("vendor")} error={errors.vendor} placeholder="Who you paid" maxLength={120} />
        <Field label="Vendor GSTIN" name="vendorGstin" value={v.vendorGstin} onChange={set("vendorGstin")} error={errors.vendorGstin} placeholder="Optional" hint="Checked for typing mistakes." maxLength={15} />
        <Field label="Bill number" name="billNumber" value={v.billNumber} onChange={set("billNumber")} error={errors.billNumber} placeholder="So you can find the paper bill" maxLength={40} />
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
          Bill was in another currency?
          <select name="originalCurrency" value={v.originalCurrency} onChange={(e) => set("originalCurrency")(e.target.value)} className={selectClass("originalCurrency")}>
            <option value="">No, rupees</option>
            {CURRENCIES.filter((c) => c.code !== "INR").map((c) => (
              <option key={c.code} value={c.code}>{c.code} · {c.name}</option>
            ))}
          </select>
          {err("originalCurrency") ?? <span className="font-normal text-ink-3">Optional note. The rupee amount above is what counts.</span>}
        </label>
        <Field label="Amount on the bill" name="originalAmount" value={v.originalAmount} onChange={set("originalAmount")} error={errors.originalAmount} inputMode="decimal" placeholder="e.g. 24.00" hint="In that currency. Never added to any total." maxLength={20} disabled={!v.originalCurrency} />
        <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2 @lg:col-span-2">
          For a client
          <select name="clientId" value={v.clientId} onChange={(e) => set("clientId")(e.target.value)} className={selectClass("clientId")}>
            <option value="">Not for one client</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {err("clientId") ?? <span className="font-normal text-ink-3">Optional. Use it for a cost that belongs to one client&apos;s job.</span>}
        </label>
        <Field label="Note" name="note" value={v.note} onChange={set("note")} error={errors.note} placeholder="Optional" className="@lg:col-span-2" maxLength={200} />
      </fieldset>

      <div className="mt-4 grid @lg:grid-cols-2">
        <BillBox expenseId={expenseId} bill={bill} canWrite={!viewOnly} canDelete={canDelete} picked={pickedBill} onPick={setPickedBill} />
      </div>

      {!viewOnly && <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={saving || deleting}>
          {saving ? "Saving…" : expenseId ? "Save changes" : "Add expense"}
        </Button>
        {status && (
          <p role="status" className={`text-sm font-medium ${status.kind === "ok" ? "text-success" : "text-danger"}`}>
            {status.text}
          </p>
        )}
        {expenseId && canDelete && (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {confirming ? (
              <>
                <span className="text-xs text-ink-2">This cannot be undone.</span>
                <Button variant="dark" size="sm" disabled={deleting} onClick={remove}>
                  {deleting ? "Deleting…" : "Delete expense"}
                </Button>
                <Button variant="ghost" size="sm" disabled={deleting} onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
                Delete expense
              </Button>
            )}
          </span>
        )}
      </div>}
    </form>
  );
}
