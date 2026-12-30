import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityLog } from "@/components/settings/activity-log";
import { buildActivity, countsByFilter, dayLabel, itemTotal, kindOf, takeItems, type ActivityInput } from "./activity-view";

// 29 Dec 2026, 3:00 pm India time
const NOW = new Date("2026-12-29T09:30:00Z");
let n = 0;
const row = (action: string, summary: string, iso: string, ip: string | null = null): ActivityInput => ({ id: `r${++n}`, action, summary, ip, createdAt: iso });

const rows: ActivityInput[] = [
  row("auth.sign_in", "Signed in", "2026-12-29T09:00:00Z", "1.1.1.1"),
  row("numbering.style", "Switched numbering", "2026-12-29T06:05:30Z"),
  row("numbering.style", "Switched numbering", "2026-12-29T06:05:20Z"),
  row("numbering.style", "Switched numbering", "2026-12-29T06:05:10Z"),
  row("auth.sign_in_failed", "Wrong password entered", "2026-12-28T05:52:00Z", "::1"),
  row("document.create", "Created invoice INV-1", "2026-12-24T09:14:00Z"),
  row("auth.sign_in", "Signed in", "2025-12-24T08:08:00Z", "1.1.1.1"),
];

describe("what kind a row is", () => {
  it("security, sign-ins, everything else is documents and team", () => {
    expect(kindOf("auth.sign_in_failed")).toBe("security");
    expect(kindOf("auth.locked")).toBe("security");
    expect(kindOf("auth.password_reset")).toBe("security");
    expect(kindOf("auth.sign_in")).toBe("signins");
    expect(kindOf("document.create")).toBe("work");
    expect(kindOf("team.invite")).toBe("work");
    expect(kindOf("something.new")).toBe("work");
  });
  it("the chip counts add up", () => {
    expect(countsByFilter(rows)).toEqual({ all: 7, security: 1, signins: 2, work: 4 });
  });
});

describe("day labels use Indian time", () => {
  it("Today and Yesterday carry the real date; older days show the weekday and date, with the year when it is not this year", () => {
    expect(dayLabel(new Date("2026-12-29T01:00:00Z"), NOW)).toBe("Today, 29 Dec");
    expect(dayLabel(new Date("2026-12-28T10:00:00Z"), NOW)).toBe("Yesterday, 28 Dec");
    expect(dayLabel(new Date("2026-12-24T09:00:00Z"), NOW)).toBe("Thu, 24 Dec");
    expect(dayLabel(new Date("2025-12-24T09:00:00Z"), NOW)).toBe("Wed, 24 Dec 2025");
  });
  it("11:30 pm UTC is already tomorrow in India", () => {
    expect(dayLabel(new Date("2026-12-28T20:00:00Z"), NOW)).toBe("Today, 29 Dec");
  });
});

describe("building the list", () => {
  it("groups by day, newest first, and folds identical neighbours into a count", () => {
    const days = buildActivity(rows, "all", NOW);
    expect(days.map((d) => d.label)).toEqual(["Today, 29 Dec", "Yesterday, 28 Dec", "Thu, 24 Dec", "Wed, 24 Dec 2025"]);
    expect(days[0].items.map((i) => [i.summary, i.count])).toEqual([["Signed in", 1], ["Switched numbering", 3]]);
    expect(days[0].items[1].at).toBe("2026-12-29T06:05:30Z"); // the newest of the three
    expect(itemTotal(days)).toBe(5);
  });
  it("does not fold rows that differ in words, address or day, or that are not neighbours", () => {
    const r = [row("auth.sign_in", "Signed in", "2026-12-29T09:00:00Z", "1.1.1.1"), row("auth.sign_in", "Signed in", "2026-12-29T08:00:00Z", "2.2.2.2"), row("document.create", "x", "2026-12-29T07:00:00Z"), row("auth.sign_in", "Signed in", "2026-12-29T06:00:00Z", "2.2.2.2")];
    expect(buildActivity(r, "all", NOW)[0].items.map((i) => i.count)).toEqual([1, 1, 1, 1]);
  });
  it("filters keep only that kind, and flag security rows", () => {
    expect(buildActivity(rows, "security", NOW).flatMap((d) => d.items).map((i) => [i.summary, i.security])).toEqual([["Wrong password entered", true]]);
    expect(buildActivity(rows, "signins", NOW).flatMap((d) => d.items)).toHaveLength(2);
    expect(buildActivity(rows, "work", NOW).flatMap((d) => d.items).every((i) => !i.security)).toBe(true);
  });
  it("nothing in, nothing out; a bad date is skipped, not a crash", () => {
    expect(buildActivity([], "all", NOW)).toEqual([]);
    expect(buildActivity([row("a", "b", "not a date")], "all", NOW)).toEqual([]);
  });
  it("takeItems cuts across day groups and drops empty groups", () => {
    const days = buildActivity(rows, "all", NOW);
    expect(itemTotal(takeItems(days, 2))).toBe(2);
    expect(takeItems(days, 2).map((d) => d.label)).toEqual(["Today, 29 Dec"]);
    expect(itemTotal(takeItems(days, 3))).toBe(3);
    expect(takeItems(days, 100)).toHaveLength(4);
    expect(takeItems(days, 0)).toEqual([]);
  });
});

describe("the list on screen (static render)", () => {
  const html = (r: ActivityInput[]) => renderToStaticMarkup(createElement(ActivityLog, { rows: r, now: NOW.toISOString() }));
  it("shows the chips with counts, day headings, the fold badge and a security icon", () => {
    const h = html(rows);
    for (const s of ["All", "Security", "Sign-ins", "Documents and team", "Today", "Yesterday", "×3", "Security event", "from 1.1.1.1"]) expect(h, s).toContain(s);
    expect(h).toContain('aria-pressed="true"');
  });
  it("is short at first and offers the rest", () => {
    const many = Array.from({ length: 30 }, (_, i) => row("document.create", `Created ${i}`, new Date(NOW.getTime() - i * 3_600_000).toISOString()));
    const h = html(many);
    expect(h).toContain("Show all 30");
    expect(h).toContain("Created 7");
    expect(h).not.toContain("Created 8<");
  });
  it("a short list has no button; an empty one says so", () => {
    expect(html(rows)).not.toContain("Show all");
    expect(html([])).toContain("Nothing yet");
    expect(html([])).not.toContain("aria-pressed");
  });
  it("only brand tokens are used, no hard-coded colours", () => {
    expect(html(rows)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
  it("what people typed is escaped", () => {
    expect(html([row("client.create", "<script>alert(1)</script>", "2026-12-29T06:00:00Z")])).not.toContain("<script>");
  });
});
