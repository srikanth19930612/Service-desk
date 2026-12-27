import { describe, expect, it } from "vitest";
import { hasSetupRights } from "./setup-rights";
import { twoFactorRequired, twoFactorStage } from "./two-factor-rule";

const requester = { userType: "REQUESTER", admin: false };
const technician = { userType: "TECHNICIAN", admin: false };
const admin = { userType: "TECHNICIAN", admin: true };

describe("who must use two-factor sign-in", () => {
  it("follows the rule chosen in Setup", () => {
    const row = (rule: Parameters<typeof twoFactorRequired>[0]) => [requester, technician, admin].map((p) => twoFactorRequired(rule, p));
    expect(row("none")).toEqual([false, false, false]);
    expect(row("admins")).toEqual([false, false, true]);
    expect(row("technicians")).toEqual([false, true, true]);
    expect(row("everyone")).toEqual([true, true, true]);
  });

  it("asks for a code when it is on, for setting it up when required, else nothing", () => {
    expect(twoFactorStage(true, false)).toBe("verify");
    expect(twoFactorStage(true, true)).toBe("verify");
    expect(twoFactorStage(false, true)).toBe("enrol");
    expect(twoFactorStage(false, false)).toBe("none");
  });

  it("counts as Setup rights only managing a part of Setup", () => {
    expect(hasSetupRights([{ module: "admin.users", action: "manage" }])).toBe(true);
    expect(hasSetupRights([{ module: "admin.users", action: "view" }, { module: "requests", action: "manage" }])).toBe(false);
    expect(hasSetupRights([])).toBe(false);
    expect(hasSetupRights([{ module: "admin.users", action: "manage", scope: "SITE" }])).toBe(false);
    expect(hasSetupRights([{ module: "admin.users", action: "manage", scope: "ALL" }])).toBe(true);
  });
});
