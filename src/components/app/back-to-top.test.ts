import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// useState is forced from the test so the button can be seen in its "scrolled down" state without a browser.
const force = vi.hoisted(() => ({ value: undefined as boolean | undefined }));
vi.mock("react", async (orig) => {
  const actual = await orig<typeof import("react")>();
  return { ...actual, useState: ((init: unknown) => (force.value === undefined ? actual.useState(init as never) : [force.value, () => {}])) as unknown as typeof actual.useState };
});
import { BackToTop } from "./back-to-top";

describe("Back to top button", () => {
  it("is not on the page until the person has scrolled down", () => {
    force.value = undefined;
    expect(renderToStaticMarkup(createElement(BackToTop))).toBe("");
  });
  it("is a labelled, 44px button once shown", () => {
    force.value = true;
    const h = renderToStaticMarkup(createElement(BackToTop));
    expect(h).toContain('aria-label="Back to top"');
    expect(h).toContain("size-11");
    expect(h).toContain("<button");
    expect(h).toContain("bottom-4");
  });
  it("sits above the phone bottom bar inside the signed-in app", () => {
    force.value = true;
    const h = renderToStaticMarkup(createElement(BackToTop, { aboveMobileNav: true }));
    expect(h).toContain("bottom-[calc(4.75rem+env(safe-area-inset-bottom))]");
    expect(h).toContain("md:bottom-6");
  });
});
