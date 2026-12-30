"use client";

import { ChevronDown, ChevronUp, Download, Plus, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AiPanel } from "@/components/ai/ai-panel";
import { ClientPicker, type ClientOption } from "@/components/documents/client-picker";
import { SaveControls } from "@/components/documents/save-controls";
import { useSaveDocument } from "@/components/documents/use-save-document";
import { Button } from "@/components/ui/button";
import type { AiStatus } from "@/lib/ai/status";
import { suggestGstKind } from "@/lib/gst/suggest";
import { CURRENCIES, EXPORT_TAX_NOTE, formatMoney, rateLabel } from "@/lib/money";
import { computeQuoteForm, inrValue, type LineForm, type QuoteForm } from "@/lib/quotation/compute-form";
import { UNITS } from "@/lib/quotation/units";

const inputClass =
  "h-10 w-full rounded-sm border bg-surface px-3 text-sm placeholder:text-ink-3 hover:border-[#c4bcab]";

function newLine(): LineForm {
  return { id: crypto.randomUUID(), description: "", quantity: "1", unitPrice: "" };
}

const initial: QuoteForm = {
  currency: "INR",
  lines: [{ id: "line-1", description: "", quantity: "1", unitPrice: "" }],
  discountKind: "none",
  discountValue: "",
  taxKind: "gst_intra",
  gstRatePercent: "18",
};

export interface SavedQuotation {
  issueDate?: string;
  validUntil?: string | null;
  /** Invoices: when payment is due. */
  dueDate?: string | null;
  /** Invoices: e.g. "Quotation QT-2026-0007" or a client's PO number. */
  reference?: string;
  /** Credit notes: the invoice being adjusted. */
  invoiceId?: string;
  clientId?: string | null;
  clientName: string;
  title: string;
  notes: string;
  form: QuoteForm;
}

