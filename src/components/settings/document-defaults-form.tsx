"use client";

import { FilePen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/ui/text-field";
import { BUILT_IN_DUE_DAYS, GST_RATE_CHOICES, type DocumentDefaults } from "@/lib/business/defaults";
import { CURRENCIES } from "@/lib/money/currencies";

const selectClass = `${inputClass} border-border font-normal`;

/**
 * What a new quotation or invoice starts from: invoice due days, currency, tax type and GST rate. They only fill in the form; you can
 * still change every one on each document, documents you already made never change, and totals are still worked out by the server.
 */
export function DocumentDefaultsForm({ initial }: { initial: DocumentDefaults }) {
  const router = useRouter();
  const [v, setV] = useState({
    dueDays: initial.dueDays === null ? "" : String(initial.dueDays),
    currency: initial.currency ?? "",
    taxKind: initial.taxKind ?? "",
    gstRatePercent: initial.gstRatePercent ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof v) => (val: string) => setV((p) => ({ ...p, [k]: val }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    setErrors({});
    try {
      const res = await fetch("/api/business/defaults", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setStatus({ kind: "ok", text: "Saved. New quotations and invoices will start from these." });
        router.refresh();
      } else {
        setErrors(data?.fields ?? {});
        setStatus({ kind: "error", text: data?.error ?? "Could not save. Please try again." });
      }
    } catch {
      setStatus({ kind: "error", text: "Network problem. Please try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="defaults" aria-labelledby="defaults-h" className="mt-6 min-w-0 scroll-mt-24 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 id="defaults-h" className="flex items-center gap-2 text-sm font-bold">
        <FilePen className="size-4 text-indigo" aria-hidden /> Document defaults
      </h2>
      <p className="mt-2 break-words text-sm text-ink-2">
        What a new quotation or invoice starts with, so you do not set it every time. You can still change it on each document. Documents you have already made do not change.
      </p>
      <form onSubmit={save} noValidate className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field
          label="Invoice due in (days)"
          name="dueDays"
          value={v.dueDays}
          onChange={set("dueDays")}
          error={errors.dueDays}
          inputMode="numeric"
          maxLength={3}
          placeholder={String(BUILT_IN_DUE_DAYS)}
          hint={`Days after the invoice date. Empty uses ${BUILT_IN_DUE_DAYS}. Enter 0 to leave the due date empty.`}
        />
        <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
          Currency
          <select name="currency" value={v.currency} onChange={(e) => set("currency")(e.target.value)} className={selectClass} aria-invalid={errors.currency ? true : undefined}>
            <option value="">Indian rupee (built in)</option>
            {CURRENCIES.filter((c) => c.code !== "INR").map((c) => (
              <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
            ))}
          </select>
          {errors.currency && <span className="font-medium text-danger">{errors.currency}</span>}
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
          Tax type
          <select name="taxKind" value={v.taxKind} onChange={(e) => set("taxKind")(e.target.value)} className={selectClass} aria-invalid={errors.taxKind ? true : undefined}>
            <option value="">GST: same state (built in; no tax for a foreign currency)</option>
            <option value="gst_intra">GST: same state (CGST + SGST)</option>
            <option value="gst_inter">GST: other state (IGST)</option>
            <option value="none">No tax</option>
          </select>
          <span className="font-normal text-ink-3">When you pick a client with a GSTIN, the form may still suggest same-state or other-state GST.</span>
          {errors.taxKind && <span className="font-medium text-danger">{errors.taxKind}</span>}
        </label>
        <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
          GST rate
          <select name="gstRatePercent" value={v.gstRatePercent} onChange={(e) => set("gstRatePercent")(e.target.value)} className={selectClass} aria-invalid={errors.gstRatePercent ? true : undefined}>
            <option value="">18% (built in)</option>
            {GST_RATE_CHOICES.map((r) => (
              <option key={r} value={r}>{r}%</option>
            ))}
          </select>
          {errors.gstRatePercent && <span className="font-medium text-danger">{errors.gstRatePercent}</span>}
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save defaults"}</Button>
          {status && (
            <p role="status" className={`text-sm font-medium ${status.kind === "ok" ? "text-success" : "text-danger"}`}>{status.text}</p>
          )}
        </div>
      </form>
    </section>
  );
}
