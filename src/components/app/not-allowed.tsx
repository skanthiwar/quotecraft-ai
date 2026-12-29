import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { roleLabels } from "@/lib/auth/permissions";
import type { WorkspaceRole } from "@/db/schema/workspace";

/** Shown instead of a page the person's role cannot use. The server refuses the actions too; this just explains. */
export function NotAllowed({ role, what }: { role: WorkspaceRole; what: string }) {
  return (
    <div role="alert" className="mx-auto mt-10 max-w-lg rounded-lg border border-border bg-surface p-6 text-center shadow-sm">
      <span className="mx-auto grid size-11 place-items-center rounded-md bg-warning-bg text-warning-ink">
        <ShieldAlert className="size-5" aria-hidden />
      </span>
      <h1 className="mt-4 text-xl font-bold">Not available for your role</h1>
      <p className="mt-2 text-sm text-ink-2">
        You are signed in as {roleLabels[role].toLowerCase()}, which cannot {what}. Ask the owner of the workspace if you need access.
      </p>
      <Link href="/dashboard" className={`${buttonClasses("secondary")} mt-5`}>Back to Overview</Link>
    </div>
  );
}

/** A thin strip on documents that a view-only role can open but not change. */
export function ViewOnlyBanner() {
  return (
    <p role="note" className="mb-5 rounded-lg border border-border bg-lavender-soft p-3 text-sm text-ink-2">
      You have view-only access, so you can read this and download the PDF, but not change it.
    </p>
  );
}
