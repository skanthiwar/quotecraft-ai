import { describe, expect, it } from "vitest";
import { addDays, formatIsoDate, isValidIsoDate, todayIst, yearOf } from "./dates";
import { suggestGstKind } from "./gst/suggest";

describe("dates", () => {
  it("adds days across month, year and leap boundaries", () => {
    expect(addDays("2026-01-31", 30)).toBe("2026-03-02");
    expect(addDays("2026-12-25", 10)).toBe("2027-01-04");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("validates real calendar dates only", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("26-1-1")).toBe(false);
    expect(isValidIsoDate("")).toBe(false);
  });
  it("formats without timezone drift", () => {
    expect(formatIsoDate("2026-01-05")).toBe("5 Jan 2026");
    expect(formatIsoDate("2026-12-31")).toBe("31 Dec 2026");
    expect(yearOf("2026-12-31")).toBe(2026);
  });
  it("uses India's date, not UTC's: 20:00 UTC on 31 Dec is already 1 Jan in IST", () => {
    expect(todayIst(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
    expect(todayIst(new Date("2026-12-31T10:00:00Z"))).toBe("2026-12-31");
  });
});

describe("GST type suggestion", () => {
  it("suggests CGST+SGST for the same state", () => {
    expect(suggestGstKind("27AAPFU0939F1ZV", "27BBBBB1111B1Z5")).toMatchObject({ kind: "gst_intra" });
  });
  it("suggests IGST across states and names both states", () => {
    const s = suggestGstKind("27AAPFU0939F1ZV", "29BBBBB1111B1Z5");
    expect(s?.kind).toBe("gst_inter");
    expect(s?.reason).toContain("Maharashtra");
    expect(s?.reason).toContain("Karnataka");
  });
  it("guesses nothing when a GSTIN is missing", () => {
    expect(suggestGstKind(null, "29BBBBB1111B1Z5")).toBeNull();
    expect(suggestGstKind("27AAPFU0939F1ZV", "")).toBeNull();
    expect(suggestGstKind(undefined, undefined)).toBeNull();
  });
});
