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
  const [error, setError] = useState(false);

  async function remove() {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error();
      router.refresh();
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <Button variant="ghost" size="sm" aria-label={`Delete ${label}`} onClick={() => setConfirming(true)}>
        <Trash2 className="size-4" aria-hidden />
      </Button>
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
      {error && <span role="alert" className="text-xs text-danger-ink">Failed</span>}
    </span>
  );
}
