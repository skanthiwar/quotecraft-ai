import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { AutoReminderForm } from "./auto-reminder-form";

const base = { documentId: "i", configured: true, hasDueDate: true, defaultTo: "c@x.co", defaultReplyTo: "me@x.co", firstAfterDays: 1, everyDays: 7, max: 3 };
const auto = (sentCount: number, lastSentLabel: string | null) => ({ active: true, nextLabel: "12 Jan 2027", sentCount, max: 3, to: "c@x.co", note: null, lastSentLabel });
const html = (a: ReturnType<typeof auto>) => renderToStaticMarkup(createElement(AutoReminderForm, { ...base, auto: a })).replace(/<!-- -->/g, "");

describe("automatic reminder panel", () => {
  it("says which wording goes next and when the last one went", () => {
    expect(html(auto(0, null))).toContain("Next (the friendly reminder)");
    expect(html(auto(1, "5 Jan 2027"))).toContain("Next (the second reminder)");
    expect(html(auto(1, "5 Jan 2027"))).toContain("1 of 3 sent, the last on 5 Jan 2027.");
    expect(html(auto(2, "12 Jan 2027"))).toContain("Next (the final reminder)");
    expect(html(auto(0, null))).toContain("0 of 3 sent.");
  });
});
