"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Two-step delete (a deleted document cannot be recovered), so a stray tap does no harm. */
export function DeleteDocumentButton({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
      if (res.status === 409) {
        // A page that was open before the document was numbered: say what to do instead.
        setError("Numbered: mark it Cancelled instead.");
        setBusy(false);
        setConfirming(false);
        return;
      }
      if (!res.ok && res.status !== 404) throw new Error();
      router.refresh();
    } catch {
      setError("Could not delete. Please try again.");
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <span className="inline-flex items-center gap-1.5">
        {error && <span role="alert" className="max-w-32 text-[11px] leading-tight text-danger-ink">{error}</span>}
        <Button variant="ghost" size="sm" aria-label={`Delete ${label}`} onClick={() => setConfirming(true)}>
          <Trash2 className="size-4" aria-hidden />
        </Button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5" role="group" aria-label={`Confirm deleting ${label}`}>
      <Button size="sm" variant="dark" disabled={busy} onClick={remove}>
        {busy ? "Deleting…" : "Delete"}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
        Cancel
      </Button>
      {error && <span role="alert" className="text-xs text-danger-ink">{error}</span>}
    </span>
  );
}
