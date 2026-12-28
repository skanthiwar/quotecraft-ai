import { describe, expect, it } from "vitest";
import { DEFAULT_TRIAL_DAYS, trialDays, trialLaunchDate, trialState } from "./trial";

const at = (iso: string) => new Date(`${iso}T06:00:00+05:30`);
const base = { billingOn: true, subscribed: false, days: 14, launchDate: null as string | null };

describe("trial length and launch date settings", () => {
  it("uses the setting when it is a whole number from 1 to 60, else the default", () => {
    expect(trialDays("7")).toBe(7);
    for (const bad of [undefined, "", "0", "61", "abc", "3.5", "-2"]) expect(trialDays(bad)).toBe(DEFAULT_TRIAL_DAYS);
  });
  it("accepts only a real YYYY-MM-DD launch date", () => {
    expect(trialLaunchDate("2027-01-05")).toBe("2027-01-05");
    for (const bad of [undefined, "", "05/01/2027", "2027-13-40", "soon"]) expect(trialLaunchDate(bad)).toBeNull();
  });
});

describe("trialState", () => {
  it("shows nothing while billing is off (nobody can pay yet)", () => {
    expect(trialState({ ...base, billingOn: false, signedUpAt: at("2026-12-01"), now: at("2026-12-28") })).toEqual({ phase: "off" });
  });
  it("a subscriber is never in a trial", () => {
    expect(trialState({ ...base, subscribed: true, signedUpAt: at("2026-12-28"), now: at("2026-12-28") })).toEqual({ phase: "subscribed" });
  });
  it("counts days left from sign-up, and the banner turns urgent in the last 3 days", () => {
    const s = (now: string) => trialState({ ...base, signedUpAt: at("2026-12-01"), now: at(now) });
    expect(s("2026-12-01")).toMatchObject({ phase: "trial", daysLeft: 14, endsOn: "2026-12-15", endingSoon: false });
    expect(s("2026-12-11")).toMatchObject({ phase: "trial", daysLeft: 4, endingSoon: false });
    expect(s("2026-12-12")).toMatchObject({ phase: "trial", daysLeft: 3, endingSoon: true });
    expect(s("2026-12-14")).toMatchObject({ phase: "trial", daysLeft: 1, endingSoon: true });
  });
  it("is expired from the end date on", () => {
    expect(trialState({ ...base, signedUpAt: at("2026-12-01"), now: at("2026-12-15") })).toEqual({ phase: "expired", endedOn: "2026-12-15" });
    expect(trialState({ ...base, signedUpAt: at("2026-12-01"), now: at("2027-03-01") }).phase).toBe("expired");
  });
  it("an old account gets a full trial from the launch date, not an instant expiry", () => {
    const old = { ...base, signedUpAt: at("2026-01-01"), launchDate: "2026-12-28" };
    expect(trialState({ ...old, now: at("2026-12-28") })).toMatchObject({ phase: "trial", daysLeft: 14 });
    expect(trialState({ ...old, now: at("2027-01-20") }).phase).toBe("expired");
  });
  it("a launch date in the past does not shorten a newer account's trial", () => {
    expect(trialState({ ...base, signedUpAt: at("2026-12-20"), launchDate: "2026-12-01", now: at("2026-12-20") })).toMatchObject({ phase: "trial", daysLeft: 14 });
  });
  it("uses India time for the sign-up day", () => {
    // 20:00 UTC on the 1st is already the 2nd in India
    const signedUpAt = new Date("2026-12-01T20:00:00Z");
    expect(trialState({ ...base, signedUpAt, now: at("2026-12-02") })).toMatchObject({ daysLeft: 14, endsOn: "2026-12-16" });
  });
});
