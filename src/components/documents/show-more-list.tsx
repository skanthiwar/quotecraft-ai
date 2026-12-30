"use client";

import { Children, useState, type ReactNode } from "react";

/**
 * A list that shows its first rows and a "Show more" button for the rest, so a long list does not mean a long scroll.
 * The rows are made on the server and arrive here as children; nothing is fetched on click, the rest is simply revealed.
 */
export function ShowMoreList({
  children,
  className,
  pageSize = 20,
  capNote,
}: {
  children: ReactNode;
  className?: string;
  pageSize?: number;
  /** Shown under the list when the list itself was cut off at the server (e.g. "the newest 100"). */
  capNote?: string;
}) {
  const items = Children.toArray(children);
  const [shown, setShown] = useState(pageSize);
  const visible = items.slice(0, shown);
  const remaining = items.length - visible.length;
  return (
    <>
      <ul className={className}>{visible}</ul>
      {items.length > pageSize && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p role="status" className="text-sm text-ink-3">
            Showing {visible.length} of {items.length}
          </p>
          {remaining > 0 && (
            <button
              type="button"
              onClick={() => setShown((n) => n + pageSize)}
              className="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink hover:bg-lavender-soft"
            >
              Show {Math.min(pageSize, remaining)} more
            </button>
          )}
        </div>
      )}
      {capNote && <p className="mt-2 text-xs text-ink-3">{capNote}</p>}
    </>
  );
}
