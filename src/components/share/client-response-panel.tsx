import { CheckCircle2, TriangleAlert, XCircle } from "lucide-react";
import { getDb } from "@/db";
import { formatMoney } from "@/lib/money";
import { listResponses } from "@/lib/share/respond";

const when = (d: Date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(d);

/**
 * What the client answered on the shared page, for the owner: who typed what, when, what the quotation was worth then, and a
 * warning if the quotation was edited after that. Shows nothing until a client has answered. The name is whatever the client
 * typed, so it is shown as a claim, not a verified identity.
 */
export async function ClientResponsePanel({ workspaceId, documentId, updatedAt }: { workspaceId: string; documentId: string; updatedAt: Date }) {
  const rows = await listResponses(getDb(), workspaceId, documentId, 5);
  if (rows.length === 0) return null;
  const [latest, ...earlier] = rows;
  const accepted = latest.action === "accepted";
  const money = (r: (typeof rows)[number]) => (r.totalMinor !== null && r.currency ? formatMoney(r.totalMinor, r.currency) : null);
  const edited = updatedAt.getTime() > latest.documentUpdatedAt.getTime() + 1000;
  return (
    <section aria-label="Client response" className={`mb-6 rounded-lg border p-5 shadow-sm ${accepted ? "border-success-ink/30 bg-success-bg" : "border-border bg-surface"}`}>
      <h2 className={`flex items-center gap-2 text-lg font-bold ${accepted ? "text-success-ink" : ""}`}>
        {accepted ? <CheckCircle2 className="size-5" aria-hidden /> : <XCircle className="size-5 text-ink-2" aria-hidden />}
        {accepted ? "Accepted by your client" : "Declined by your client"}
      </h2>
      <p className="mt-1 break-words text-sm">
        <strong>{latest.responderName}</strong> {accepted ? "accepted" : "declined"} this quotation on {when(latest.createdAt)}
        {money(latest) ? <> when it was worth <strong>{money(latest)}</strong></> : null}.
      </p>
      {latest.note && <p className="mt-2 whitespace-pre-line break-words rounded-md bg-surface/70 px-3 py-2 text-sm">{latest.note}</p>}
      {edited && (
        <p role="note" className="mt-3 flex items-start gap-2 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>This quotation was edited after your client answered. What they accepted is the version worth {money(latest) ?? "the earlier total"}. Check that your client agrees to any change.</span>
        </p>
      )}
      <p className="mt-3 text-xs text-ink-3">
        The name is what your client typed on the shared page; QuoteCraft does not verify who they are. {latest.ip ? `It came from address ${latest.ip}. ` : ""}Confirm important acceptances with your client. To let them answer again, set the status back to Sent.
      </p>
      {earlier.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink-2">Earlier answers ({earlier.length})</summary>
          <ul className="mt-2 space-y-1 text-ink-2">
            {earlier.map((r, i) => (
              <li key={i} className="break-words">
                {r.action === "accepted" ? "Accepted" : "Declined"} by {r.responderName} · {when(r.createdAt)}
                {money(r) ? ` · ${money(r)}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
