import { describe, expect, it } from "vitest";
import { PAGE_ENTRIES, matchPages, pagesForRole } from "./page-search";
import { allowedNavHrefs, navItems } from "@/components/app/nav-items";
import { PERMISSIONS } from "@/lib/auth/permissions";

const owner = pagesForRole("owner");
const hrefs = (q: string, role: Parameters<typeof pagesForRole>[0] = "owner", limit = 5) => matchPages(pagesForRole(role), q, limit).map((e) => e.href);

describe("page suggestions", () => {
  it("home, dashboard and overview all offer the Overview first", () => {
    for (const q of ["home", "Home", "dashboard", "over", "OVERVIEW"]) expect(hrefs(q)[0], q).toBe("/dashboard");
  });
  it("the names people use find the right page", () => {
    expect(hrefs("proposal")[0]).toBe("/proposals");
    expect(hrefs("quote")[0]).toBe("/quotations");
    expect(hrefs("quotations")[0]).toBe("/quotations");
    expect(hrefs("invoice")[0]).toBe("/invoices");
    expect(hrefs("bill")[0]).toBe("/invoices");
    expect(hrefs("client")[0]).toBe("/clients");
    expect(hrefs("expense")[0]).toBe("/expenses");
    expect(hrefs("unpaid")[0]).toBe("/reports/overdue");
    expect(hrefs("overdue")[0]).toBe("/reports/overdue");
    expect(hrefs("gstr")[0]).toBe("/reports/gstr1");
    expect(hrefs("gst")[0]).toBe("/reports/gst");
    expect(hrefs("profit")[0]).toBe("/reports/profit");
    expect(hrefs("template")[0]).toBe("/templates");
    expect(hrefs("logo")[0]).toBe("/settings");
    expect(hrefs("upgrade")[0]).toBe("/settings/billing");
    expect(hrefs("subscription")[0]).toBe("/settings/billing");
  });
  it("several words narrow it: 'new inv' and 'add client' find the create pages", () => {
    expect(hrefs("new inv")[0]).toBe("/invoices/new");
    expect(hrefs("create quote")[0]).toBe("/quotations/new");
    expect(hrefs("add client")[0]).toBe("/clients/new");
    expect(hrefs("new expense")[0]).toBe("/expenses/new");
  });
  it("a page whose NAME fits comes before one that only has a matching hidden word", () => {
    const r = hrefs("inv");
    expect(r[0]).toBe("/invoices");
    expect(r.indexOf("/reports/overdue")).toBeLessThan(r.indexOf("/settings")); // Unpaid invoices (name) before Settings (word: invite)
    expect(r.indexOf("/invoices/new")).toBeLessThan(r.indexOf("/settings"));
    expect(hrefs("home")[0]).toBe("/dashboard"); // an exact hidden word is still a clear ask
  });
  it("ignores case, punctuation and extra spaces", () => {
    expect(hrefs("  GSTR-1 ")[0]).toBe("/reports/gstr1");
    expect(hrefs("plan & billing")[0]).toBe("/settings/billing");
  });
  it("needs two letters, and nonsense offers nothing", () => {
    expect(hrefs("h")).toEqual([]);
    expect(hrefs("")).toEqual([]);
    expect(hrefs("zzzzqq")).toEqual([]);
    expect(hrefs("<script>")).toEqual([]);
  });
  it("never offers more than the limit, and never the same page twice", () => {
    const r = hrefs("in", "owner", 3);
    expect(r.length).toBeLessThanOrEqual(3);
    expect(new Set(hrefs("e", "owner", 50)).size).toBe(hrefs("e", "owner", 50).length);
    const many = hrefs("ex", "owner", 50);
    expect(new Set(many).size).toBe(many.length);
  });
});

describe("what each role is offered", () => {
  it("an accountant is not offered proposals, templates, billing or any 'new' page", () => {
    const all = pagesForRole("accountant").map((e) => e.href);
    for (const h of ["/proposals", "/templates", "/settings/billing", "/quotations/new", "/invoices/new", "/clients/new", "/expenses/new", "/proposals/new", "/expenses/recurring"]) expect(all).not.toContain(h);
    expect(all).toContain("/reports/gst");
    expect(hrefs("proposal", "accountant")).not.toContain("/proposals");
    expect(hrefs("new inv", "accountant")).toEqual([]);
  });
  it("a member can create things but is not offered billing", () => {
    const all = pagesForRole("member").map((e) => e.href);
    expect(all).toContain("/invoices/new");
    expect(all).not.toContain("/settings/billing");
  });
  it("only the owner is offered Plan & billing", () => {
    for (const role of ["owner", "admin", "member", "accountant"] as const) expect(pagesForRole(role).some((e) => e.href === "/settings/billing"), role).toBe(role === "owner");
  });
  it("no role is offered a page its menus hide", () => {
    for (const role of ["owner", "admin", "member", "accountant"] as const) {
      const allowed = new Set(allowedNavHrefs(role));
      for (const n of navItems) if (!allowed.has(n.href)) expect(pagesForRole(role).map((e) => e.href), `${role} ${n.href}`).not.toContain(n.href);
    }
  });
  it("an unknown or missing role is offered nothing that needs a permission", () => {
    const none = pagesForRole(undefined).map((e) => e.href);
    expect(none).not.toContain("/invoices/new");
    expect(none).not.toContain("/settings/billing");
  });
});

describe("the page list itself", () => {
  it("has unique links and every menu item is searchable", () => {
    const h = PAGE_ENTRIES.map((e) => e.href);
    expect(new Set(h).size).toBe(h.length);
    for (const n of navItems) expect(h, n.href).toContain(n.href);
    expect(owner.length).toBe(PAGE_ENTRIES.length);
  });
  it("every link is an in-app path (no external or script links)", () => {
    for (const e of PAGE_ENTRIES) expect(e.href).toMatch(/^\/[a-z0-9\-/]*$/);
  });
  it("roles are all known (guards the permission table import)", () => {
    expect(Object.keys(PERMISSIONS)).toEqual(["owner", "admin", "member", "accountant"]);
  });
});
