import type { ReactNode } from "react";

/** Small building blocks for long plain-language pages, so the privacy policy, terms and contact pages look and read the same. */
export function LegalPage({ title, updated, intro, children }: { title: string; updated?: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-5 py-12 sm:px-6 sm:py-16">
      <h1 className="text-3xl font-extrabold leading-tight sm:text-4xl">{title}</h1>
      {updated && <p className="mt-2 text-sm text-ink-3">Last updated: {updated}</p>}
      {intro && <div className="mt-5 text-base leading-relaxed text-ink-2">{intro}</div>}
      <div className="mt-8 grid gap-8">{children}</div>
    </article>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="mt-3 grid gap-3 break-words text-[15px] leading-relaxed text-ink-2">{children}</div>
    </section>
  );
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="grid list-disc gap-2 pl-5">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}
