import type { InputHTMLAttributes, ReactNode } from "react";

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-7 shadow-md">
      <h1 className="text-2xl font-bold">{title}</h1>
      {subtitle && <p className="mt-1.5 text-sm text-ink-2">{subtitle}</p>}
      <div className="mt-6">{children}</div>
    </div>
  );
}

export function TextField({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="grid gap-1.5 text-xs font-semibold text-ink-2">
      {label}
      <input
        {...props}
        className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm font-normal text-ink placeholder:text-ink-3 hover:border-[#c9cee0]"
      />
    </label>
  );
}

export function FormMessage({ kind, children }: { kind: "error" | "success"; children: ReactNode }) {
  return (
    <p
      role={kind === "error" ? "alert" : "status"}
      className={`rounded-sm px-3 py-2 text-sm ${
        kind === "error" ? "bg-danger-bg text-danger-ink" : "bg-success-bg text-success-ink"
      }`}
    >
      {children}
    </p>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex h-11 w-full items-center justify-center rounded-sm bg-indigo text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-hover disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "Please wait…" : children}
    </button>
  );
}
