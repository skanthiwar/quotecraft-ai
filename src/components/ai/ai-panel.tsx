"use client";

import { Sparkles } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { MAX_BRIEF, MIN_BRIEF } from "@/lib/ai/sections";
import type { AiStatus } from "@/lib/ai/status";

export interface AiResult {
  /** A short message to show after a successful draft. */
  notice?: string;
}

/**
 * Shared "describe the project, get a draft" box. The caller says what to do with the answer
 * (`run` posts to its own endpoint and applies the result). Money is never drafted by the AI.
 */
export function AiPanel({
  status,
  title,
  help,
  buttonLabel,
  endpoint,
  buildBody,
  onResult,
}: {
  status: AiStatus;
  title: string;
  help: string;
  buttonLabel: string;
  endpoint: string;
  buildBody: (brief: string) => unknown;
  /** Applies the server's answer to the editor and returns a message to show. */
  onResult: (data: Record<string, unknown>) => AiResult;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [usage, setUsage] = useState({ used: status.used, limit: status.limit });

  const left = Math.max(0, usage.limit - usage.used);
  const tooShort = brief.trim().length < MIN_BRIEF;

  async function run() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildBody(brief.trim())),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        if (data?.reason === "limit") setUsage((u) => ({ ...u, used: u.limit }));
        throw new Error(data?.error ?? "The AI could not help just now. Please try again in a minute.");
      }
      if (data.usage) setUsage(data.usage);
      setNotice(onResult(data).notice ?? "Done.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The AI could not help just now. Please try again in a minute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-6 rounded-lg border border-[#d9ddf5] bg-gradient-to-br from-[#EEF1FF] to-[#F5F0FF] p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo text-white">
          <Sparkles className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-base font-bold">{title}</h2>
          <p className="text-xs text-ink-2">{help}</p>
        </div>
        {status.enabled ? (
          <Button size="sm" variant={open ? "secondary" : "primary"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? "Close" : "Try it"}
          </Button>
        ) : (
          <span className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-ink-2">Not switched on yet</span>
        )}
      </div>

      {open && status.enabled && (
        <div className="mt-4 grid gap-3">
          <label htmlFor={id} className="grid gap-1.5 text-xs font-semibold text-ink-2">
            Describe the project in a few sentences
            <textarea
              id={id}
              className="min-h-28 w-full rounded-sm border border-border bg-surface px-3 py-2.5 text-sm font-normal leading-relaxed placeholder:text-ink-3"
              value={brief}
              maxLength={MAX_BRIEF}
              onChange={(e) => setBrief(e.target.value)}
              placeholder="e.g. A 6-page website for a family-run bakery in Pune, with online ordering and a simple way to update the menu. About 4 weeks."
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" disabled={busy || tooShort || left === 0} onClick={run}>
              <Sparkles className="size-4" aria-hidden />
              {busy ? "Writing…" : buttonLabel}
            </Button>
            <span className="text-xs text-ink-2">
              {left} of {usage.limit} AI drafts left this month
            </span>
            <span className="ml-auto text-[11px] text-ink-3 num">{brief.length.toLocaleString("en-IN")} / {MAX_BRIEF.toLocaleString("en-IN")}</span>
          </div>
          {tooShort && brief.length > 0 && <p className="text-xs text-ink-3">Add a little more detail (at least {MIN_BRIEF} characters).</p>}
          <p className="text-[11px] leading-relaxed text-ink-3">
            Only this description and your section headings are sent to our AI provider. Your name, email, clients and prices are not. Always read the draft before you send it. The AI never writes prices, payment or legal terms.
          </p>
          {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
          {notice && <p role="status" className="text-sm font-medium text-ink">{notice}</p>}
        </div>
      )}
    </section>
  );
}
