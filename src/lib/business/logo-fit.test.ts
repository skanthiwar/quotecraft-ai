import { describe, expect, it } from "vitest";
import { canSendAsIs, fitWithin } from "./logo-fit";
import { isDirty, leavesThisPage } from "@/lib/ui-unsaved";

describe("fitWithin", () => {
  it("shrinks a big picture and keeps its shape", () => {
    expect(fitWithin(3000, 1000)).toEqual({ width: 600, height: 200 });
    expect(fitWithin(1000, 1000)).toEqual({ width: 240, height: 240 });
  });
  it("never makes a small picture bigger", () => {
    expect(fitWithin(200, 80)).toEqual({ width: 200, height: 80 });
  });
  it("copes with nonsense sizes", () => {
    expect(fitWithin(0, 10)).toEqual({ width: 1, height: 1 });
    expect(fitWithin(5000, 1)).toEqual({ width: 600, height: 1 });
  });
});

describe("canSendAsIs", () => {
  it("accepts a small PNG inside the box only", () => {
    expect(canSendAsIs({ type: "image/png", size: 1000 }, 300, 100)).toBe(true);
    expect(canSendAsIs({ type: "image/png", size: 1000 }, 3000, 1000)).toBe(false);
    expect(canSendAsIs({ type: "image/png", size: 300 * 1024 }, 300, 100)).toBe(false);
    expect(canSendAsIs({ type: "image/webp", size: 1000 }, 300, 100)).toBe(false);
  });
});

describe("unsaved-change helpers", () => {
  const here = "https://example.com/settings?tab=profile";
  it("only asks when the link goes to a different page of this site", () => {
    expect(leavesThisPage("/clients", here)).toBe(true);
    expect(leavesThisPage("/settings?tab=billing", here)).toBe(true);
    expect(leavesThisPage("#top", here)).toBe(false);
    expect(leavesThisPage("/settings?tab=profile#x", here)).toBe(false);
    expect(leavesThisPage("https://other.com/x", here)).toBe(false);
    expect(leavesThisPage("http://[bad", here)).toBe(false);
  });
  it("sees a change in the values", () => {
    expect(isDirty({ a: "1" }, { a: "1" })).toBe(false);
    expect(isDirty({ a: "1" }, { a: "2" })).toBe(true);
  });
});
