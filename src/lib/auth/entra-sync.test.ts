import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetGraphTokens } from "@/lib/mail/graph";
import { planSync, type DeskUser, type EntraUser } from "./entra-plan";
import { fetchEntraUsers } from "./entra-sync";

const oid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const entra = (n: number, over: Partial<EntraUser> = {}): EntraUser => ({
  id: oid(n),
  displayName: `Person ${n}`,
  userPrincipalName: `p${n}@contoso.test`,
  accountEnabled: true,
  userType: "Member",
  jobTitle: null,
  mobilePhone: null,
  businessPhones: [],
  employeeId: null,
  department: null,
  ...over,
});
const desk = (n: number, over: Partial<DeskUser> = {}): DeskUser => ({
  id: `u${n}`,
  email: `p${n}@contoso.test`,
  entraOid: null,
  userType: "REQUESTER",
  name: `Person ${n}`,
  isActive: true,
  jobTitle: null,
  phone: null,
  mobile: null,
  employeeId: null,
  departmentId: null,
  admin: false,
  ...over,
});
const all = { createUsers: true, updateProfiles: true, turnOffLeavers: true };
const noDepts = new Map<string, string>();

describe("planSync (Phase 163)", () => {
  it("links by user name once, then knows people by object ID even after a rename", () => {
    const first = planSync([entra(1)], [desk(1)], noDepts, all);
    expect(first.link).toEqual([{ userId: "u1", oid: oid(1), technician: false }]);
    expect(first.create).toEqual([]);
    // Renamed in Entra: matched by the object ID, the new name copied, the email left alone.
    const renamed = planSync([entra(1, { userPrincipalName: "ana.new@contoso.test", displayName: "Ana New" })], [desk(1, { entraOid: oid(1) })], noDepts, all);
    expect([renamed.link, renamed.create]).toEqual([[], []]);
    expect(renamed.update).toEqual([{ userId: "u1", changes: { name: "Ana New" } }]);
  });

  it("SEC-21: never links an administrator by user name, nor a technician while passwords are for everyone", () => {
    const people = [desk(1, { admin: true, userType: "TECHNICIAN" }), desk(2, { userType: "TECHNICIAN" }), desk(3)];
    const users = [entra(1), entra(2), entra(3)];
    const everyone = planSync(users, people, noDepts, { ...all, passwordSignIn: "everyone" });
    expect(everyone.link).toEqual([{ userId: "u3", oid: oid(3), technician: false }]);
    expect(everyone.conflicts.map((c) => c.email)).toEqual(["p1@contoso.test", "p2@contoso.test"]);
    // Nor updated, nor created again.
    expect([everyone.update, everyone.create]).toEqual([[], []]);
    // Without the rule given: the same as for everyone.
    expect(planSync(users, people, noDepts, all).link.map((l) => l.userId)).toEqual(["u3"]);
    // Passwords for administrators only: plain technicians link (they could not sign in to do it); administrators never.
    const admins = planSync(users, people, noDepts, { ...all, passwordSignIn: "admins" });
    expect(admins.link).toEqual([
      { userId: "u2", oid: oid(2), technician: true },
      { userId: "u3", oid: oid(3), technician: false },
    ]);
    expect(admins.conflicts.map((c) => c.email)).toEqual(["p1@contoso.test"]);
  });

  it("adds people as told, skips guests, and never hands a linked account to another Entra user", () => {
    const plan = planSync(
      [entra(2), entra(3, { userType: "Guest" }), entra(4, { userPrincipalName: "x_gmail.com#EXT#@contoso.test" }), entra(5, { userPrincipalName: null }), entra(6, { accountEnabled: false }), entra(7)],
      [desk(7, { entraOid: oid(99) })],
      noDepts,
      all,
    );
    expect(plan.create.map((c) => c.email)).toEqual(["p2@contoso.test"]);
    expect(plan.skipped).toBe(3);
    expect(plan.conflicts).toEqual([{ email: "p7@contoso.test", why: expect.stringContaining("another Entra user") }]);
    expect(planSync([entra(2)], [], noDepts, { ...all, createUsers: false }).create).toEqual([]);
  });

  it("updates only what Entra has, with a department the desk already has", () => {
    const depts = new Map([["finance", "d-fin"]]);
    const plan = planSync(
      [entra(1, { jobTitle: "Accountant", businessPhones: ["+91 1"], mobilePhone: "+91 2", employeeId: "E1", department: " Finance ", displayName: null }), entra(2, { department: "Nowhere" })],
      [desk(1, { entraOid: oid(1), jobTitle: "Old" }), desk(2, { entraOid: oid(2), jobTitle: "Kept" })],
      depts,
      all,
    );
    expect(plan.update).toEqual([{ userId: "u1", changes: { jobTitle: "Accountant", phone: "+91 1", mobile: "+91 2", employeeId: "E1", departmentId: "d-fin" } }]);
    expect(planSync([entra(1, { jobTitle: "X" })], [desk(1, { entraOid: oid(1) })], noDepts, { ...all, updateProfiles: false }).update).toEqual([]);
  });

  it("turns off leavers, but never administrators, and never too many at once", () => {
    const people = Array.from({ length: 20 }, (_, i) => desk(i + 1, { entraOid: oid(i + 1) }));
    const present = people.slice(2).map((_, i) => entra(i + 3));
    // 1 is gone from Entra, 2 is an administrator who is gone, 3 is disabled.
    present[0] = entra(3, { accountEnabled: false });
    people[1].admin = true;

    // First run: the disabled one goes at once; the missing ones are only noted.
    const first = planSync(present, people, noDepts, all);
    expect(first.turnOff).toEqual([{ userId: "u3", why: "disabled" }]);
    expect(first.missing).toEqual([oid(1), oid(2)]);
    // Missed again on the next run: now turned off, the administrator kept on.
    const second = planSync(present, people, noDepts, all, new Set(first.missing));
    expect(second.turnOff).toEqual([
      { userId: "u3", why: "disabled" },
      { userId: "u1", why: "gone" },
    ]);
    expect(second.kept).toEqual([{ userId: "u2", why: expect.stringContaining("Setup rights") }]);
    expect(planSync(present, people, noDepts, { ...all, turnOffLeavers: false }, new Set(first.missing)).turnOff).toEqual([]);

    // A wrong group: nearly everyone would go. Nobody is turned off, and the run says why.
    const missingAll = new Set(people.map((d) => d.entraOid!));
    const wrong = planSync([entra(1)], people, noDepts, all, missingAll);
    expect(wrong.turnOff).toEqual([]);
    expect(wrong.note).toMatch(/none were/);
    // The administrator, kept for its Setup rights, and the 18 others held back.
    expect(wrong.kept.length).toBe(19);
  });

  it("never reads a user Graph returned as gone, even one it skips", () => {
    const people = [desk(1, { entraOid: oid(1) }), desk(2, { entraOid: oid(2) }), desk(3, { entraOid: oid(3) })];
    // 1 comes back as a guest, 2 without a user name: both present, so neither is missing.
    const plan = planSync([entra(1, { userType: "Guest" }), entra(2, { userPrincipalName: null }), entra(3), entra(4), entra(5)], people, noDepts, all, new Set([oid(1), oid(2)]));
    expect(plan.turnOff).toEqual([]);
    expect(plan.missing).toEqual([]);
  });

  it("stops when most users come back without a user name (the app cannot read profiles)", () => {
    const idsOnly = [1, 2, 3].map((n) => entra(n, { userPrincipalName: null, displayName: null }));
    expect(() => planSync(idsOnly, [desk(1, { entraOid: oid(1) })], noDepts, all, new Set([oid(1)]))).toThrow(/User\.Read\.All/);
    expect(planSync([], [], noDepts, all).create).toEqual([]);
  });
});

