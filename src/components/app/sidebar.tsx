"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { navItems } from "./nav-items";

// Client component only because it needs the current URL to highlight
// the active item. Everything else in the shell stays a server component.
export function Sidebar({ allowed }: { allowed?: string[] }) {
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 hidden h-screen w-62 flex-none flex-col gap-1 border-r border-border bg-surface p-3.5 md:flex">
      <div className="border-b border-border px-2.5 pb-5 pt-1">
        <Logo />
      </div>
      <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">Workspace</p>

      <nav aria-label="Main" className="flex flex-col gap-1">
        {navItems.filter((n) => !allowed || allowed.includes(n.href)).map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`relative flex items-center gap-3 rounded-sm px-3 py-2.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-lavender-soft text-ink"
                  : "text-ink-2 hover:bg-lavender-soft hover:text-ink"
              }`}
            >
              {active && <span className="absolute inset-y-2 left-0 w-0.75 bg-gold" aria-hidden />}
              <Icon className={`size-4.5 ${active ? "text-gold-ink" : ""}`} aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>

      <div
        className="mt-auto rounded-md border border-border bg-gold-soft p-3.5 text-xs text-ink-2"
      >
        <strong className="text-ink">Free beta</strong>
        <p className="mt-1">Plans and AI credits arrive after the private beta.</p>
      </div>
    </aside>
  );
}