export function QuotationBuilder({
  profileName = "",
  documentId,
  saved,
  clients = [],
  initialClient,
  number,
  sellerGstin = null,
  defaultDates,
  startForm,
  placeholders,
  ai,
  kind = "quotation",
  currencyLocked = false,
  viewOnly = false,
}: {
  profileName?: string;
  documentId?: string;
  saved?: SavedQuotation;
  clients?: ClientOption[];
  initialClient?: ClientOption;
  /** The quotation's number, once it has been saved. */
  number?: string | null;
  /** Your GSTIN from Settings, used to suggest CGST+SGST or IGST. */
  sellerGstin?: string | null;
  /** Issue date and expiry (for an invoice: the due date, in `validUntil`) to start from, computed on the server so they match the user's day in India. */
  defaultDates: { issueDate: string; validUntil: string };
  /** The business's own starting currency, tax type and GST rate (Settings → Document defaults). Only used for a brand-new document. */
  startForm?: Partial<Pick<QuoteForm, "currency" | "taxKind" | "gstRatePercent">>;
  /** Examples for empty fields, supplied by a starter template. Never saved or printed. */
  placeholders?: { title?: string; notes?: string };
  /** Whether AI drafting is on and how many drafts are left this month. */
  ai?: AiStatus;
  /** "invoice" turns the same form into a tax invoice: a due date instead of an expiry, its own number series and PDF. */
  kind?: "quotation" | "invoice" | "credit_note";
  /** A saved document that has been sent: its currency can no longer change (the server enforces this too). */
  currencyLocked?: boolean;
  /** A role that may read but not change: every input is disabled and Save is hidden. Download PDF stays. The server refuses writes too. */
  viewOnly?: boolean;
}) {
  const isCredit = kind === "credit_note";
  // Credit notes share the invoice wording and layout, minus the due date.
  const isInvoice = kind === "invoice" || isCredit;
  const [clientId, setClientId] = useState<string | null>(saved?.clientId ?? initialClient?.id ?? null);
  const [clientName, setClientName] = useState(saved?.clientName ?? initialClient?.name ?? "");
  const [title, setTitle] = useState(saved?.title ?? "");
  // Starting a quotation for a known client: suggest the GST type straight away.
  const [form, setForm] = useState<QuoteForm>(() => {
    if (saved) return saved.form;
    const foreign = initialClient?.currency && initialClient.currency !== "INR" ? initialClient.currency : null;
    // A client usually invoiced in another currency: start in it, with no GST (the owner can change both).
    const base: QuoteForm = { ...initial, ...startForm };
    if (foreign) return { ...base, currency: foreign, taxKind: "none" };
    // A tax type the business chose as its default ("No tax") is not overridden by the suggestion.
    const s = initialClient && base.taxKind !== "none" ? suggestGstKind(sellerGstin, initialClient.gstin) : null;
    return s ? { ...base, taxKind: s.kind } : base;
  });
  // Once the owner picks a currency themselves, choosing a client never changes it again.
  const [currencyTouched, setCurrencyTouched] = useState(false);
  // The tax kind to go back to if the owner returns to rupees after we switched GST off for a foreign currency.
  const [taxBeforeForeign, setTaxBeforeForeign] = useState<QuoteForm["taxKind"] | null>(null);
  const [gstNote, setGstNote] = useState<string | null>(() =>
    !saved && initialClient && startForm?.taxKind !== "none" && !(initialClient.currency && initialClient.currency !== "INR") ? (suggestGstKind(sellerGstin, initialClient.gstin)?.reason ?? null) : null,
  );
  const [issueDate, setIssueDate] = useState(saved?.issueDate ?? defaultDates.issueDate);
  const [validUntil, setValidUntil] = useState(
    (() => {
      const savedDate = isInvoice ? saved?.dueDate : saved?.validUntil;
      return saved ? (savedDate === undefined ? defaultDates.validUntil : (savedDate ?? "")) : defaultDates.validUntil;
    })(),
  );
  const [reference, setReference] = useState(saved?.reference ?? "");
  const dateError =
    !isCredit && validUntil && issueDate && validUntil < issueDate
      ? isInvoice
        ? "The due date cannot be before the invoice date."
        : "“Valid until” cannot be before the issue date."
      : null;
  const [businessName, setBusinessName] = useState(profileName);
  const [notes, setNotes] = useState(saved?.notes ?? "");
  const saveState = useSaveDocument({
    type: kind,
    basePath: isCredit ? "/credit-notes" : isInvoice ? "/invoices" : "/quotations",
    initialId: documentId,
    initialNumber: number,
    payload: isCredit
      ? { issueDate, reference, invoiceId: saved?.invoiceId, clientId, clientName, title, notes, form }
      : isInvoice
      ? { issueDate, dueDate: validUntil || null, reference, clientId, clientName, title, notes, form }
      : { issueDate, validUntil: validUntil || null, clientId, clientName, title, notes, form },
  });
  const [downloading, setDownloading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  async function downloadPdf() {
    setDownloading(true);
    setPdfError(null);
    try {
      const res = await fetch(isCredit ? "/api/credit-notes/pdf" : isInvoice ? "/api/invoices/pdf" : "/api/quotations/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName,
          documentId: saveState.id ?? null,
          issueDate,
          ...(isCredit ? { reference } : isInvoice ? { dueDate: validUntil || null, reference } : { validUntil: validUntil || null }),
          clientId,
          clientName,
          title,
          notes,
          form,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "We could not create the PDF just now. Please try again.");
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = res.headers.get("Content-Disposition")?.match(/filename="(.+)"/)?.[1] ?? `${kind}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : "We could not create the PDF just now. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  // Live preview only. The server will recompute and validate every figure
  // again before anything is saved or turned into a PDF.
  const outcome = useMemo(() => computeQuoteForm(form), [form]);
  const lineAmounts = new Map(outcome.ok ? outcome.result.lines.map((l) => [l.id, l.amount]) : []);
  const errors = outcome.ok ? null : outcome.errors;

  const latestLines = useRef(form.lines);
  useEffect(() => {
    latestLines.current = form.lines;
  }, [form.lines]);

  const patch = (p: Partial<QuoteForm>) => setForm((f) => ({ ...f, ...p }));
  const patchLine = (id: string, p: Partial<LineForm>) =>
    setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.id === id ? { ...l, ...p } : l)) }));
  const removeLine = (id: string) =>
    setForm((f) => ({ ...f, lines: f.lines.length > 1 ? f.lines.filter((l) => l.id !== id) : f.lines }));
  const moveLine = (index: number, dir: -1 | 1) =>
    setForm((f) => {
      const to = index + dir;
      if (to < 0 || to >= f.lines.length) return f;
      const lines = [...f.lines];
      [lines[index], lines[to]] = [lines[to], lines[index]];
      return { ...f, lines };
    });

  const currency = form.currency;
  const foreign = currency !== "INR";
  const money = (v: bigint) => formatMoney(v, currency);
  const sign = foreign ? currency : "₹";
  const inr = outcome.ok ? inrValue(form, outcome.result.total) : null;

  // Changing the currency never converts typed prices: they are kept as typed and checked against the new currency.
  // Going foreign switches GST off (exports are usually supplied without it); going back to rupees restores what it was.
  function applyCurrency(next: string) {
    if (next === form.currency) return;
    if (next !== "INR" && form.currency === "INR") {
      setTaxBeforeForeign(form.taxKind);
      setGstNote(null);
      patch({ currency: next, taxKind: "none" });
    } else if (next === "INR" && taxBeforeForeign && form.taxKind === "none") {
      setTaxBeforeForeign(null);
      patch({ currency: next, taxKind: taxBeforeForeign });
    } else {
      patch({ currency: next });
    }
  }

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <fieldset disabled={viewOnly} className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 border-0 p-0">
        {/* Details */}
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="text-lg font-bold">Details</h2>
          <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
            {profileName ? (
                <div className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2">
                  Your business
                  <div className="flex h-10 min-w-0 items-center justify-between gap-2 rounded-sm border border-border bg-lavender-soft px-3 text-sm font-medium text-ink">
                    <span className="truncate">{profileName}</span>
                    <Link href="/settings" className="shrink-0 text-xs font-semibold text-link hover:text-link-hover hover:underline">Edit in Settings</Link>
                  </div>
                </div>
              ) : (
                            <label className="grid gap-1.5 text-xs font-semibold text-ink-2 sm:col-span-2">
                Your business name
                <input
                  className={`${inputClass} border-border font-normal`}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. Your studio or company name"
                />
              </label>
              )}
            </div>
            <ClientPicker
              clients={clients}
              clientId={clientId}
              clientName={clientName}
              placeholder="e.g. Client Company Pvt. Ltd."
              onChange={(c) => {
                setClientId(c.clientId);
                setClientName(c.clientName);
                // Picking a saved client with a GSTIN suggests CGST+SGST or IGST (and says why). Never silent.
                const picked = clients.find((x) => x.id === c.clientId);
                // A new document starts in the client's usual currency, unless the owner already chose one.
                const wanted = picked ? (picked.currency ?? "INR") : null;
                if (!saved && !isCredit && !currencyTouched && wanted && wanted !== form.currency) {
                  applyCurrency(wanted);
                  return;
                }
                const s = picked ? suggestGstKind(sellerGstin, picked.gstin) : null;
                if (s && form.taxKind !== "none") {
                  patch({ taxKind: s.kind });
                  setGstNote(s.reason);
                }
              }}
            />
            <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
              Project title
              <input
                className={`${inputClass} border-border font-normal`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={placeholders?.title ?? "e.g. E-commerce redesign"}
              />
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
              {isCredit ? "Credit note date" : isInvoice ? "Invoice date" : "Issue date"}
              <input
                type="date"
                className={`${inputClass} border-border font-normal`}
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
              />
            </label>
            {!isCredit && <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
              {isInvoice ? "Due date" : "Valid until"}
              <input
                type="date"
                className={`${inputClass} font-normal ${dateError ? "border-danger" : "border-border"}`}
                value={validUntil}
                min={issueDate || undefined}
                onChange={(e) => setValidUntil(e.target.value)}
                aria-invalid={dateError ? true : undefined}
              />
              {dateError ? (
                <span role="alert" className="font-medium text-danger">{dateError}</span>
              ) : (
                <span className="font-normal text-ink-3">{isInvoice ? "Leave empty if there is no due date." : "Leave empty for no expiry."}</span>
              )}
            </label>}
            <label className="grid gap-1.5 text-xs font-semibold text-ink-2 sm:col-span-2">
              Currency
              <select
                className={`${inputClass} border-border font-normal disabled:opacity-60`}
                value={currency}
                disabled={isCredit || currencyLocked}
                onChange={(e) => {
                  setCurrencyTouched(true);
                  applyCurrency(e.target.value);
                }}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                ))}
              </select>
              <span className="font-normal text-ink-3">
                {isCredit
                  ? "A credit note is always in its invoice's currency."
                  : currencyLocked
                    ? "This document has been sent, so its currency can no longer change. Make a new document to bill in another currency."
                  : foreign
                    ? "Prices you have typed are kept as typed, not converted. GST is switched off; change it under Discount & tax if you need it."
                    : "Rupees, with GST. Choose another currency for a client abroad."}
              </span>
            </label>
            {isInvoice && (
              <label className="grid gap-1.5 text-xs font-semibold text-ink-2 sm:col-span-2">
                Reference (optional)
                <input
                  className={`${inputClass} border-border font-normal`}
                  value={reference}
                  maxLength={60}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder={isCredit ? "e.g. Invoice INV-2026-0007" : "e.g. Quotation QT-2026-0007, or your client's PO number"}
                />
                <span className="font-normal text-ink-3">Printed under the title. Helps your client match this invoice to their records.</span>
              </label>
            )}
          </div>
        </section>

        {ai && !isInvoice && (
          <AiPanel
            status={ai}
            title="Suggest line items with AI"
            help="Describe the work and we will suggest the line items. You set every price yourself; the AI never does."
            buttonLabel="Suggest line items"
            endpoint="/api/ai/quotation-lines"
            buildBody={(brief) => ({ brief })}
            onResult={(data) => {
              const suggested = ((data.lines ?? []) as { description: string; quantity: string }[]).map((l) => ({
                id: crypto.randomUUID(),
                description: l.description,
                quantity: l.quantity,
                unitPrice: "",
              }));
              if (suggested.length === 0) return { notice: "No line items came back. Try adding more detail." };
              const current = latestLines.current;
              const blank = current.every((l) => l.description.trim() === "" && l.unitPrice.trim() === "");
              const lines = (blank ? suggested : [...current, ...suggested]).slice(0, 100);
              setForm((f) => ({ ...f, lines }));
              return { notice: `${blank ? "Added" : "Added to your list:"} ${suggested.length} line items. Enter the price for each one, and edit anything that is not right.` };
            }}
          />
        )}

        {/* Line items */}
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="text-lg font-bold">Line items</h2>
          <div className="mt-4 grid gap-3">
            {form.lines.map((line, i) => {
              const e = errors?.lines[line.id];
              return (
                <div key={line.id} className="@container rounded-md border border-border p-3">
                  <div className="grid gap-3 @md:grid-cols-[88px_1fr_1fr] @2xl:grid-cols-[1fr_88px_140px_130px_auto] @2xl:items-start">
                    <label className="grid gap-1 text-xs font-semibold text-ink-2 @md:col-span-3 @2xl:col-span-1">
                      Description
                      <input
                        className={`${inputClass} border-border font-normal`}
                        value={line.description}
                        onChange={(ev) => patchLine(line.id, { description: ev.target.value })}
                        placeholder="Service or deliverable"
                      />
                    </label>
                    <label className="grid gap-1 text-xs font-semibold text-ink-2">
                      Qty
                      <input
                        inputMode="decimal"
                        className={`${inputClass} num font-normal ${e?.quantity ? "border-danger" : "border-border"}`}
                        value={line.quantity}
                        onChange={(ev) => patchLine(line.id, { quantity: ev.target.value })}
                        aria-invalid={!!e?.quantity}
                      />
                    </label>
                    <label className="grid gap-1 text-xs font-semibold text-ink-2">
                      Rate ({sign})
                      <input
                        inputMode="decimal"
                        className={`${inputClass} num font-normal ${e?.unitPrice ? "border-danger" : "border-border"}`}
                        value={line.unitPrice}
                        onChange={(ev) => patchLine(line.id, { unitPrice: ev.target.value })}
                        placeholder="0.00"
                        aria-invalid={!!e?.unitPrice}
                      />
                    </label>
                    <div className="grid gap-1 text-xs font-semibold text-ink-2">
                      Amount
                      <div className="num flex h-10 items-center justify-end text-sm font-semibold text-ink">
                        {lineAmounts.has(line.id) ? money(lineAmounts.get(line.id)!) : "–"}
                      </div>
                    </div>
                    <div className="flex items-end gap-1 @md:col-span-3 @md:justify-end @2xl:col-span-1 @2xl:pt-[18px]">
                      <Button size="sm" variant="ghost" aria-label="Move line up" disabled={i === 0} onClick={() => moveLine(i, -1)}>
                        <ChevronUp className="size-4" aria-hidden />
                      </Button>
                      <Button size="sm" variant="ghost" aria-label="Move line down" disabled={i === form.lines.length - 1} onClick={() => moveLine(i, 1)}>
                        <ChevronDown className="size-4" aria-hidden />
                      </Button>
                      <Button size="sm" variant="ghost" aria-label="Remove line" disabled={form.lines.length === 1} onClick={() => removeLine(line.id)}>
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 min-[420px]:grid-cols-2 @2xl:max-w-2xl @2xl:grid-cols-3">
                    <label className="grid gap-1 text-xs font-semibold text-ink-2">
                      HSN / SAC code (optional)
                      <input
                        inputMode="numeric"
                        maxLength={8}
                        className={`${inputClass} num font-normal ${e?.hsn ? "border-danger" : "border-border"}`}
                        value={line.hsn ?? ""}
                        onChange={(ev) => patchLine(line.id, { hsn: ev.target.value.replace(/\D/g, "") })}
                        placeholder="e.g. 998314"
                        aria-invalid={!!e?.hsn}
                      />
                    </label>
                    <label className="grid gap-1 text-xs font-semibold text-ink-2">
                      Unit (optional)
                      <select
                        className={`${inputClass} font-normal ${e?.unit ? "border-danger" : "border-border"}`}
                        value={line.unit ?? ""}
                        onChange={(ev) => patchLine(line.id, { unit: ev.target.value })}
                        aria-invalid={!!e?.unit}
                      >
                        <option value="">No unit</option>
                        {UNITS.map(([code, name]) => (
                          <option key={code} value={code}>{name} ({code})</option>
                        ))}
                      </select>
                    </label>
                    {form.taxKind !== "none" && (
                      <label className="grid gap-1 text-xs font-semibold text-ink-2">
                        GST % for this line (optional)
                        <input
                          inputMode="decimal"
                          className={`${inputClass} num font-normal ${e?.taxRate ? "border-danger" : "border-border"}`}
                          value={line.taxRate ?? ""}
                          onChange={(ev) => patchLine(line.id, { taxRate: ev.target.value })}
                          placeholder={`Same as document (${form.gstRatePercent}%)`}
                          aria-invalid={!!e?.taxRate}
                        />
                      </label>
                    )}
                  </div>
                  {(e?.quantity || e?.unitPrice || e?.hsn || e?.unit || e?.taxRate) && (
                    <p role="alert" className="mt-2 text-xs text-danger-ink">
                      {e.quantity ?? e.unitPrice ?? e.hsn ?? e.unit ?? e.taxRate}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => patch({ lines: [...form.lines, newLine()] })}>
            <Plus className="size-4" aria-hidden /> Add line item
          </Button>
        </section>

        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="text-lg font-bold">Notes</h2>
          <label className="mt-4 grid gap-1.5 text-xs font-semibold text-ink-2">
            Shown at the bottom of the PDF (optional)
            <textarea
              className="min-h-24 w-full rounded-sm border border-border bg-surface px-3 py-2.5 text-sm font-normal placeholder:text-ink-3"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
              placeholder={placeholders?.notes ?? "e.g. Payment terms, what is not included, validity…"}
            />
          </label>
        </section>
      </fieldset>

      {/* Settings + totals */}
      <aside className="grid gap-6 xl:sticky xl:top-24">
        <fieldset disabled={viewOnly} className="m-0 grid min-w-0 gap-6 border-0 p-0">
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="text-lg font-bold">Discount &amp; tax</h2>
          <div className="mt-4 grid gap-4">
            <div className="grid grid-cols-[1fr_110px] gap-2">
              <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
                Discount
                <select
                  className={`${inputClass} border-border font-normal`}
                  value={form.discountKind}
                  onChange={(e) => patch({ discountKind: e.target.value as QuoteForm["discountKind"] })}
                >
                  <option value="none">None</option>
                  <option value="percent">Percent (%)</option>
                  <option value="fixed">Fixed amount ({sign})</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
                Value
                <input
                  inputMode="decimal"
                  disabled={form.discountKind === "none"}
                  className={`${inputClass} num border-border font-normal disabled:opacity-50`}
                  value={form.discountValue}
                  onChange={(e) => patch({ discountValue: e.target.value })}
                />
              </label>
            </div>
            {errors?.discount && <p role="alert" className="text-xs text-danger-ink">{errors.discount}</p>}

            <div className="grid grid-cols-[1fr_110px] gap-2">
              <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
                Tax
                <select
                  className={`${inputClass} border-border font-normal`}
                  value={form.taxKind}
                  onChange={(e) => {
                    patch({ taxKind: e.target.value as QuoteForm["taxKind"] });
                    setGstNote(null); // the user has decided; the suggestion no longer applies
                  }}
                >
                  <option value="gst_intra">GST: same state (CGST + SGST)</option>
                  <option value="gst_inter">GST: other state (IGST)</option>
                  <option value="none">No tax</option>
                </select>
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
                Rate (%)
                <select
                  disabled={form.taxKind === "none"}
                  className={`${inputClass} border-border font-normal disabled:opacity-50`}
                  value={form.gstRatePercent}
                  onChange={(e) => patch({ gstRatePercent: e.target.value })}
                >
                  {["0", "5", "12", "18", "28"].map((r) => (
                    <option key={r} value={r}>{r}%</option>
                  ))}
                </select>
              </label>
            </div>
            {gstNote && (
              <p className="rounded-sm bg-lavender-soft px-3 py-2 text-xs leading-relaxed text-indigo-hover">
                <strong className="font-semibold">Suggested: </strong>
                {gstNote} You can change it above.
              </p>
            )}
            {(foreign || (form.taxNote ?? "").trim() !== "") && (
              <div className="grid gap-3 rounded-md border border-border p-3">
                <p className="text-xs leading-relaxed text-ink-2">
                  Exports are usually supplied without GST under a LUT. Confirm the right treatment with your accountant.
                </p>
                <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
                  Tax note (optional)
                  <textarea
                    value={form.taxNote ?? ""}
                    maxLength={200}
                    onChange={(e) => patch({ taxNote: e.target.value })}
                    className={`${inputClass} min-h-16 border-border py-2.5 font-normal`}
                    placeholder="Printed under the totals. Never changes any amount."
                  />
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-normal text-ink-3">
                    <button
                      type="button"
                      className="font-semibold text-link hover:text-link-hover hover:underline"
                      onClick={() => patch({ taxNote: EXPORT_TAX_NOTE })}
                    >
                      Use the export wording
                    </button>
                    {(form.taxNote ?? "") !== "" && (
                      <button type="button" className="font-semibold text-link hover:text-link-hover hover:underline" onClick={() => patch({ taxNote: "" })}>
                        Clear
                      </button>
                    )}
                  </span>
                </label>
                {foreign && (
                  <div className="grid gap-2 @container sm:grid-cols-2">
                    <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
                      Rate you used: ₹ for 1 {currency} (optional)
                      <input
                        inputMode="decimal"
                        value={form.fxRate ?? ""}
                        onChange={(e) => patch({ fxRate: e.target.value })}
                        aria-invalid={!!errors?.fx}
                        placeholder="e.g. 83.25"
                        className={`${inputClass} num font-normal ${errors?.fx ? "border-danger" : "border-border"}`}
                      />
                      {errors?.fx && <span role="alert" className="font-medium text-danger-ink">{errors.fx}</span>}
                    </label>
                    <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
                      Rate date (optional)
                      <input
                        type="date"
                        value={form.fxDate ?? ""}
                        onChange={(e) => patch({ fxDate: e.target.value })}
                        className={`${inputClass} font-normal ${errors?.fxDate ? "border-danger" : "border-border"}`}
                      />
                      {errors?.fxDate && <span role="alert" className="font-medium text-danger-ink">{errors.fxDate}</span>}
                    </label>
                    <p className="text-xs text-ink-3 sm:col-span-2">
                      This is your own number, not an official rate. With it the document also shows its value in rupees, clearly marked as your rate.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        </fieldset>
        <section className="rounded-lg border border-border bg-surface p-5 shadow-sm" aria-live="polite">
          <h2 className="text-lg font-bold">Summary</h2>
          {outcome.ok ? (
            <>
              <dl className="num mt-4 grid gap-2 text-sm">
                <Row label="Subtotal" value={money(outcome.result.subtotal)} />
                {outcome.result.discount > 0n && (
                  <Row label="Discount" value={`−${money(outcome.result.discount)}`} />
                )}
                <Row label="Taxable amount" value={money(outcome.result.taxable)} />
                {outcome.result.taxLines.map((t) => (
                  <Row key={t.label} label={t.label} value={money(t.amount)} />
                ))}
              </dl>
              <div className="num mt-3 flex items-baseline justify-between border-t-2 border-ink pt-3 font-display text-xl font-bold">
                <span>Total</span>
                <span>{money(outcome.result.total)}</span>
              </div>
              {inr && (
                <p className="num mt-2 text-xs text-ink-2">
                  About {formatMoney(inr.inr, "INR")} at your rate of ₹{rateLabel(inr.rate)} per {currency}
                  {inr.date ? ` (as on ${inr.date})` : ""}.
                </p>
              )}
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-sm bg-success-bg px-2 py-1 text-[11px] font-semibold text-success-ink">
                <ShieldCheck className="size-3.5" aria-hidden /> Preview. Re-verified by the server on save
              </p>
              {!viewOnly && <SaveControls state={saveState} className="mt-4" />}
              <Button
                variant="primary"
                className="mt-3 w-full justify-center"
                disabled={downloading || !businessName.trim() || !clientName.trim() || !!dateError}
                onClick={downloadPdf}
              >
                <Download className="size-4" aria-hidden />
                {downloading ? "Generating…" : "Download PDF"}
              </Button>
              {(!businessName.trim() || !clientName.trim()) && (
                <p className="mt-2 text-xs text-ink-3">Add your business and client name to enable the PDF.</p>
              )}
              {pdfError && <p role="alert" className="mt-2 text-xs text-danger-ink">{pdfError}</p>}
            </>
          ) : (
            <p role="alert" className="mt-4 text-sm text-danger-ink">
              {errors?.general ?? "Fix the highlighted fields to see totals."}
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-ink-2">
      <dt>{label}</dt>
      <dd className="text-ink">{value}</dd>
    </div>
  );
}
