import { Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { RoleSearchBox } from "./role-nav";
import { TeamBar } from "./team-bar";
import { UserMenu } from "./user-menu";

export function Topbar() {
  return (
    <header className="sticky top-0 z-10 flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-4 pt-[env(safe-area-inset-top)] border-b border-border bg-canvas/85 px-4 backdrop-blur md:px-8">
      <div className="hidden min-w-0 max-w-105 flex-1 md:block">
        {/* The plain box shows until the role is known; then the same box with "Go to" page suggestions. */}
        <Suspense
          fallback={
            <form action="/search" role="search" className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
              <input
                type="search"
                name="q"
                maxLength={80}
                aria-label="Search documents and clients"
                placeholder="Search documents, clients or pages…"
                className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm placeholder:text-ink-3"
              />
            </form>
          }
        >
          <RoleSearchBox />
        </Suspense>
      </div>
      <span className="flex-1" />
      <Link
        href="/search"
        aria-label="Search"
        className="grid size-9 shrink-0 place-items-center rounded-sm text-ink-2 hover:bg-lavender-soft hover:text-ink md:hidden"
      >
        <Search className="size-5" aria-hidden />
      </Link>
      <Suspense fallback={null}>
        <TeamBar />
      </Suspense>
      <Suspense fallback={<div className="size-8.5 rounded-full bg-lavender" aria-hidden />}>
        <UserMenu />
      </Suspense>
    </header>
  );
}
