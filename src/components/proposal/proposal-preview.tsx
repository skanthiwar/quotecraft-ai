import { parseBody, printableSections, type ProposalSection } from "@/lib/proposal/sections";

/** On-screen version of the document. The PDF follows the same structure. */
export function ProposalPreview({
  businessName,
  clientName,
  title,
  sections,
}: {
  businessName: string;
  clientName: string;
  title: string;
  sections: ProposalSection[];
}) {
  const shown = printableSections(sections);

  return (
    <article
      aria-label="Proposal preview"
      className="rounded-md border border-border bg-white p-8 shadow-md sm:p-12"
    >
      <div className="flex items-start justify-between gap-4 border-b-2 border-ink pb-5">
        <div className="font-display text-xl font-extrabold">{businessName || "Your business"}</div>
        <div className="font-display text-2xl font-bold text-indigo">Proposal</div>
      </div>

      <div className="mt-6">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-3">Prepared for</div>
        <div className="mt-1 text-base font-semibold">{clientName || "Client name"}</div>
      </div>
      {title && <h2 className="mt-5 text-2xl font-bold">{title}</h2>}

      {shown.length === 0 ? (
        <p className="mt-10 text-sm text-ink-3">Write some content in the editor and it will appear here.</p>
      ) : (
        shown.map((s) => (
          <section key={s.id} className="mt-7">
            <h3 className="font-display text-base font-bold">{s.heading}</h3>
            <div className="mt-2 grid gap-2 text-sm leading-relaxed text-ink-2">
              {parseBody(s.body).map((b, i) =>
                b.type === "p" ? (
                  <p key={i}>{b.text}</p>
                ) : (
                  <ul key={i} className="list-disc pl-5">
                    {b.items.map((it, j) => (
                      <li key={j}>{it}</li>
                    ))}
                  </ul>
                ),
              )}
            </div>
          </section>
        ))
      )}
    </article>
  );
}
