"use client";

import { ShieldAlert } from "lucide-react";
import { useState } from "react";
import { FILTERS, buildActivity, countsByFilter, itemTotal, takeItems, type ActivityFilter, type ActivityInput } from "@/lib/activity-view";

const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const SHORT = 8;

/** The owner's own trail of what happened in the account. Newest first, grouped by day, short until asked for more. */
export function ActivityLog({ rows, now }: { rows: ActivityInput[]; now: string }) {
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const counts = countsByFilter(rows);
  const days = buildActivity(rows, filter, new Date(now));
  const total = itemTotal(days);
  const shown = showAll ? days : takeItems(days, SHORT);

  return (
    <section aria-label="Recent activity" className="mt-8 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-lg font-bold">Recent activity</h2>
      <p className="mt-1 text-xs text-ink-3">
        What happened in your account lately, including sign-ins. Times are India time (IST). If you see something you do not recognise, change your password.
      </p>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-ink-2">Nothing yet. Your actions will appear here.</p>
      ) : (
        <>
          <div role="group" aria-label="Filter activity" className="mt-4 flex flex-wrap gap-2">
            {FILTERS.map((f) => {
              const on = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setFilter(f.id);
                    setShowAll(false);
                  }}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${on ? "border-indigo bg-indigo text-white" : "border-border bg-surface text-ink-2 hover:bg-lavender-soft"}`}
                >
                  {f.label}
                  <span className={`num ${on ? "text-white/80" : "text-ink-3"}`}>{counts[f.id]}</span>
                </button>
              );
            })}
          </div>

          {total === 0 ? (
            <p className="mt-4 text-sm text-ink-2">Nothing of this kind yet.</p>
          ) : (
            <div className="mt-2">
              {shown.map((d) => (
                <div key={d.label + d.items[0].key}>
                  <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-ink-3">{d.label}</h3>
                  <ul className="mt-1 divide-y divide-border">
                    {d.items.map((r) => (
                      <li key={r.key} className="flex items-start gap-3 py-2.5 text-sm">
                        <span className="mt-0.5 w-16 shrink-0 text-xs text-ink-3 num">{time.format(new Date(r.at))}</span>
                        <span className="min-w-0 flex-1 break-words">
                          {r.security && <ShieldAlert className="mr-1.5 inline size-3.5 text-warning-ink" aria-label="Security event" />}
                          {r.summary}
                          {r.count > 1 && <span className="ml-2 rounded-full bg-lavender-soft px-2 py-0.5 text-xs font-semibold text-ink-2 num">×{r.count}</span>}
                          {r.ip && <span className="ml-2 text-xs text-ink-3">from {r.ip}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {total > SHORT && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
              className="mt-3 inline-flex min-h-10 items-center rounded-md border border-border bg-surface px-4 text-sm font-semibold text-ink hover:bg-lavender-soft"
            >
              {showAll ? "Show fewer" : `Show all ${total}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
