"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { StateSelect } from "@/components/ui/state-select";
import { Field } from "@/components/ui/text-field";
import { ACCENT_PRESETS, DEFAULT_ACCENT, accentOrDefault, accentProblem } from "@/lib/brand/accent";
import { isValidGstin } from "@/lib/business/gstin";
import { prepareLogo } from "@/lib/business/logo-prepare";
import { GST_STATES, gstinStateWarning, stateCodeOf } from "@/lib/gst/states";
import { isDirty, leavesThisPage } from "@/lib/ui-unsaved";

export interface ProfileValues {
  businessName: string;
  gstin: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  email: string;
  phone: string;
  website: string;
  paymentDetails: string;
  upiId: string;
  defaultTerms: string;
  /** "" = the QuoteCraft charcoal, otherwise "#RRGGBB". */
  accentColor: string;
}

function TextArea({
  label,
  value,
  onChange,
  error,
  hint,
  placeholder,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  placeholder?: string;
  maxLength: number;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-ink-2 @lg:col-span-2">
      {label}
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        className={`min-h-24 w-full rounded-sm border bg-surface px-3 py-2.5 text-sm font-normal placeholder:text-ink-3 hover:border-[#c4bcab] ${error ? "border-danger" : "border-border"}`}
      />
      {error ? <span className="font-medium text-danger">{error}</span> : hint ? <span className="font-normal text-ink-3">{hint}</span> : null}
    </label>
  );
}

/**
 * The business's own colour for what its clients see. Six curated choices (native radio buttons, so the keyboard and screen
 * readers work), a custom colour, and a small preview. Charcoal is the default and is saved as "no colour chosen".
 */
