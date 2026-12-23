"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { navItems } from "./nav-items";

// Client component only because it needs the current URL to highlight
// the active item. Everything else in the shell stays a server component.
export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 hidden h-screen w-62 flex-none flex-col gap-1 bg-ink p-3.5 md:flex">
      <div className="px-2.5 pb-5 pt-1">
        <Logo light />
      </div>

      <nav aria-label="Main" className="flex flex-col gap-1">
        {navItems.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-sm px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-white/10 text-white"
                  : "text-[#aeb5cc] hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon className="size-[18px]" aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto rounded-md bg-white/5 p-3.5 text-xs text-[#aeb5cc]">
        <strong className="text-white">Free beta</strong>
        <p className="mt-1">Plans and AI credits arrive after the private beta.</p>
      </div>
    </aside>
  );
}