describe("fetchEntraUsers token reuse", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetGraphTokens();
  });

  it("asks Entra for a new token after Graph refuses the kept one, so consent given since counts at once", async () => {
    // Entra issues "old" (before admin consent), then "new"; Graph refuses "old" and accepts "new".
    const issued = ["old", "new"];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/oauth2/v2.0/token")) return Response.json({ access_token: issued.shift(), expires_in: 3600 });
      const auth = new Headers(init?.headers).get("authorization");
      if (auth === "Bearer old") return Response.json({ error: { code: "Authorization_RequestDenied", message: "Insufficient privileges to complete the operation." } }, { status: 403 });
      return Response.json({ value: [entra(1)] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const app = { tenant: oid(90), clientId: oid(91), secret: "s" };

    await expect(fetchEntraUsers(app, null)).rejects.toThrow("Insufficient privileges");
    await expect(fetchEntraUsers(app, null)).resolves.toEqual([entra(1)]);
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/oauth2/v2.0/token"))).toHaveLength(2);
  });

  it("keeps the token when Graph refuses for another reason", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/oauth2/v2.0/token")) return Response.json({ access_token: "t", expires_in: 3600 });
      return Response.json({ error: { code: "Request_ResourceNotFound", message: "Not found" } }, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const app = { tenant: oid(92), clientId: oid(93), secret: "s" };

    await expect(fetchEntraUsers(app, oid(94))).rejects.toThrow("Check the group's object ID");
    await expect(fetchEntraUsers(app, oid(94))).rejects.toThrow("Check the group's object ID");
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/oauth2/v2.0/token"))).toHaveLength(1);
  });
});
