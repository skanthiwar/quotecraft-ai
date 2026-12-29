"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FileText, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { billMimeLabels, formatBytes, type BillMime } from "@/lib/expenses/bill";
import { uploadBill } from "./prepare-bill-file";

export interface BillSummary {
  mime: BillMime;
  fileName: string;
  sizeBytes: number;
}

/**
 * The bill (photo or PDF) of one expense. On an expense that already exists, choosing a file attaches it at once. On a new expense there is
 * nothing to attach to yet, so the chosen file is handed to the form (onPick) and sent right after the expense is saved.
 */
export function BillBox({
  expenseId,
  bill,
  canWrite = true,
  canDelete = true,
  picked,
  onPick,
}: {
  expenseId?: string;
  bill?: BillSummary | null;
  canWrite?: boolean;
  canDelete?: boolean;
  picked?: File | null;
  onPick?: (f: File | null) => void;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    e.target.value = "";
    setError(null);
    if (!f) return;
    if (!expenseId) {
      onPick?.(f);
      return;
    }
    setBusy(true);
    const problem = await uploadBill(expenseId, f);
    setBusy(false);
    if (problem) setError(problem);
    else router.refresh();
  }

  async function remove() {
    if (!expenseId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/expenses/${expenseId}/bill`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error();
      router.refresh();
    } catch {
      setError("Could not remove the bill.");
    } finally {
      setBusy(false);
    }
  }

  const src = expenseId ? `/api/expenses/${expenseId}/bill?v=${bill?.sizeBytes ?? 0}` : "";
  return (
    <div className="rounded-md border border-border bg-canvas p-3 @lg:col-span-2">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-2">
        <Paperclip aria-hidden className="size-3.5" /> Bill (photo or PDF)
      </p>
      {bill ? (
        <div className="mt-2 grid gap-2">
          {bill.mime !== "application/pdf" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="The bill for this expense" className="max-h-64 w-auto max-w-full rounded-sm border border-border bg-surface object-contain" />
          )}
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <FileText aria-hidden className="size-4 shrink-0 text-ink-3" />
            <a href={src} {...(bill.mime === "application/pdf" ? { download: bill.fileName || "bill.pdf" } : { target: "_blank", rel: "noopener" })} className="min-w-0 break-all font-semibold text-link hover:text-link-hover hover:underline">
              {bill.mime === "application/pdf" ? "Download the bill" : "Open the bill"}
            </a>
            <span className="text-xs text-ink-3">{billMimeLabels[bill.mime]}, {formatBytes(bill.sizeBytes)}</span>
          </p>
        </div>
      ) : picked ? (
        <p className="mt-2 break-all text-sm">{picked.name} <span className="text-xs text-ink-3">will be attached when you save.</span></p>
      ) : (
        <p className="mt-2 text-xs text-ink-3">{canWrite ? "Keep the bill with the expense so your accountant can see it. JPG, PNG or PDF, up to 1 MB." : "No bill attached."}</p>
      )}
      {canWrite && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input ref={input} type="file" accept="image/jpeg,image/png,application/pdf" onChange={choose} className="sr-only" aria-label="Choose a bill" disabled={busy} />
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Working…" : bill || picked ? "Replace bill" : "Attach a bill"}
          </Button>
          {picked && !expenseId && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onPick?.(null)}>
              Remove
            </Button>
          )}
          {bill && expenseId && canDelete && (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={remove}>
              Remove bill
            </Button>
          )}
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-danger">{error}</p>}
    </div>
  );
}
