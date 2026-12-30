"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { matchPages, type PageEntry } from "@/lib/page-search";

/**
 * The search box, with "Go to" suggestions for pages as you type ("home", "bill", "gst"). Suggestions are only offered, never forced:
 * Enter searches documents and clients exactly as before unless an arrow key has chosen a suggestion. Works with the keyboard
 * (arrows, Enter, Escape) and tells screen readers how many suggestions there are. `pages` is already limited to what this person's role may open.
 */
export function SearchBox({
  pages,
  variant,
  defaultValue = "",
  maxLength = 80,
}: {
  pages: PageEntry[];
  variant: "topbar" | "page";
  defaultValue?: string;
  maxLength?: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const listId = useId();
  const [value, setValue] = useState(defaultValue);
  // The list is open only on the page where it was opened, so it closes by itself once a suggestion has taken you elsewhere.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);
  const [active, setActive] = useState(-1);
  const matches = useMemo(() => matchPages(pages, value, 5), [pages, value]);
  const searchHref = `/search?q=${encodeURIComponent(value.trim())}`;
  const rows = matches.length + 1; // the suggestions, then "search documents and clients"
  const showing = open && matches.length > 0;

  const optionId = (i: number) => `${listId}-${i}`;
  const height = variant === "page" ? "h-11" : "h-10";

  return (
    <form
      action="/search"
      role="search"
      className="relative min-w-0"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
          setActive(-1);
        }
      }}
    >
      <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input
        type="search"
        name="q"
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        role="combobox"
        aria-expanded={showing}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showing && active >= 0 ? optionId(active) : undefined}
        aria-label="Search documents and clients, or jump to a page"
        placeholder={variant === "page" ? "e.g. Sample Retail, QT-2026-0001, website, or a page like invoices…" : "Search documents, clients or pages…"}
        className={`${height} w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm placeholder:text-ink-3`}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            setActive(-1);
          } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && matches.length > 0) {
            e.preventDefault();
            setOpen(true);
            setActive((a) => (e.key === "ArrowDown" ? (a + 1) % rows : (a <= 0 ? rows : a) - 1));
          } else if (e.key === "Enter" && showing && active >= 0 && active < matches.length) {
            e.preventDefault();
            router.push(matches[active].href);
            setOpen(false);
            if (variant === "topbar") setValue("");
          }
          // Enter with nothing chosen (or the "search" row) submits the form: the normal search.
        }}
      />
      <div role="status" className="sr-only">
        {showing ? `${matches.length} ${matches.length === 1 ? "page" : "pages"} suggested. Use the arrow keys, then Enter.` : ""}
      </div>
      {showing && (
        <ul id={listId} role="listbox" aria-label="Pages" onMouseDown={(e) => e.preventDefault()} className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-border bg-surface py-1 shadow-lg">
          <li role="presentation" className="px-3 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-3">Go to</li>
          {matches.map((m, i) => (
            <li key={m.href} id={optionId(i)} role="option" aria-selected={active === i}>
              <Link
                href={m.href}
                tabIndex={-1}
                onClick={() => {
                  setOpen(false);
                  if (variant === "topbar") setValue("");
                }}
                className={`flex min-h-11 flex-col justify-center px-3 py-1.5 ${active === i ? "bg-lavender-soft" : "hover:bg-lavender-soft"}`}
              >
                <span className="truncate text-sm font-semibold text-ink">{m.label}</span>
                <span className="truncate text-xs text-ink-3">{m.hint}</span>
              </Link>
            </li>
          ))}
          <li id={optionId(matches.length)} role="option" aria-selected={active === matches.length} className="border-t border-border">
            <Link
              href={searchHref}
              tabIndex={-1}
              onClick={() => setOpen(false)}
              className={`flex min-h-11 items-center px-3 py-1.5 text-sm text-ink-2 ${active === matches.length ? "bg-lavender-soft" : "hover:bg-lavender-soft"}`}
            >
              <span className="truncate">Search documents and clients for “{value.trim()}”</span>
            </Link>
          </li>
        </ul>
      )}
    </form>
  );
}
