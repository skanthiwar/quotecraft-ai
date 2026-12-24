"use client";

import { LayoutTemplate } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Saves the LAST SAVED version of this document as a template (the server copies it; the client and dates are left out). */
export function SaveAsTemplate({ documentId, suggestedName }: { documentId: string; suggestedName: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(suggestedName.slice(0, 80));
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setState("saving");
    setError(null);
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fromDocumentId: documentId, name }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not save the template.");
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the template.");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <p role="status" className="text-sm text-success-ink">
        Template saved. <Link href="/templates" className="font-semibold underline">View templates</Link>
      </p>
    );
  }
  if (!open) {
    return (
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <LayoutTemplate className="size-4" aria-hidden /> Save as template
      </Button>
    );
  }
  return (
    <div className="flex w-full flex-col gap-2">
      <p className="text-xs text-ink-3">
        Copies the last saved version. The client and dates are left out. Check the title, notes and text for
        details that belong to this client.
      </p>
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
      <label className="sr-only" htmlFor={`tpl-${documentId}`}>Template name</label>
      <input
        id={`tpl-${documentId}`}
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        placeholder="Template name"
        className="h-8 min-w-0 rounded-sm border border-border bg-surface px-2.5 text-[13px] sm:w-56"
      />
      <span className="flex items-center gap-2">
        <Button size="sm" disabled={state === "saving" || !name.trim()} onClick={save}>
          {state === "saving" ? "Saving…" : "Save template"}
        </Button>
        <Button size="sm" variant="ghost" disabled={state === "saving"} onClick={() => setOpen(false)}>Cancel</Button>
      </span>
      {error && <span role="alert" className="text-xs text-danger-ink">{error}</span>}
    </div>
    </div>
  );
}
