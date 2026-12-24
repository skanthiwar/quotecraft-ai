/** A labelled used/limit bar. */
export function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="rounded-md bg-lavender-soft px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-ink-2">{label}</span>
        <span className="num font-semibold text-ink">{used}{limit === null ? "" : ` / ${limit}`}{limit === null ? " (no cap)" : ""}</span>
      </div>
      {limit !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border" role="presentation">
          <div className={`h-full rounded-full ${pct >= 100 ? "bg-danger" : "bg-indigo"}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
