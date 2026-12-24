"use client";

import { useEffect, useState } from "react";

type DocType = "quotation" | "proposal" | "invoice" | "credit_note";

export type SaveStatus = "idle" | "saving" | "saved" | "dirty";

/**
 * Saves the current form to the signed-in user's account.
 * First save creates the document (POST) and puts its address in the URL;
 * later saves update it (PUT). The server recomputes every total, so nothing
 * here is trusted for money.
 */
export function useSaveDocument({
  type,
  basePath,
  initialId,
  initialNumber,
  payload,
}: {
  type: DocType;
  basePath: string;
  initialId?: string;
  initialNumber?: string | null;
  payload: object;
}) {
  const [id, setId] = useState(initialId);
  const [number, setNumber] = useState<string | null>(initialNumber ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const json = JSON.stringify(payload);
  // What the server last saw (or what the page started with). Any difference = unsaved changes.
  const [baseline, setBaseline] = useState(json);
  const changed = json !== baseline;

  const status: SaveStatus = saving ? "saving" : changed ? "dirty" : id ? "saved" : "idle";

  // Warn before closing the tab with unsaved work.
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  async function save() {
    setSaving(true);
    setError(null);
    const sent = json;
    try {
      const res = await fetch(id ? `/api/documents/${id}` : "/api/documents", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, ...JSON.parse(sent) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Could not save. Please try again.");
      setBaseline(sent);
      if (typeof data?.number === "string") setNumber(data.number);
      if (!id && data?.id) {
        setId(data.id);
        // Give the new document its own address without reloading the page.
        window.history.replaceState(null, "", `${basePath}/${data.id}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return { id, number, status, error, save };
}

export type SaveState = ReturnType<typeof useSaveDocument>;
