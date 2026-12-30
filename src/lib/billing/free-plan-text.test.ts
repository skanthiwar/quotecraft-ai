import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FreePlanUsageStrip } from "@/components/billing/free-plan-usage";
import { PLANS } from "./plans";
import { WHAT_STAYS_YOURS, freeUsageSummary, usageLevel, whatChangesOnFree } from "./free-plan-text";

vi.mock("next/link", () => ({ default: (p: { href: string; className?: string; children: unknown }) => createElement("a", { href: p.href, className: p.className }, p.children as never) }));

describe("Free plan wording follows the real limits", () => {
  it("every number in the text comes from the plan table", () => {
    const t = whatChangesOnFree().join(" | ");
    expect(t).toContain(`${PLANS.free.documentsPerMonth} new documents a month`);
    expect(t).toContain(`${PLANS.free.aiDraftsPerMonth} AI drafts a month (${PLANS.trial.aiDraftsPerMonth} on the trial)`);
    expect(t).toContain(`${PLANS.free.recurringSchedules} repeating invoice at a time (up to ${PLANS.trial.recurringSchedules} on the trial)`);
  });
  it("says what stays yours, including the data download", () => {
    expect(WHAT_STAYS_YOURS.join(" ")).toMatch(/download all your data/);
    expect(WHAT_STAYS_YOURS.length).toBeGreaterThanOrEqual(4);
  });
});

describe("usage levels", () => {
  it("ok below 80%, near from 80%, reached at the limit or above", () => {
    expect(usageLevel(7, 10)).toBe("ok");
    expect(usageLevel(8, 10)).toBe("near");
    expect(usageLevel(9, 10)).toBe("near");
    expect(usageLevel(10, 10)).toBe("reached");
    expect(usageLevel(14, 10)).toBe("reached");
    expect(usageLevel(0, 0)).toBe("reached");
  });
  it("summary shows used of limit (never above the limit) and the worst state", () => {
    expect(freeUsageSummary({ docsUsed: 3, docsLimit: 10, aiUsed: 1, aiLimit: 5 })).toMatchObject({ docs: "3 of 10 new documents", ai: "1 of 5 AI drafts", level: "ok", message: "" });
    expect(freeUsageSummary({ docsUsed: 12, docsLimit: 10, aiUsed: 0, aiLimit: 5 })).toMatchObject({ docs: "10 of 10 new documents", level: "reached" });
    expect(freeUsageSummary({ docsUsed: 1, docsLimit: 10, aiUsed: 4, aiLimit: 5 })).toMatchObject({ level: "near", message: "You are close to this month's limit." });
    expect(freeUsageSummary({ docsUsed: 1, docsLimit: 10, aiUsed: 5, aiLimit: 5 }).message).toMatch(/AI drafts/);
    expect(freeUsageSummary({ docsUsed: 10, docsLimit: 10, aiUsed: 5, aiLimit: 5 }).message).toMatch(/new documents/);
  });
});

describe("the usage line", () => {
  const u = (docsUsed: number, aiUsed = 0) => ({ docsUsed, docsLimit: 10, aiUsed, aiLimit: 5 });
  it("is quiet at low use and links the owner to billing", () => {
    const h = renderToStaticMarkup(createElement(FreePlanUsageStrip, { usage: u(3), canUpgrade: true }));
    expect(h).toContain("Free plan this month:");
    expect(h).toContain("3 of 10 new documents");
    expect(h).toContain('href="/settings/billing"');
    expect(h).toContain("bg-lavender-soft");
    expect(h).not.toContain("bg-warning-bg");
  });
  it("turns to a warning near the limit and says so plainly when reached", () => {
    expect(renderToStaticMarkup(createElement(FreePlanUsageStrip, { usage: u(9), canUpgrade: true }))).toContain("bg-warning-bg");
    const r = renderToStaticMarkup(createElement(FreePlanUsageStrip, { usage: u(10), canUpgrade: true }));
    expect(r).toContain("bg-danger-bg");
    expect(r).toContain("from the 1st, or on Pro");
  });
  it("tells a teammate to ask the owner instead of offering a billing link", () => {
    const h = renderToStaticMarkup(createElement(FreePlanUsageStrip, { usage: u(9), canUpgrade: false }));
    expect(h).toContain("Ask the account owner to upgrade.");
    expect(h).not.toContain("/settings/billing");
  });
});
