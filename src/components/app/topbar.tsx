import { Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink } from "@/components/ui/button";
import { UserMenu } from "./user-menu";

export function Topbar() {
  return (
    <header className="sticky top-0 z-10 flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-4 pt-[env(safe-area-inset-top)] border-b border-border bg-canvas/85 px-4 backdrop-blur md:px-8">
      <form action="/search" role="search" className="relative hidden min-w-0 max-w-105 flex-1 md:block">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          type="search"
          name="q"
          maxLength={80}
          aria-label="Search documents and clients"
          placeholder="Search documents or clients…"
          className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm placeholder:text-ink-3"
        />
      </form>
      <span className="flex-1" />
      <Link
        href="/search"
        aria-label="Search"
        className="grid size-9 shrink-0 place-items-center rounded-sm text-ink-2 hover:bg-lavender-soft hover:text-ink md:hidden"
      >
        <Search className="size-5" aria-hidden />
      </Link>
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
