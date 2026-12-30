import type { WorkspaceRole } from "@/db/schema/workspace";
import { can, type Action } from "@/lib/auth/permissions";

/**
 * "Go to" suggestions for the search box: typing a page's name, or a word people use for it ("home", "bill", "gst"), offers that
 * page. It only ever OFFERS a page (a link to click): it never redirects by itself, because a search for a client called
 * "Home Decor" must not throw the person to the Overview. A plain module (no "use client") shared by server and browser code.
 */
export interface PageEntry {
  href: string;
  label: string;
  /** One short line saying what is there. */
  hint: string;
  /** Other words people type for this page (lower case). The label itself is always matched too. */
  keywords: string[];
  /** The action the person's role needs for this page to be offered. Leave out for pages every role can open. */
  needs?: Action;
  /** Roles that never see this page in the menus (an accountant has no use for proposals or templates). */
  hiddenFor?: WorkspaceRole[];
}

export const PAGE_ENTRIES: readonly PageEntry[] = [
  { href: "/dashboard", label: "Overview", hint: "Your numbers and recent documents", keywords: ["home", "dashboard", "start", "summary"] },
  { href: "/proposals", label: "Proposals", hint: "Proposals you have written", keywords: ["proposal", "pitch"], hiddenFor: ["accountant"] },
  { href: "/quotations", label: "Quotations", hint: "Quotations with GST", keywords: ["quotation", "quote", "quotes", "estimate"] },
  { href: "/invoices", label: "Invoices", hint: "Tax invoices and payments", keywords: ["invoice", "bill", "bills", "receipt", "payment"] },
  { href: "/credit-notes", label: "Credit notes", hint: "Credit notes against invoices", keywords: ["credit note", "refund", "return"] },
  { href: "/clients", label: "Clients", hint: "Your clients and their balances", keywords: ["client", "customer", "customers", "portal", "statement"] },
  { href: "/expenses", label: "Expenses", hint: "Money you spent", keywords: ["expense", "spend", "spending", "cost", "vendor"] },
  { href: "/expenses/recurring", label: "Repeating expenses", hint: "Expenses that come back every month", keywords: ["recurring expense", "repeat expense", "monthly expense"], needs: "write" },
  { href: "/templates", label: "Templates", hint: "Saved line items and wording", keywords: ["template", "saved lines"], hiddenFor: ["accountant"] },
  { href: "/reports/overdue", label: "Unpaid invoices", hint: "Who owes you, most overdue first", keywords: ["unpaid", "overdue", "outstanding", "due", "reminder", "reminders", "receivable"] },
  { href: "/reports/gst", label: "GST sales register", hint: "Sales and tax for a period", keywords: ["gst", "tax", "register", "sales register", "csv"] },
  { href: "/reports/gstr1", label: "GSTR-1 preparation", hint: "Tables to help you file GSTR-1", keywords: ["gstr", "gstr1", "gstr-1", "filing", "return"] },
  { href: "/reports/profit", label: "Money in and out", hint: "Income, expenses and profit", keywords: ["profit", "income", "revenue", "cash", "money", "loss"] },
  { href: "/settings", label: "Settings", hint: "Business profile, team, numbering, your data", keywords: ["profile", "business", "logo", "gstin", "numbering", "team", "invite", "members", "activity", "export", "data", "colour", "color", "brand"] },
  { href: "/settings/billing", label: "Plan & billing", hint: "Your plan, usage and subscription", keywords: ["billing", "plan", "pro", "subscription", "subscribe", "upgrade", "trial", "price", "pricing"], needs: "billing" },
  { href: "/quotations/new", label: "New quotation", hint: "Start a quotation", keywords: ["create quotation", "add quotation", "new quote", "create quote"], needs: "write" },
  { href: "/invoices/new", label: "New invoice", hint: "Start an invoice", keywords: ["create invoice", "add invoice", "new bill"], needs: "write" },
  { href: "/proposals/new", label: "New proposal", hint: "Start a proposal", keywords: ["create proposal", "add proposal"], needs: "write", hiddenFor: ["accountant"] },
  { href: "/clients/new", label: "New client", hint: "Add a client", keywords: ["create client", "add client", "new customer"], needs: "write" },
  { href: "/expenses/new", label: "New expense", hint: "Record an expense", keywords: ["create expense", "add expense", "new spend"], needs: "write" },
];

/** The pages this role is allowed to see offered. */
export function pagesForRole(role: WorkspaceRole | undefined | null, entries: readonly PageEntry[] = PAGE_ENTRIES): PageEntry[] {
  return entries.filter((e) => (!e.needs || can(role, e.needs)) && !(role && e.hiddenFor?.includes(role)));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * How well one phrase fits what was typed. A page's own NAME scores: exact 100, starts with it 80, a word starts with it 60. The extra
 * words people use for it score: exact 100 (typing "home" is a clear ask for the Overview), starts with it 55, a word starts with it 45,
 * so a hidden word ("invite" for Settings) never outranks a page whose name actually matches ("Invoices"). Never a match in the middle of a word.
 */
function fit(phrase: string, q: string, isName: boolean): number {
  const p = norm(phrase);
  if (!p) return 0;
  if (p === q) return 100;
  if (p.startsWith(q)) return isName ? 80 : 55;
  if (p.split(" ").some((w) => w.startsWith(q))) return isName ? 60 : 45;
  return 0;
}

const best = (e: PageEntry, q: string) => Math.max(fit(e.label, q, true), ...e.keywords.map((k) => fit(k, q, false)));

/**
 * The best matching pages for what was typed, best first. Needs at least 2 letters so a single character does not offer half the
 * menu. Typing several words ("new inv") requires every word to fit somewhere in the page's label or words.
 */
export function matchPages(entries: readonly PageEntry[], query: string, limit = 5): PageEntry[] {
  const q = norm(query);
  if (q.length < 2) return [];
  const words = q.split(" ");
  return entries
    .map((e, i) => {
      const whole = best(e, q);
      // Each typed word must fit something on the page; the score is the weakest word, so "new inv" ranks "New invoice" well.
      const perWord = words.map((w) => best(e, w));
      const score = Math.max(whole, perWord.every((s) => s > 0) ? Math.min(...perWord) - 5 : 0);
      return { e, score, i };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.e);
}
