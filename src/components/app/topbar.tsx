import { Search } from "lucide-react";
import { Suspense } from "react";
import { ButtonLink } from "@/components/ui/button";
import { UserMenu } from "./user-menu";

// Search is a visual placeholder for now; it gets real behaviour once
// documents and clients are saved.
export function Topbar() {
  return (
    <header className="sticky top-0 z-10 flex h-16 items-center gap-4 border-b border-border bg-canvas/85 px-4 backdrop-blur md:px-8">
      <div className="relative hidden min-w-0 max-w-105 flex-1 md:block">
        <Search
          className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3"
          aria-hidden
        />
        <input
          type="search"
          aria-label="Search documents or clients"
          placeholder="Search documents or clients…"
          className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm placeholder:text-ink-3"
        />
      </div>
      <span className="flex-1" />
      <ButtonLink href="/quotations/new" size="sm">
        <span>
          + New<span className="max-sm:hidden"> quotation</span>
        </span>
      </ButtonLink>
      <Suspense fallback={<div className="size-8.5 rounded-full bg-lavender" aria-hidden />}>
        <UserMenu />
      </Suspense>
    </header>
  );
}
