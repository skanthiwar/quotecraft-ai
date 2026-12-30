"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { StateSelect } from "@/components/ui/state-select";
import { Field, inputClass } from "@/components/ui/text-field";
import { isValidGstin } from "@/lib/business/gstin";
import type { ClientValues } from "@/lib/clients/form-values";
import { GST_STATES, gstinStateWarning, stateCodeOf } from "@/lib/gst/states";
import { CURRENCIES } from "@/lib/money/currencies";

/** Create (no clientId) or edit (clientId given) a client. */
export function ClientForm({ clientId, initial, viewOnly = false, canDelete = true }: { clientId?: string; initial: ClientValues; viewOnly?: boolean; canDelete?: boolean }) {
  const router = useRouter();
  const [v, setV] = useState<ClientValues>(initial);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const set = (k: keyof ClientValues) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  // A valid GSTIN tells us the state: fill it in when the state is still empty.
  const setGstin = (val: string) =>
    setV((p) => {
      const code = isValidGstin(val) ? stateCodeOf(val.trim().toUpperCase()) : null;
      return { ...p, gstin: val, state: p.state === "" && code && GST_STATES[code] ? GST_STATES[code] : p.state };
    });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    setErrors({});
    try {
      const res = await fetch(clientId ? `/api/clients/${clientId}` : "/api/clients", {
        method: clientId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(v),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrors(data?.fields ?? {});
        setStatus({ kind: "error", text: data?.error ?? "Could not save. Please try again." });
        return;
      }
      if (clientId) {
        setStatus({ kind: "ok", text: "Saved." });
        router.refresh();
      } else {
        router.push(`/clients/${data.id}`);
        router.refresh();
      }
    } catch {
      setStatus({ kind: "error", text: "Network problem. Please try again." });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!clientId) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/clients/${clientId}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error();
      router.push("/clients");
      router.refresh();
    } catch {
      setStatus({ kind: "error", text: "Could not delete the client." });
      setDeleting(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="@container rounded-lg border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-lg font-bold">{clientId ? "Client details" : "New client"}</h2>
      <p className="mt-1 text-xs text-ink-3">Their address and GSTIN can appear on your quotations and proposals.</p>

      <fieldset disabled={viewOnly} className="m-0 mt-5 grid min-w-0 gap-4 border-0 p-0 @lg:grid-cols-2">
        <Field label="Client or company name *" name="name" value={v.name} onChange={set("name")} error={errors.name} placeholder="e.g. Sample Retail Pvt. Ltd." className="@lg:col-span-2" maxLength={120} />
        <Field label="Email" name="email" value={v.email} onChange={set("email")} error={errors.email} inputMode="email" maxLength={160} />
        <Field label="Phone" name="phone" value={v.phone} onChange={set("phone")} error={errors.phone} inputMode="tel" maxLength={20} />
        <Field label="GSTIN" name="gstin" value={v.gstin} onChange={setGstin} error={errors.gstin} placeholder="15-character GST number" hint="Optional. Checked for typing mistakes." className="@lg:col-span-2" maxLength={15} />
        <Field label="Address" name="address" value={v.address} onChange={set("address")} error={errors.address} placeholder="Street, area" className="@lg:col-span-2" maxLength={300} />
        <Field label="City" name="city" value={v.city} onChange={set("city")} error={errors.city} maxLength={80} />
        <StateSelect value={v.state} onChange={set("state")} error={errors.state} warning={gstinStateWarning(v.gstin, v.state)} />
        <Field label="PIN code" name="pincode" value={v.pincode} onChange={set("pincode")} error={errors.pincode} inputMode="numeric" maxLength={6} />
        <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2 @lg:col-span-2">
          Usually invoiced in
          <select
            value={v.currency || "INR"}
            onChange={(e) => set("currency")(e.target.value === "INR" ? "" : e.target.value)}
            className={`${inputClass} border-border font-normal`}
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
            ))}
          </select>
          {errors.currency ? <span role="alert" className="font-medium text-danger">{errors.currency}</span> : <span className="font-normal text-ink-3">New quotations and invoices for this client start in this currency. You can still change it on each document.</span>}
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2 @lg:col-span-2">
          Private notes
          <textarea
            value={v.notes}
            onChange={(e) => set("notes")(e.target.value)}
            maxLength={1000}
            placeholder="Only you see these. They are never printed on documents."
            className={`${inputClass} min-h-20 border-border py-2.5 font-normal`}
          />
        </label>
      </fieldset>

      {!viewOnly && <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={saving || deleting}>
          {saving ? "Saving…" : clientId ? "Save changes" : "Add client"}
        </Button>
        {status && (
          <p role="status" className={`text-sm font-medium ${status.kind === "ok" ? "text-success" : "text-danger"}`}>
            {status.text}
          </p>
        )}
        {clientId && canDelete && (
          <span className="ml-auto flex items-center gap-2">
            {confirming ? (
              <>
                <span className="text-xs text-ink-2">Their documents are kept.</span>
                <Button variant="dark" size="sm" disabled={deleting} onClick={remove}>
                  {deleting ? "Deleting…" : "Delete client"}
                </Button>
                <Button variant="ghost" size="sm" disabled={deleting} onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
                Delete client
              </Button>
            )}
          </span>
        )}
      </div>}
    </form>
  );
}
