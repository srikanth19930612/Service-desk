// Phase 417: what an access review flags, and when one is due.
import { describe, expect, it } from "vitest";
import { accessFlags, daysSince, keyFlags, readSummary, setupAreasOf, signsInWith, summarize, summarizeKeys, type AccessFacts } from "@/lib/access/review";
import { accessReviewCheck } from "@/lib/monitoring/checks";

const now = new Date("2027-01-10T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const facts = (over: Partial<AccessFacts> = {}): AccessFacts => ({ createdAt: daysAgo(400), lastLoginAt: daysAgo(2), hasPassword: true, hasMicrosoft: false, twoFactor: true, setupAreas: [], ...over });

describe("what an access review flags", () => {
  it("leaves an account in use alone", () => {
    expect(accessFlags(facts(), now)).toEqual([]);
    expect(accessFlags(facts({ setupAreas: ["Users"], twoFactor: true }), now)).toEqual([]);
  });

  it("flags Setup rights behind a password with no two-factor, but not behind Microsoft alone", () => {
    expect(accessFlags(facts({ setupAreas: ["Users"], twoFactor: false }), now)).toEqual(["setupNoTwoFactor"]);
    expect(accessFlags(facts({ setupAreas: ["Users"], twoFactor: false, hasPassword: false, hasMicrosoft: true }), now)).toEqual([]);
    expect(accessFlags(facts({ twoFactor: false }), now)).toEqual([]);
  });

  it("flags an account nobody signed in to for 90 days, from the day after", () => {
    expect(accessFlags(facts({ lastLoginAt: daysAgo(90) }), now)).toEqual([]);
    expect(accessFlags(facts({ lastLoginAt: daysAgo(91) }), now)).toEqual(["stale"]);
  });

  it("gives a new account 30 days for its first sign-in", () => {
    expect(accessFlags(facts({ lastLoginAt: null, createdAt: daysAgo(30) }), now)).toEqual([]);
    expect(accessFlags(facts({ lastLoginAt: null, createdAt: daysAgo(31) }), now)).toEqual(["never"]);
  });

  it("flags an account with no way to sign in", () => {
    expect(accessFlags(facts({ hasPassword: false, hasMicrosoft: false }), now)).toEqual(["noSignIn"]);
  });
});

describe("how an account is described", () => {
  it("names how it signs in", () => {
    expect(signsInWith({ hasPassword: true, hasMicrosoft: true })).toBe("Password or Microsoft");
    expect(signsInWith({ hasPassword: true, hasMicrosoft: false })).toBe("Password");
    expect(signsInWith({ hasPassword: false, hasMicrosoft: true })).toBe("Microsoft");
    expect(signsInWith({ hasPassword: false, hasMicrosoft: false })).toBe("—");
  });

  it("lists the Setup areas its roles open, once each, in Setup's order", () => {
    expect(
      setupAreasOf([
        { module: "admin.data", action: "manage" },
        { module: "requests", action: "view" },
        { module: "admin.users", action: "manage" },
        { module: "admin.users", action: "manage" },
      ]),
    ).toEqual(["Users", "Data"]);
    expect(setupAreasOf([{ module: "requests", action: "edit" }])).toEqual([]);
    expect(setupAreasOf([{ module: "admin.users", action: "manage", scope: "SITE" }])).toEqual([]);
  });

  it("is counted without names", () => {
    const s = summarize([
      { userType: "TECHNICIAN", setupAreas: ["Users"], flags: ["setupNoTwoFactor", "stale"] },
      { userType: "TECHNICIAN", setupAreas: [], flags: [] },
      { userType: "REQUESTER", setupAreas: [], flags: ["never"] },
    ]);
    expect(s).toEqual({ accounts: 3, technicians: 2, withSetupRights: 1, flagged: 2, byFlag: { setupNoTwoFactor: 1, stale: 1, never: 1, noSignIn: 0 } });
    expect(readSummary(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(readSummary("nonsense")).toBeNull();
    expect(readSummary({ accounts: "many" })?.accounts).toBe(0);
  });
});

describe("an API key in the review", () => {
  const key = (over: Partial<Parameters<typeof keyFlags>[0]> = {}) => keyFlags({ createdAt: daysAgo(200), lastUsedAt: daysAgo(1), expiresAt: new Date(now.getTime() + 86_400_000), ownerCanUse: true, ...over }, now);

  it("is left alone while a system uses it, it has an end and its person is active", () => {
    expect(key()).toEqual([]);
  });

  it("is flagged when its person can no longer use it, or it has no end", () => {
    expect(key({ ownerCanUse: false })).toEqual(["ownerOff"]);
    expect(key({ expiresAt: null })).toEqual(["noEnd"]);
  });

  it("is flagged after 90 days without a call, from the day after", () => {
    expect(key({ lastUsedAt: daysAgo(90) })).toEqual([]);
    expect(key({ lastUsedAt: daysAgo(91) })).toEqual(["keyStale"]);
  });

  it("gets 30 days for its first call", () => {
    expect(key({ lastUsedAt: null, createdAt: daysAgo(30) })).toEqual([]);
    expect(key({ lastUsedAt: null, createdAt: daysAgo(31) })).toEqual(["keyNever"]);
  });

  it("is counted with the accounts, and an older review reads back without keys", () => {
    const s = summarize([{ userType: "TECHNICIAN", setupAreas: [], flags: [] }], [{ flags: ["noEnd", "keyNever"] }, { flags: [] }]);
    expect(s.keys).toEqual({ total: 2, flagged: 1, byFlag: { ownerOff: 0, noEnd: 1, keyStale: 0, keyNever: 1 } });
    expect(readSummary(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(summarizeKeys([])).toEqual({ total: 0, flagged: 0, byFlag: { ownerOff: 0, noEnd: 0, keyStale: 0, keyNever: 0 } });
    // A review recorded before Phase 430 says nothing about keys: "none" would be a claim it never made.
    expect(readSummary({ accounts: 3, byFlag: {} })?.keys).toBeUndefined();
    expect(readSummary({ accounts: 3, keys: { total: "x" } })?.keys?.total).toBe(0);
  });
});

describe("when a review is due", () => {
  it("counts whole days since the last one", () => {
    expect(daysSince(null, now)).toBeNull();
    expect(daysSince(daysAgo(0), now)).toBe(0);
    expect(daysSince(daysAgo(91), now)).toBe(91);
  });

  it("shows on System status, and alarms nobody", () => {
    const check = (last: Date | null, production = true) => accessReviewCheck({ production, last: last ? { at: last, by: "Asha" } : null, everyDays: 90 }, now);
    expect(check(null)).toMatchObject({ key: "accessReview", state: "problem", alert: "none" });
    expect(check(null, false).state).toBe("off");
    expect(check(daysAgo(0))).toMatchObject({ state: "ok", detail: "Reviewed today by Asha. The next one is due in 90 days." });
    expect(check(daysAgo(89)).detail).toContain("due in 1 day.");
    expect(check(daysAgo(90)).state).toBe("ok");
    expect(check(daysAgo(91))).toMatchObject({ state: "problem", alert: "none" });
    expect(check(daysAgo(91)).detail).toContain("91 days ago, by Asha");
  });
});