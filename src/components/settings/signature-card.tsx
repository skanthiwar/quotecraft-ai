"use client";

import { PenLine, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { prepareLogo } from "@/lib/business/logo-prepare";

/** The optional signature or stamp printed above "Authorised signatory" on invoices and credit notes. PDF only; it saves as soon as chosen. */
export function SignatureCard({ hasSignature, version }: { hasSignature: boolean; version: number }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepareLogo(file); // same shrink-and-convert as the logo; the server checks everything again
      if (!prepared.ok) throw new Error(prepared.error);
      const body = new FormData();
      body.set("signature", prepared.file);
      const res = await fetch("/api/business/signature", { method: "POST", body });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Could not upload the signature.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not upload the signature.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/business/signature", { method: "DELETE" });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setError("Could not remove the signature.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="signature" aria-labelledby="signature-h" className="mt-6 min-w-0 scroll-mt-24 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 id="signature-h" className="flex items-center gap-2 text-sm font-bold">
        <PenLine className="size-4 text-indigo" aria-hidden /> Signature or stamp
      </h2>
      <p className="mt-2 break-words text-sm text-ink-2">
        Optional. Printed above “Authorised signatory” on your invoice and credit note PDFs. It is not shown on quotations, proposals or the pages you share, so nobody can copy it from a link. It saves as soon as you choose it.
      </p>
      <div className="mt-3 grid h-28 max-w-sm place-items-center overflow-hidden rounded-md border border-dashed border-border bg-white">
        {hasSignature ? (
          // eslint-disable-next-line @next/next/no-img-element -- private, session-protected image
          <img src={`/api/business/signature?v=${version}`} alt="Your signature or stamp" className="max-h-24 max-w-[85%] object-contain" />
        ) : (
          <span className="px-4 text-center text-xs text-ink-3">No signature yet</span>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} aria-label="Choose a signature image" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? "Working…" : hasSignature ? "Replace signature" : "Upload signature"}
        </Button>
        {hasSignature && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={remove}>
            <Trash2 className="size-3.5" aria-hidden /> Remove
          </Button>
        )}
      </div>
      <p className="mt-2 text-xs text-ink-3">PNG, JPG or WebP. We resize it for you. A dark signature on a plain or transparent background looks best.</p>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-danger">{error}</p>}
    </section>
  );
}
