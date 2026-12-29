"use client";

import { Download, FileCheck2, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export interface EinvoicePanelState {
  documentId: string;
  /** "invoice" or "credit note", for wording. */
  word: string;
  /** Plain advice, one per thing to fix. Empty when the file can be made. */
  problems: string[];
  record: null | { status: "registered" | "cancelled"; irn: string; ackNo: string; ackDateLabel: string; cancelledLabel: string | null; canCancel: boolean };
  /** A warning when the 30-day reporting window is close or passed. */
  lateWarning: string | null;
  canRecord: boolean;
}

const REASONS: [string, string][] = [["1", "Duplicate"], ["2", "Data entry mistake"], ["3", "Order cancelled"], ["4", "Other"]];
const field = "mt-1 w-full min-w-0 rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink";

/** The e-invoice section of an issued invoice or credit note: what to fix, the file to upload, where to paste the answer, and the lock. */
export function EinvoicePanel({ state, notApplicable = null }: { state: EinvoicePanelState; notApplicable?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [irn, setIrn] = useState("");
  const [ackNo, setAckNo] = useState("");
  const [ackDate, setAckDate] = useState("");
  const [qr, setQr] = useState("");
  const [reason, setReason] = useState("2");
  const [remarks, setRemarks] = useState("");
  const [confirm, setConfirm] = useState(false);

  async function send(url: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not save that. Please try again.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save that. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const rec = state.record;
  return (
    <section aria-labelledby="einv-panel-h" className="mb-5 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 id="einv-panel-h" className="flex items-center gap-2 text-sm font-bold">
        <FileCheck2 className="size-4 text-indigo" aria-hidden /> E-invoice (IRN)
        {rec?.status === "registered" && <span className="rounded-full bg-success-bg px-2 py-0.5 text-xs font-semibold text-success-ink">Registered</span>}
        {rec?.status === "cancelled" && <span className="rounded-full bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning-ink">IRN cancelled</span>}
      </h2>

      {notApplicable ? (
        <p className="mt-2 text-sm text-ink-2">{notApplicable}</p>
      ) : rec ? (
        <>
          <dl className="mt-3 grid min-w-0 gap-2 text-sm sm:grid-cols-[9rem_1fr]">
            <dt className="text-ink-3">IRN</dt>
            <dd className="break-all font-mono text-xs">{rec.irn}</dd>
            <dt className="text-ink-3">Acknowledgement</dt>
            <dd>No. {rec.ackNo}, {rec.ackDateLabel}</dd>
            {rec.cancelledLabel && (<><dt className="text-ink-3">Cancelled</dt><dd>{rec.cancelledLabel}</dd></>)}
          </dl>
          <p className="mt-3 flex items-start gap-2 text-sm text-ink-2">
            <Lock className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
            <span>This {state.word} is locked. Its figures, client, lines and dates can no longer change, because the portal holds a copy. The IRN and QR code print on the PDF{rec.status === "cancelled" ? " only while the IRN is live" : ""}. To correct a mistake, cancel the IRN within 24 hours or issue a credit note.</span>
          </p>
          {rec.status === "registered" && state.canRecord && rec.canCancel && (
            <div className="mt-4 rounded-md border border-border bg-canvas p-3">
              <p className="text-sm font-semibold">Cancelled it on the portal?</p>
              <p className="mt-1 text-xs text-ink-3">Cancel it on the portal first (allowed for 24 hours after the IRN was made), then record it here so this {state.word} can be cancelled.</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <label className="text-xs font-semibold text-ink-2">Reason
                  <select className={field} value={reason} onChange={(e) => setReason(e.target.value)} style={{ maxWidth: "100%" }}>
                    {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-ink-2">Remarks (optional)
                  <input className={field} value={remarks} maxLength={100} onChange={(e) => setRemarks(e.target.value)} />
                </label>
              </div>
              <label className="mt-2 flex items-start gap-2 text-sm text-ink-2">
                <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                <span>I have already cancelled this IRN on the e-invoice portal.</span>
              </label>
              <Button className="mt-2" size="sm" variant="secondary" disabled={busy || !confirm} onClick={() => send(`/api/documents/${state.documentId}/einvoice/cancel`, { reason, remarks, confirm })}>
                {busy ? "Saving…" : "Record the cancellation"}
              </Button>
            </div>
          )}
          {rec.status === "registered" && !rec.canCancel && <p className="mt-3 text-xs text-ink-3">The 24 hours for cancelling this IRN on the portal have passed. Issue a credit note to correct it.</p>}
        </>
      ) : state.problems.length > 0 ? (
        <>
          <p className="mt-2 text-sm text-ink-2">Fix these first. Then the file for the portal can be made.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
            {state.problems.map((p) => <li key={p} className="break-words">{p}</li>)}
          </ul>
        </>
      ) : (
        <>
          {state.lateWarning && <p role="status" className="mt-3 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-ink">{state.lateWarning}</p>}
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-ink-2">
            <li>Download the file below.</li>
            <li>On the government e-invoice portal, open e-invoice, then Bulk upload, and upload the file.</li>
            <li>The portal gives back the IRN, the acknowledgement number and date, and the signed QR code. Paste them here.</li>
          </ol>
          <a href={`/api/documents/${state.documentId}/einvoice`} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink hover:bg-lavender-soft">
            <Download className="size-4" aria-hidden /> Download e-invoice file
          </a>
          {state.canRecord ? (
            <div className="mt-4 grid min-w-0 gap-3">
              <label className="text-xs font-semibold text-ink-2">IRN (64 characters)
                <input className={`${field} font-mono`} value={irn} onChange={(e) => setIrn(e.target.value)} autoComplete="off" spellCheck={false} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-ink-2">Acknowledgement number
                  <input className={field} inputMode="numeric" value={ackNo} onChange={(e) => setAckNo(e.target.value)} autoComplete="off" />
                </label>
                <label className="text-xs font-semibold text-ink-2">Acknowledgement date and time
                  <input className={field} placeholder="2026-12-29 14:30:00" value={ackDate} onChange={(e) => setAckDate(e.target.value)} autoComplete="off" />
                </label>
              </div>
              <label className="text-xs font-semibold text-ink-2">Signed QR code
                <textarea className={`${field} font-mono text-xs`} rows={3} value={qr} onChange={(e) => setQr(e.target.value)} spellCheck={false} />
              </label>
              <div>
                <Button size="sm" disabled={busy || !irn.trim() || !ackNo.trim() || !ackDate.trim() || !qr.trim()} onClick={() => send(`/api/documents/${state.documentId}/einvoice`, { irn, ackNo, ackDate, signedQr: qr })}>
                  {busy ? "Checking…" : "Save the IRN"}
                </Button>
                <p className="mt-2 text-xs text-ink-3">We check that the IRN really belongs to this {state.word}. Saving it locks the {state.word}.</p>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-ink-3">Your role can download the file but not record the IRN.</p>
          )}
        </>
      )}
      {error && <p role="alert" className="mt-3 break-words rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
