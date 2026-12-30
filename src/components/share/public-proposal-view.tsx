import { accentStyle } from "@/lib/brand/accent";
import { Download } from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { parseBody } from "@/lib/proposal/sections";
import type { PublicProposal } from "@/lib/share/public-proposal";
import { PublicLogo } from "./public-logo";
import { ViewBeacon } from "./view-beacon";

/** What a client sees when they open a shared proposal: the written sections and a PDF download. Read-only. */
export function PublicProposalView({ doc, token, beacon = true }: { doc: PublicProposal; token: string; beacon?: boolean }) {
  const p = doc.pdf;
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12" style={accentStyle(p.seller.accent)}>
      {beacon && <ViewBeacon token={token} />}
      <header className="mb-6">
        <PublicLogo src={p.seller.logo ? `/api/share/${token}/logo` : null} name={p.seller.name} />
        <p className="text-sm font-semibold text-ink-2">{p.seller.name}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-[28px] font-extrabold leading-tight tracking-tight">Proposal</h1>
          <StatusBadge status={doc.status} />
        </div>
        {p.title && <p className="mt-1 break-words text-lg text-ink-2">{p.title}</p>}
      </header>

      <section aria-label="Summary" className="mb-6 grid gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm sm:grid-cols-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-ink-2">Prepared for</p>
          <p className="mt-1 break-words font-semibold">{p.clientName}</p>
          {(p.clientDetails ?? []).map((l, i) => (
            <p key={i} className="break-words text-sm text-ink-2">{l}</p>
          ))}
        </div>
        <div className="flex flex-col gap-3 sm:items-end sm:text-right">
          <p className="text-sm">
            <span className="text-ink-2">Date </span>
            <span className="font-semibold">{p.issueDate}</span>
          </p>
          <a href={`/api/share/${token}/pdf`} download className={buttonClasses("primary", "md", "self-start sm:self-auto")}>
            <Download aria-hidden className="size-4" /> Download PDF
          </a>
        </div>
      </section>

      {p.sections.map((sec) => (
        <section key={sec.id} aria-label={sec.heading} className="mb-4 rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="mb-2 break-words text-lg font-bold">{sec.heading}</h2>
          {parseBody(sec.body).map((b, i) =>
            b.type === "p" ? (
              <p key={i} className="mb-2 whitespace-pre-line break-words text-sm leading-relaxed text-ink-2 last:mb-0">{b.text}</p>
            ) : (
              <ul key={i} className="mb-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-2 last:mb-0">
                {b.items.map((item, j) => (
                  <li key={j} className="break-words">{item}</li>
                ))}
              </ul>
            ),
          )}
        </section>
      ))}

      <footer className="mt-8 border-t border-border pt-4 text-center text-xs text-ink-3">
        {p.seller.details.length > 0 && <p className="mb-1">{p.seller.name} · {p.seller.details.join(" · ")}</p>}
        <p>Made with QuoteCraft AI. This page shows one proposal that {p.seller.name} shared with you.</p>
      </footer>
    </main>
  );
}
