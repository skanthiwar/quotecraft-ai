import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const force = vi.hoisted(() => ({ value: undefined as number | undefined }));
vi.mock("react", async (orig) => {
  const actual = await orig<typeof import("react")>();
  return { ...actual, useState: ((init: unknown) => (force.value === undefined ? actual.useState(init as never) : [force.value, () => {}])) as unknown as typeof actual.useState };
});
import { ShowMoreList } from "./show-more-list";

const rows = (n: number) => Array.from({ length: n }, (_, i) => createElement("li", { key: i }, `Row ${i + 1}`));
const render = (n: number, props: { capNote?: string } = {}) => renderToStaticMarkup(createElement(ShowMoreList as unknown as FunctionComponent<{ className: string; capNote?: string }>, { className: "x", ...props }, rows(n)));

describe("ShowMoreList", () => {
  it("a short list shows everything and no button or counter", () => {
    force.value = undefined;
    const h = render(12);
    expect(h).toContain("Row 12");
    expect(h).not.toContain("Show ");
    expect(h).not.toContain("Showing");
  });
  it("a long list shows the first 20, how many there are, and a button for the next 20", () => {
    force.value = undefined;
    const h = render(45);
    expect(h).toContain("Row 20");
    expect(h).not.toContain("Row 21<");
    expect(h).toContain("Showing 20 of 45");
    expect(h).toContain("Show 20 more");
  });
  it("the last step offers only what is left; when everything is shown the button is gone", () => {
    force.value = 40;
    expect(render(45)).toContain("Show 5 more");
    force.value = 60;
    const h = render(45);
    expect(h).toContain("Showing 45 of 45");
    expect(h).not.toContain("more</button>");
  });
  it("says so when the list itself was cut off at the server", () => {
    force.value = undefined;
    expect(render(30, { capNote: "These are the 100 newest. Use Search to find older ones." })).toContain("These are the 100 newest");
    expect(render(30)).not.toContain("newest");
  });
});
