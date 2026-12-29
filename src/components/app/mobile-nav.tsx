"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { navItems } from "./nav-items";

// Bottom tab bar for screens narrower than 768px (md breakpoint).
export function MobileNav({ allowed }: { allowed?: string[] }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {navItems.filter((n) => !n.desktopOnly && (!allowed || allowed.includes(n.href))).map(({ href, label, shortLabel, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0.5 py-2 text-[10px] font-medium max-[380px]:text-[8.5px] max-[340px]:text-[7.5px] ${
              active ? "text-indigo" : "text-ink-3"
            }`}
          >
            <Icon className="size-5" aria-hidden />
            <span className="max-w-full truncate" aria-label={label}>{shortLabel ?? label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