function AccentPicker({ value, onChange, error, businessName }: { value: string; onChange: (v: string) => void; error?: string; businessName: string }) {
  const current = value === "" ? DEFAULT_ACCENT : value.toUpperCase();
  const isPreset = ACCENT_PRESETS.some((p) => p.hex === current);
  const [custom, setCustom] = useState(isPreset ? "" : value);
  const customProblem = custom.trim() === "" ? null : accentProblem(custom.trim());
  const shown = accentOrDefault(value);
  return (
    <fieldset className="min-w-0 @lg:col-span-2">
      <legend className="text-xs font-semibold text-ink-2">Colour on your documents</legend>
      <p className="mt-1 text-xs text-ink-3">Used for the title and lines on your PDFs, on the pages you share and on emails to your clients. QuoteCraft&apos;s own screens keep their colours.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {ACCENT_PRESETS.map((p) => (
          <label key={p.id} className="relative cursor-pointer">
            <input
              type="radio"
              name="accent"
              className="peer sr-only"
              checked={current === p.hex}
              onChange={() => {
                setCustom("");
                onChange(p.hex === DEFAULT_ACCENT ? "" : p.hex);
              }}
            />
            <span className="flex min-h-10 items-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink-2 peer-checked:border-ink peer-checked:text-ink peer-checked:ring-1 peer-checked:ring-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-gold">
              <span aria-hidden className="size-5 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: p.hex }} />
              {p.name}
            </span>
          </label>
        ))}
      </div>
      <div className="mt-3 grid max-w-xs gap-1.5">
        <label htmlFor="accent-custom" className="text-xs font-semibold text-ink-2">Or your own colour</label>
        <input
          id="accent-custom"
          value={custom}
          maxLength={7}
          placeholder="#1D2124"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={customProblem || error ? true : undefined}
          onChange={(e) => {
            const next = e.target.value.trim();
            setCustom(next);
            // Always pass it on: a value that cannot be used is refused by the server with a message, never saved silently.
            onChange(next.toUpperCase());
          }}
          className={`h-10 w-full rounded-sm border bg-surface px-3 text-sm font-normal placeholder:text-ink-3 hover:border-[#c4bcab] ${customProblem || error ? "border-danger" : "border-border"}`}
        />
        {customProblem || error ? <span className="text-xs font-medium text-danger">{customProblem ?? error}</span> : <span className="text-xs text-ink-3">A # and six letters or numbers. Dark colours read best on paper.</span>}
      </div>
      <div aria-hidden className="mt-4 max-w-sm rounded-sm border border-border bg-canvas p-3">
        <div className="flex items-start justify-between gap-3 border-b-2 pb-2" style={{ borderBottomColor: shown }}>
          <span className="min-w-0 truncate text-sm font-bold">{businessName.trim() || "Your business"}</span>
          <span className="font-display text-base font-bold" style={{ color: shown }}>Quotation</span>
        </div>
        <span className="mt-3 inline-block rounded-sm px-3 py-1.5 text-xs font-semibold text-white" style={{ backgroundColor: shown }}>View quotation</span>
      </div>
      <p className="mt-1 text-[11px] text-ink-3">Preview of how the colour appears.</p>
    </fieldset>
  );
}

export function BusinessProfileForm({
  initial,
  hasLogo,
  logoVersion,
}: {
  initial: ProfileValues;
  hasLogo: boolean;
  logoVersion: number;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState<ProfileValues>(initial);
  // The values last saved (or loaded). Anything different from this is an unsaved change.
  const [saved, setSaved] = useState<ProfileValues>(initial);
  const dirty = isDirty(v, saved);
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const set = (k: keyof ProfileValues) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  // A valid GSTIN tells us the state: fill it in when the state is still empty.
  const setGstin = (val: string) =>
    setV((p) => {
      const code = isValidGstin(val) ? stateCodeOf(val.trim().toUpperCase()) : null;
      return { ...p, gstin: val, state: p.state === "" && code && GST_STATES[code] ? GST_STATES[code] : p.state };
    });

  // Ask before the browser closes or reloads the page, and before a link to another page of this site is followed.
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      if (!leavesThisPage(a.href, window.location.href)) return;
      if (!window.confirm("You have unsaved changes. Leave this page without saving?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    setErrors({});
    const sent = v;
    try {
      const res = await fetch("/api/business/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setSaved(sent);
        setStatus({ kind: "ok", text: "Saved. Your documents will use these details." });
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

  async function upload(file: File | undefined) {
    if (!file) return;
    setLogoError(null);
    setLogoBusy(true);
    try {
      // Shrink and convert the picture here so a big photo or a WebP is not turned away; the server checks everything again.
      const prepared = await prepareLogo(file);
      if (!prepared.ok) throw new Error(prepared.error);
      const body = new FormData();
      body.set("logo", prepared.file);
      const res = await fetch("/api/business/logo", { method: "POST", body });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "Could not upload the logo.");
      }
      router.refresh();
    } catch (e) {
      setLogoError(e instanceof Error ? e.message : "Could not upload the logo.");
    } finally {
      setLogoBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removeLogo() {
    setLogoBusy(true);
    setLogoError(null);
    try {
      const res = await fetch("/api/business/logo", { method: "DELETE" });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setLogoError("Could not remove the logo.");
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
      {/* Logo */}
      <section className="rounded-lg border border-border bg-surface p-5 shadow-sm">
        <h2 className="text-lg font-bold">Logo</h2>
        <p className="mt-1 text-xs text-ink-3">Appears at the top of your PDFs (quotations, proposals, invoices, receipts and statements). It saves as soon as you choose it.</p>

        <div className="mt-4 grid h-36 place-items-center overflow-hidden rounded-md border border-dashed border-border bg-canvas">
          {hasLogo ? (
            // eslint-disable-next-line @next/next/no-img-element -- private, session-protected image; next/image's optimiser cannot fetch it
            <img
              src={`/api/business/logo?v=${logoVersion}`}
              alt="Your business logo"
              className="max-h-28 max-w-[85%] object-contain"
            />
          ) : (
            <div className="px-4 text-center text-xs text-ink-3">
              <ImageUp className="mx-auto mb-2 size-6 text-ink-3" aria-hidden />
              No logo yet
            </div>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          id="logo-file"
          onChange={(e) => upload(e.target.files?.[0])}
        />
        <div className="mt-4 flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={logoBusy}
            onClick={() => fileRef.current?.click()}
          >
            {logoBusy ? "Working…" : hasLogo ? "Replace logo" : "Upload logo"}
          </Button>
          {hasLogo && (
            <Button variant="ghost" size="sm" disabled={logoBusy} onClick={removeLogo}>
              <Trash2 className="size-3.5" aria-hidden /> Remove
            </Button>
          )}
        </div>
        <p className="mt-3 text-xs text-ink-3">PNG, JPG or WebP. We resize it for you. A wide logo on a plain or transparent background looks best.</p>
        {hasLogo && (
          <div className="mt-4">
            <p className="text-xs font-medium text-ink-2">How it looks on a document</p>
            <div className="mt-1.5 flex items-center justify-between gap-3 rounded-md border border-border bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- private, session-protected image */}
              <img src={`/api/business/logo?v=${logoVersion}`} alt="" className="max-h-10 max-w-[55%] object-contain object-left" />
              <span className="min-w-0 truncate text-right text-[11px] text-ink-3">{v.businessName || "Your business"}</span>
            </div>
          </div>
        )}
        {logoError && (
          <p role="alert" className="mt-2 text-xs font-medium text-danger">
            {logoError}
          </p>
        )}
      </section>

      {/* Details */}
      <form data-profile-form onSubmit={save} className="@container rounded-lg border border-border bg-surface p-5 shadow-sm" noValidate>
        <h2 className="text-lg font-bold">Business details</h2>
        <p className="mt-1 text-xs text-ink-3">Shown on your documents so clients know who is quoting them.</p>

        <div className="mt-5 grid gap-4 @lg:grid-cols-2">
          <Field label="Business name *" name="businessName" value={v.businessName} onChange={set("businessName")} error={errors.businessName} placeholder="e.g. Sample Studio" className="@lg:col-span-2" maxLength={120} />
          <Field label="GSTIN" name="gstin" value={v.gstin} onChange={setGstin} error={errors.gstin} placeholder="15-character GST number" hint="Optional. Checked for typing mistakes." className="@lg:col-span-2" maxLength={15} />
          <Field label="Address" name="address" value={v.address} onChange={set("address")} error={errors.address} placeholder="Street, area" className="@lg:col-span-2" maxLength={300} />
          <Field label="City" name="city" value={v.city} onChange={set("city")} error={errors.city} maxLength={80} />
          <StateSelect value={v.state} onChange={set("state")} error={errors.state} warning={gstinStateWarning(v.gstin, v.state)} />
          <Field label="PIN code" name="pincode" value={v.pincode} onChange={set("pincode")} error={errors.pincode} inputMode="numeric" maxLength={6} />
          <Field label="Phone" name="phone" value={v.phone} onChange={set("phone")} error={errors.phone} inputMode="tel" maxLength={20} />
          <Field label="Business email" name="email" value={v.email} onChange={set("email")} error={errors.email} inputMode="email" maxLength={160} />
          <Field label="Website" name="website" value={v.website} onChange={set("website")} error={errors.website} inputMode="url" placeholder="yourdomain.com" maxLength={120} />
          <Field label="UPI ID" name="upiId" value={v.upiId} onChange={set("upiId")} error={errors.upiId} placeholder="name@bank" hint="Optional. Shows a Pay by UPI button and QR on your shared invoices, filled with the balance due. You record the payment yourself once it arrives." className="@lg:col-span-2" maxLength={100} />
          <AccentPicker value={v.accentColor} onChange={set("accentColor")} error={errors.accentColor} businessName={v.businessName} />
          <TextArea
            label="Payment details"
            value={v.paymentDetails}
            onChange={set("paymentDetails")}
            error={errors.paymentDetails}
            hint="Printed on every quotation. e.g. bank name, account number, IFSC, UPI ID. For clients abroad also add your SWIFT/BIC code and account number or IBAN."
            placeholder={"Bank: …\nA/c no: …\nIFSC: …\nUPI: …"}
            maxLength={600}
          />
          <TextArea
            label="Standard terms and conditions"
            value={v.defaultTerms}
            onChange={set("defaultTerms")}
            error={errors.defaultTerms}
            hint="Printed on every quotation, after your notes. Have a professional review wording that matters."
            placeholder="e.g. 50% advance, balance on delivery. Prices exclude third-party costs."
            maxLength={1500}
          />
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
          {status && (
            <p role="status" className={`text-sm font-medium ${status.kind === "ok" ? "text-success" : "text-danger"}`}>
              {status.text}
            </p>
          )}
        </div>
      </form>

      {dirty && (
        <div
          role="region"
          aria-label="Unsaved changes"
          className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-4 py-2.5 shadow-lg md:bottom-4 md:right-20"
        >
          <p className="text-sm font-medium text-ink">You have unsaved changes</p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => { setV(saved); setErrors({}); setStatus(null); }}>
              Discard
            </Button>
            <Button type="button" size="sm" disabled={saving} onClick={() => document.querySelector<HTMLFormElement>("form[data-profile-form]")?.requestSubmit()}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
