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
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[28px] font-bold leading-tight">{title}</h1>
        {description && <p className="mt-1 text-xs text-ink-3">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}

// Shown on pages whose feature is not built yet. Honest, not fake data.
export function ComingSoon({ milestone }: { milestone: string }) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-surface p-10 text-center text-sm text-ink-2">
      This section is planned for milestone <strong>{milestone}</strong>.
    </div>
  );
}
