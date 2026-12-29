"use client";

import { Hash } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Style = "calendar" | "financial";

/**
 * Chooses how NEW document numbers look. Numbers already issued never change. The examples are the real next invoice number
 * in each style (worked out on the server), so the owner sees exactly what they will get.
 */
export function NumberingForm({ style, examples, yearLabels }: { style: Style; examples: Record<Style, string>; yearLabels: Record<Style, string> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(next: Style) {
    if (next === style) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/numbering", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ style: next }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "We could not save that. Please try again.");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not save that. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const options: { value: Style; title: string; text: string }[] = [
    { value: "financial", title: "Financial year (April to March)", text: `Restarts at 0001 every 1 April. This year: ${yearLabels.financial}.` },
    { value: "calendar", title: "Calendar year (January to December)", text: `Restarts at 0001 every 1 January. This year: ${yearLabels.calendar}.` },
  ];

  return (
    <section aria-labelledby="numbering-h" className="mt-6 min-w-0 rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 id="numbering-h" className="flex items-center gap-2 text-sm font-bold">
        <Hash className="size-4 text-indigo" aria-hidden /> Document numbers
      </h2>
      <p className="mt-2 break-words text-sm text-ink-2">
        How new quotations, invoices, credit notes and receipts are numbered. Numbers you have already issued never change, and the number is picked when a quotation is first saved, and when an invoice or credit note is marked Sent (so a draft you throw away never leaves a gap).
      </p>
      <div role="radiogroup" aria-labelledby="numbering-h" className="mt-3 grid gap-2">
        {options.map((o) => {
          const on = style === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy}
              onClick={() => choose(o.value)}
              className={`min-w-0 rounded-md border p-3 text-left transition-colors disabled:opacity-60 ${on ? "border-indigo bg-lavender-soft" : "border-border bg-surface hover:border-indigo"}`}
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold">{o.title}</span>
                {on && <span className="rounded-full bg-success-bg px-2 py-0.5 text-xs font-semibold text-success-ink">In use</span>}
              </span>
              <span className="mt-1 block break-words text-sm text-ink-2">{o.text}</span>
              <span className="mt-1 block break-words text-sm text-ink-2">
                {on ? "Your next invoice: " : "Your next invoice would be: "}
                <strong className="num block whitespace-nowrap text-ink">{examples[o.value]}</strong>
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-ink-3">
        Financial-year numbers fit the 16 characters GST allows (up to 9,999 invoices a year). Switching part-way through a year gives two number series in that year, which GST filing allows; ask your accountant if you are unsure. Changing this has no effect on documents you have already made.
      </p>
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger-ink">{error}</p>}
    </section>
  );
}
