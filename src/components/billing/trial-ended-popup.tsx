"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { WHAT_STAYS_YOURS, whatChangesOnFree } from "@/lib/billing/free-plan-text";
import { SubscribeButton } from "./subscribe-button";

const KEY = "qc-trial-popup-dismissed";
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};
const readSaved = () => {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};

/**
 * Shown once a day after the free trial has ended. It is a polite prompt, not a lock: "Not now" closes it
 * until tomorrow, and the app keeps working on the Free plan's limits (data export is always available).
 */
export function TrialEndedPopup({ today, priceInr }: { today: string; priceInr: number }) {
  const [closed, setClosed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // "__server__" while rendering on the server, so the popup only ever appears after the browser has checked.
  const saved = useSyncExternalStore(subscribe, readSaved, () => "__server__");
  const open = !closed && saved !== "__server__" && saved !== today;

  useEffect(() => {
    if (!open) return;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dismiss();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function dismiss() {
    try {
      localStorage.setItem(KEY, today);
    } catch {}
    setClosed(true);
  }

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-3 sm:items-center" onClick={dismiss}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="trial-ended-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="max-h-full w-full max-w-md overflow-y-auto rounded-lg border border-border bg-surface p-5 shadow-lg outline-none"
      >
        <h2 id="trial-ended-title" className="text-lg font-bold text-ink">Your free trial has ended</h2>
        <p className="mt-2 text-sm text-ink-2">Thank you for trying QuoteCraft AI. Without a subscription your account moves to the Free plan.</p>
        <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-3">What changes</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink-2">
          {whatChangesOnFree().map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-3">What stays yours</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink-2">
          {WHAT_STAYS_YOURS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-ink-2">
          Pro is ₹{priceInr} a month: unlimited new documents, more AI drafts and up to 20 repeating invoices. You can cancel any time.
        </p>
        <div className="mt-4 flex flex-wrap items-start gap-3">
          <SubscribeButton label="Subscribe to Pro" />
          <button type="button" onClick={dismiss} className="min-h-11 rounded-md px-3 text-sm font-semibold text-ink-2 hover:text-ink">Not now</button>
        </div>
        <p className="mt-3 text-xs text-ink-3">
          <Link href="/settings/billing" onClick={dismiss} className="font-semibold text-link hover:text-link-hover hover:underline">Compare plans</Link>
          {" · "}
          <Link href="/settings" onClick={dismiss} className="font-semibold text-link hover:text-link-hover hover:underline">Download your data</Link>
        </p>
      </div>
    </div>
  );
}
