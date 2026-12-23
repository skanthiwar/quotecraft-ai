"use client";

import { Check, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SaveState } from "./use-save-document";

const text = {
  idle: "Not saved yet",
  saving: "Saving…",
  saved: "All changes saved",
  dirty: "Unsaved changes",
} as const;

/** Save button plus an honest status line. Shared by the quotation and proposal screens. */
export function SaveControls({ state, className = "" }: { state: SaveState; className?: string }) {
  const { status, error, save, id } = state;
  return (
    <div className={className}>
      <Button
        variant="secondary"
        className="w-full justify-center"
        disabled={status === "saving" || status === "saved"}
        onClick={save}
      >
        {status === "saved" ? <Check className="size-4 text-success" aria-hidden /> : <Save className="size-4" aria-hidden />}
        {status === "saving" ? "Saving…" : id ? "Save changes" : "Save to my account"}
      </Button>
      <p
        role="status"
        className={`mt-2 text-xs ${status === "dirty" ? "font-medium text-warning-ink" : status === "saved" ? "text-success-ink" : "text-ink-3"}`}
      >
        {text[status]}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
