import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// useState is forced from the test (in call order: the typed text, where the list is open, the highlighted row) so the open list can be
// seen without a browser. The keyboard and click behaviour is simple and is checked by hand in a real browser.
const force = vi.hoisted(() => ({ values: undefined as unknown[] | undefined, n: 0 }));
vi.mock("react", async (orig) => {
  const actual = await orig<typeof import("react")>();
  return {
    ...actual,
    useState: ((init: unknown) => {
      if (!force.values) return actual.useState(init as never);
      const v = force.values[force.n++ % force.values.length];
      return [v, () => {}];
    }) as unknown as typeof actual.useState,
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {} }), usePathname: () => "/dashboard" }));
vi.mock("next/link", () => ({ default: (p: { href: string; className?: string; children: unknown }) => createElement("a", { href: p.href, className: p.className }, p.children as never) }));
import { PAGE_ENTRIES, pagesForRole } from "@/lib/page-search";
import { SearchBox } from "./search-box";

const render = (value: string, opts: { open?: boolean; active?: number; role?: Parameters<typeof pagesForRole>[0]; variant?: "topbar" | "page" } = {}) => {
  force.values = [value, opts.open === false ? null : "/dashboard", opts.active ?? -1];
  force.n = 0;
  return renderToStaticMarkup(createElement(SearchBox, { pages: pagesForRole(opts.role ?? "owner", PAGE_ENTRIES), variant: opts.variant ?? "topbar" }));
};

describe("search box with page suggestions", () => {
  it("is a normal search form when nothing is typed (no list)", () => {
    const h = render("");
    expect(h).toContain('action="/search"');
    expect(h).toContain('name="q"');
    expect(h).toContain('role="combobox"');
    expect(h).toContain('aria-expanded="false"');
    expect(h).not.toContain("listbox");
  });
  it("typing 'home' offers the Overview, then the normal search", () => {
    const h = render("home");
    expect(h).toContain('role="listbox"');
    expect(h).toContain('aria-expanded="true"');
    expect(h).toContain("Go to");
    expect(h).toContain('href="/dashboard"');
    expect(h).toContain("Overview");
    expect(h).toContain("Search documents and clients for “home”");
    expect(h).toContain('href="/search?q=home"');
    expect(h).toContain("1 page suggested");
  });
  it("the highlighted row is announced to screen readers", () => {
    const h = render("home", { active: 0 });
    expect(h).toMatch(/aria-activedescendant="[^"]+-0"/);
    expect(h).toMatch(/aria-selected="true"/);
  });
  it("offers nothing (and no list) when nothing fits, or when the list was closed", () => {
    expect(render("zzzzqq")).not.toContain("listbox");
    expect(render("home", { open: false })).not.toContain("listbox");
  });
  it("only offers pages the role may open", () => {
    expect(render("proposal", { role: "accountant" })).not.toContain('href="/proposals"');
    expect(render("proposal", { role: "owner" })).toContain('href="/proposals"');
    expect(render("upgrade", { role: "member" })).not.toContain("/settings/billing");
  });
  it("what was typed is escaped where it is shown, and encoded in the search link", () => {
    const h = render("home<>\"");
    expect(h).toContain("Overview");
    expect(h).toContain("home&lt;&gt;&quot;");
    expect(h).toContain("/search?q=home%3C%3E%22");
    expect(h).not.toContain("home<>");
  });
  it("the page variant is taller and has the longer hint", () => {
    expect(render("", { variant: "page" })).toContain("h-11");
    expect(render("", { variant: "page" })).toContain("or a page like invoices");
  });
});
