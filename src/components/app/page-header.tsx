import { Hammer } from "lucide-react";
import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[30px] font-extrabold leading-tight tracking-tight">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// Shown on pages whose feature is not built yet. Honest, not fake data.
export function ComingSoon({ milestone }: { milestone: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-surface p-12 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-full bg-lavender text-indigo">
        <Hammer className="size-5" aria-hidden />
      </span>
      <h2 className="mt-4 text-lg font-bold">On the way</h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-2">
        This section is planned for milestone <strong className="text-ink">{milestone}</strong>.
      </p>
    </div>
  );
}
