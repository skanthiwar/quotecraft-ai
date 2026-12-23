import { describe, expect, it } from "vitest";
import { parseBody, printableSections } from "./sections";

describe("parseBody", () => {
  it("joins lines of one paragraph and splits on blank lines", () => {
    expect(parseBody("Hello\nworld\n\nSecond paragraph")).toEqual([
      { type: "p", text: "Hello world" },
      { type: "p", text: "Second paragraph" },
    ]);
  });

  it("turns -, * and • lines into one bullet list", () => {
    expect(parseBody("- one\n* two\n• three")).toEqual([{ type: "ul", items: ["one", "two", "three"] }]);
  });

  it("handles text before and after a list, and Windows line endings", () => {
    expect(parseBody("Intro:\r\n- a\r\n- b\r\nOutro")).toEqual([
      { type: "p", text: "Intro:" },
      { type: "ul", items: ["a", "b"] },
      { type: "p", text: "Outro" },
    ]);
  });

  it("does not treat a hyphen inside a sentence as a bullet", () => {
    expect(parseBody("well-known and -5 degrees")).toEqual([{ type: "p", text: "well-known and -5 degrees" }]);
  });

  it("returns nothing for empty or whitespace-only text", () => {
    expect(parseBody("")).toEqual([]);
    expect(parseBody("  \n \n")).toEqual([]);
  });
});

describe("printableSections", () => {
  it("skips sections with an empty heading or body", () => {
    const out = printableSections([
      { id: "1", heading: "A", body: "text" },
      { id: "2", heading: "B", body: "   " },
      { id: "3", heading: " ", body: "text" },
    ]);
    expect(out.map((s) => s.id)).toEqual(["1"]);
  });
});
