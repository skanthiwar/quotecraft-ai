import { FileText, ReceiptIndianRupee } from "lucide-react";
import type { TemplateType } from "@/db/schema/documents";
import { ButtonLink } from "@/components/ui/button";
import { DeleteTemplateButton } from "./delete-template-button";

const base = { quotation: "/quotations/new", proposal: "/proposals/new" } as const;

export interface Card {
  id: string;
  type: TemplateType;
  name: string;
  description: string;
  own: boolean;
}

function TemplateCard({ t }: { t: Card }) {
  const Icon = t.type === "quotation" ? ReceiptIndianRupee : FileText;
  return (
    <li className="flex min-w-0 flex-col rounded-lg border border-border bg-surface p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-lavender text-indigo">
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-semibold">{t.name}</h3>
          <p className="mt-0.5 text-xs capitalize text-ink-3">{t.type}</p>
        </div>
      </div>
      {t.description && <p className="mt-3 text-sm text-ink-2">{t.description}</p>}
      <div className="mt-4 flex items-center justify-between gap-2 pt-1">
        <ButtonLink size="sm" href={`${base[t.type]}?template=${encodeURIComponent(t.id)}`}>Use template</ButtonLink>
        {t.own && <DeleteTemplateButton id={t.id} label={t.name} />}
      </div>
    </li>
  );
}

export function Group({ title, items, empty }: { title: string; items: Card[]; empty?: string }) {
  return (
    <section className="mt-8 first:mt-0" aria-label={title}>
      <h2 className="mb-3 text-lg font-bold">{title}</h2>
      {items.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((t) => <TemplateCard key={t.id} t={t} />)}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-border bg-surface p-6 text-sm text-ink-2">{empty}</p>
      )}
    </section>
  );
}

