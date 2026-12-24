import { ShieldAlert } from "lucide-react";
import type { AuditRow } from "@/lib/audit";

const when = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

const SECURITY = new Set(["auth.sign_in_failed", "auth.locked", "auth.password_reset_requested", "auth.password_reset"]);

/** The owner's own trail of what happened in the account. Newest first. */
export function ActivityLog({ rows }: { rows: AuditRow[] }) {
  return (
    <section aria-label="Recent activity" className="mt-8 rounded-lg border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-lg font-bold">Recent activity</h2>
      <p className="mt-1 text-xs text-ink-3">
        What happened in your account lately, including sign-ins. If you see something you do not recognise, change your password.
      </p>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-ink-2">Nothing yet. Your actions will appear here.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3 py-2.5 text-sm">
              <span className="mt-0.5 w-28 shrink-0 text-xs text-ink-3 num">{when.format(r.createdAt)}</span>
              <span className="min-w-0 flex-1 break-words">
                {SECURITY.has(r.action) && <ShieldAlert className="mr-1.5 inline size-3.5 text-warning-ink" aria-label="Security event" />}
                {r.summary}
                {r.ip && <span className="ml-2 text-xs text-ink-3">from {r.ip}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
