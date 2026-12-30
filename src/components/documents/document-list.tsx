import { Copy, FileText, ReceiptIndianRupee } from "lucide-react";
import Link from "next/link";
import type { DocumentSummary } from "@/lib/documents/repo";
import { StatusBadge } from "@/components/ui/badge";
import { todayIst } from "@/lib/dates";
import { summaryStatus } from "@/lib/documents/status";
import { formatMoney } from "@/lib/money";
import { DeleteDocumentButton } from "./delete-document-button";
import { ShowMoreList } from "./show-more-list";

const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** The most documents a list page loads (see listDocuments). */
const LIST_CAP = 100;

const base = { quotation: "/quotations", proposal: "/proposals", invoice: "/invoices", credit_note: "/credit-notes" } as const;
const fallbackName = { quotation: "Untitled quotation", proposal: "Untitled proposal", invoice: "Untitled invoice", credit_note: "Untitled credit note" } as const;

/** Saved documents, newest first. `compact` hides the delete buttons (used on the dashboard). */
export function DocumentList({ docs, compact = false, irn = {} }: { docs: DocumentSummary[]; compact?: boolean; irn?: Record<string, "registered" | "cancelled" | "needed"> }) {
  const today = todayIst();
  return (
    <ShowMoreList
      className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-sm"
      capNote={docs.length >= LIST_CAP ? `These are the ${LIST_CAP} newest. Use Search to find older ones.` : undefined}
    >
      {docs.map((d) => {
        const Icon = d.type === "proposal" ? FileText : ReceiptIndianRupee;
        const name = d.title || fallbackName[d.type];
        return (
          <li key={d.id} className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4">
            <Link
              href={`${base[d.type]}/${d.id}`}
              className="group flex min-w-0 flex-1 items-center gap-3 sm:gap-4"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-md bg-lavender text-indigo">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-semibold group-hover:text-link">{name}</span>
                  <span className="shrink-0 max-[400px]:hidden">
                    <StatusBadge status={summaryStatus(d, today)} />
                  </span>
                  {irn[d.id] === "registered" && <span className="shrink-0 rounded-full bg-success-bg px-2 py-0.5 text-xs font-semibold text-success-ink">IRN</span>}
                  {irn[d.id] === "needed" && <span className="shrink-0 rounded-full bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning-ink">Needs IRN</span>}
                </span>
                <span className="mt-0.5 block truncate text-xs text-ink-3">
                  {[d.number, d.clientName || "No client yet", date.format(d.updatedAt)].filter(Boolean).join(" · ")}
                </span>
                <span className="mt-1 hidden max-[400px]:block">
                  <StatusBadge status={summaryStatus(d, today)} />
                </span>
                {/* On phones the total sits under the title so the title keeps its width. */}
                {d.totalMinor !== null && d.currency && (
                  <span className="num mt-1 block text-sm font-semibold sm:hidden">{formatMoney(d.totalMinor, d.currency)}</span>
                )}
              </span>
              {d.totalMinor !== null && d.currency && (
                <span className="num hidden shrink-0 text-right text-sm font-semibold sm:block">{formatMoney(d.totalMinor, d.currency)}</span>
              )}
            </Link>
            {!compact && (
              <span className="flex shrink-0 items-center">
                <Link
                  href={`${base[d.type]}/new?copy=${d.id}`}
                  aria-label={`Duplicate ${name}`}
                  title="Duplicate"
                  className="grid size-8 place-items-center rounded-sm text-ink-2 transition-colors hover:bg-lavender-soft hover:text-ink"
                >
                  <Copy className="size-4" aria-hidden />
                </Link>
                {/* An invoice or credit note with a number is part of a series without gaps: it is cancelled, not deleted. */}
                {(d.type === "invoice" || d.type === "credit_note") && d.number ? null : <DeleteDocumentButton id={d.id} label={name} />}
              </span>
            )}
          </li>
        );
      })}
    </ShowMoreList>
  );
}

export function EmptyDocuments({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-surface p-12 text-center">
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-2">{body}</p>
      <div className="mt-5 flex justify-center">{children}</div>
    </div>
  );
}
