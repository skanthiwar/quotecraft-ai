import Link from "next/link";
import { statusLabels } from "@/components/ui/badge";
import type { DocumentType } from "@/db/schema/documents";
import { statusesFor, type StoredStatus } from "@/lib/documents/status";

/** Filter tabs for the list pages. Plain links, so they work without JavaScript. */
export function StatusFilter({ base, type, active }: { base: string; type: DocumentType; active: StoredStatus | null }) {
  const items: { key: StoredStatus | null; label: string }[] = [
    { key: null, label: "All" },
    ...statusesFor(type).map((s) => ({ key: s, label: statusLabels[s] })),
  ];
  return (
    <nav aria-label="Filter by status" className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {items.map(({ key, label }) => (
        <Link
          key={label}
          href={key ? `${base}?status=${key}` : base}
          aria-current={key === active ? "page" : undefined}
          className={`whitespace-nowrap rounded-full border px-3 py-1 text-[13px] font-semibold transition-colors ${
            key === active ? "border-indigo bg-indigo text-white" : "border-border bg-surface text-ink-2 hover:bg-lavender-soft"
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
