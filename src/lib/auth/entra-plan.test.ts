import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetGraphTokens } from "@/lib/mail/graph";
import { SETTINGS } from "@/lib/settings";
import { SyncDetailsSchema } from "./entra-details";
import { byName, detailsOf, escalationCover, peopleAfter, planManagers, planSync, type DeskUser, type EntraManager, type EntraUser, type LinePerson } from "./entra-plan";
import { fetchEntraUsers, previewOf } from "./entra-sync";

const oid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const boss = (n: number, over: Partial<EntraManager> = {}): EntraManager => ({ id: oid(n), displayName: `Person ${n}`, accountEnabled: true, ...over });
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
const desk = (n: number, over: Partial<DeskUser> = {}): DeskUser => ({ id: `u${n}`, email: `p${n}@contoso.test`, entraOid: oid(n), userType: "REQUESTER", name: `Person ${n}`, isActive: true, departmentId: null, siteId: null, reportingToId: null, admin: false, ...over });
const line = (n: number, over: Partial<LinePerson> = {}): LinePerson => ({ id: `u${n}`, entraOid: oid(n), reportingToId: null, userType: "REQUESTER", isActive: true, ...over });
const all = { createUsers: true, updateProfiles: true, turnOffLeavers: true, sites: true };
const none = byName([]);
const set = (p: ReturnType<typeof planManagers>) => Object.fromEntries(p.set.map((s) => [s.id, s.managerId]));
const why = (p: ReturnType<typeof planManagers>) => Object.fromEntries(p.left.map((l) => [l.id, l.why]));

describe("Phase 480: a person's details", () => {
  const full = {
    givenName: "Asha",
    surname: "Rao",
    jobTitle: " Planner ",
    businessPhones: ["", " +91 40 1 "],
    mobilePhone: "+91 9",
    officeLocation: "Block B, floor 2",
    companyName: "Contoso Works",
    streetAddress: "1 Test Road",
    city: "Testville",
    state: "Teststate",
    postalCode: "500001",
    country: "India",
    mail: "Asha.Rao@Contoso.test",
  };

  it("copies every detail Entra has, for people added and people already here", () => {
    const profile = {
      firstName: "Asha",
      lastName: "Rao",
      jobTitle: "Planner",
      phone: "+91 40 1",
      mobile: "+91 9",
      officeLocation: "Block B, floor 2",
      company: "Contoso Works",
      streetAddress: "1 Test Road",
      city: "Testville",
      state: "Teststate",
      postalCode: "500001",
      country: "India",
      otherEmail: "asha.rao@contoso.test",
    };
    const plan = planSync([entra(1, full), entra(2, full)], [desk(1)], none, all);
    expect(plan.update).toEqual([{ userId: "u1", changes: profile }]);
    expect(plan.create[0].profile).toMatchObject(profile);
    expect(plan.people).toBe(2);
    expect(plan.fields.mobile).toEqual({ has: 2, changes: 2 });
    expect(plan.fields.employeeId).toEqual({ has: 0, changes: 0 });
    // The same again: nothing left to change.
    const after = planSync([entra(1, full)], [desk(1, profile)], none, all);
    expect(after.update).toEqual([]);
    expect(after.fields.mobile).toEqual({ has: 1, changes: 0 });
  });

  it("never wipes a value typed by hand with an empty one, and Microsoft's wins when both have one", () => {
    const typed = { phone: "100", mobile: "200", officeLocation: "Desk 4", city: "Oldtown", firstName: "A" };
    const plan = planSync([entra(1, { mobilePhone: "300", businessPhones: ["  "], officeLocation: "", city: null, givenName: " " })], [desk(1, typed)], none, all);
    expect(plan.update).toEqual([{ userId: "u1", changes: { mobile: "300" } }]);
  });

  it("keeps the mail address only when it is another one, and never changes the sign-in address", () => {
    const changes = (mail: string | null) => planSync([entra(1, { mail })], [desk(1)], none, all).update[0]?.changes;
    expect(changes("P1@contoso.test")).toBeUndefined();
    expect(changes("not an address")).toBeUndefined();
    expect(changes(null)).toBeUndefined();
    expect(changes("other@contoso.test")).toEqual({ otherEmail: "other@contoso.test" });
  });

  it("cuts long values to what the person's form accepts", () => {
    const c = planSync([entra(1, { jobTitle: "x".repeat(150), employeeId: "9".repeat(80) })], [desk(1)], none, all).update[0].changes;
    expect([c.jobTitle?.length, c.employeeId?.length]).toEqual([100, 50]);
  });

  it("lists departments the desk lacks once each, and names several departments share", () => {
    const departments = byName([
      { id: "d1", name: "Finance" },
      { id: "d2", name: "Stores" },
      { id: "d3", name: " stores" },
    ]);
    const people = ["finance", "Site  Works", "site works", "Site Works ", "Stores"].map((department, i) => entra(i + 1, { department }));
    const plan = planSync(people, [desk(1), desk(2), desk(3), desk(4), desk(5)], departments, all);
    expect(plan.update).toEqual([{ userId: "u1", changes: { departmentId: "d1" } }]);
    expect(plan.unknownDepartments).toEqual([{ name: "Site Works", people: 3 }]);
    expect(plan.severalDepartments).toEqual([{ name: "Stores", people: 1 }]);
    expect(plan.fields.departmentId).toEqual({ has: 5, changes: 1 });
    // Profiles left alone: no department is asked for on their account.
    expect(planSync(people, [desk(1), desk(2), desk(3), desk(4), desk(5)], departments, { ...all, updateProfiles: false }).unknownDepartments).toEqual([]);
  });

  it("fills an empty site from the office's name for requesters only", () => {
    const sites = byName([
      { id: "s1", name: "North Yard" },
      { id: "s2", name: "South Yard" },
    ]);
    const office = { officeLocation: "north  yard" };
    const kept = { officeLocation: "north yard" };
    const plan = planSync(
      [entra(1, office), entra(2, office), entra(3, office), entra(4, { officeLocation: "Room 12" })],
      [desk(1, kept), desk(2, { ...kept, siteId: "s2" }), desk(3, { ...kept, userType: "TECHNICIAN" })],
      none,
      all,
      new Set(),
      sites,
    );
    expect(plan.update.find((u) => u.userId === "u1")?.changes.siteId).toBe("s1");
    expect(plan.update.find((u) => u.userId === "u2")?.changes).not.toHaveProperty("siteId");
    expect(plan.update.find((u) => u.userId === "u3")?.changes).not.toHaveProperty("siteId");
    expect(plan.technicianOffices).toBe(1);
    expect(plan.unmatchedOffices).toEqual([{ name: "Room 12", people: 1 }]);
    // Switched off: nobody's site changes.
    expect(planSync([entra(1, office)], [desk(1, kept)], none, { ...all, sites: false }, new Set(), sites).update[0]?.changes).not.toHaveProperty("siteId");
  });
});

describe("Phase 480: managers", () => {
  it("sets the manager by object ID, for someone added in the same run too, and only once", () => {
    const people = [line(1), line(2), line(3)];
    const users = [entra(1, { manager: boss(2) }), entra(2, { manager: boss(3) }), entra(3, { manager: null })];
    const plan = planManagers(users, people);
    expect([set(plan), plan.has, plan.left]).toEqual([{ u1: "u2", u2: "u3" }, 2, []]);
    // Run again with them set: nothing changes.
    const again = planManagers(users, [line(1, { reportingToId: "u2" }), line(2, { reportingToId: "u3" }), line(3)]);
    expect([again.set, again.has, again.left]).toEqual([[], 2, []]);
    // In a preview, two people who do not exist yet.
    const added = planSync([entra(8, { manager: boss(9) }), entra(9)], [], none, all);
    expect(set(planManagers([entra(8, { manager: boss(9) }), entra(9)], peopleAfter([], added)))).toEqual({ [`new:${oid(8)}`]: `new:${oid(9)}` });
  });

  it("replaces a manager set by hand, and keeps one Microsoft has nothing for", () => {
    const people = [line(1, { reportingToId: "u3" }), line(2, { reportingToId: "u3" }), line(3)];
    const plan = planManagers([entra(1, { manager: boss(2) }), entra(2, { manager: null }), entra(3)], people);
    expect(plan.set).toEqual([{ id: "u1", managerId: "u2", was: "u3" }]);
  });

  it("says why a manager was left out, and changes nothing for them", () => {
    const people = [line(1), line(2), line(3), line(4, { reportingToId: "u9" }), line(5), line(6, { isActive: false }), line(9)];
    const users = [
      entra(1, { manager: boss(50, { accountEnabled: false }) }),
      entra(2, { manager: boss(51, { displayName: "Outside Person" }) }),
      entra(3, { manager: boss(7) }),
      entra(4, { manager: boss(6) }),
      entra(5, { manager: boss(5) }),
      entra(6),
      entra(7),
      entra(9, { manager: boss(5, { accountEnabled: false }) }),
    ];
    const plan = planManagers(users, people);
    expect(plan.set).toEqual([]);
    expect(why(plan)).toEqual({ u1: "disabled", u2: "outside", u3: "not_in_desk", u4: "off", u5: "self", u9: "disabled" });
    // Named by Microsoft's name only when the desk does not have them.
    expect(plan.left.find((l) => l.id === "u2")).toMatchObject({ managerId: null, manager: "Outside Person" });
    expect(plan.left.find((l) => l.id === "u4")).toMatchObject({ managerId: "u6", manager: null });
  });

  it("never closes a circle, in Microsoft or together with lines set by hand", () => {
    // 1 > 2 > 3 > 1 in Microsoft; 4 > 1 is outside the circle and stays.
    const people = [line(1), line(2), line(3), line(4)];
    const round = planManagers([entra(1, { manager: boss(2) }), entra(2, { manager: boss(3) }), entra(3, { manager: boss(1) }), entra(4, { manager: boss(1) })], people);
    expect([set(round), why(round)]).toEqual([{ u4: "u1" }, { u1: "circle", u2: "circle", u3: "circle" }]);
    // By hand 2 reports to 1; Microsoft says 1 reports to 2 and has nothing for 2.
    const byHand = planManagers([entra(1, { manager: boss(2) }), entra(2)], [line(1), line(2, { reportingToId: "u1" })]);
    expect([byHand.set, why(byHand)]).toEqual([[], { u1: "circle" }]);
    // Microsoft turns a line round: both change at once, and no circle is left.
    const turned = planManagers([entra(1, { manager: boss(2) }), entra(2, { manager: boss(3) }), entra(3)], [line(1), line(2, { reportingToId: "u1" }), line(3)]);
    expect(set(turned)).toEqual({ u1: "u2", u2: "u3" });
    // A circle set by hand before does not stop the run.
    const old = planManagers([entra(3, { manager: boss(1) })], [line(1, { reportingToId: "u2" }), line(2, { reportingToId: "u1" }), line(3)]);
    expect(set(old)).toEqual({ u3: "u1" });
  });

  it("looks again when the old line put back in place closes another circle", () => {
    // Microsoft: 1 > 2, 2 > 1 (a circle), 3 > 1. By hand: 1 reports to 3. With 1 > 2 dropped, 1 > 3 > 1.
    const plan = planManagers([entra(1, { manager: boss(2) }), entra(2, { manager: boss(1) }), entra(3, { manager: boss(1) })], [line(1, { reportingToId: "u3" }), line(2), line(3)]);
    expect([plan.set, why(plan)]).toEqual([[], { u1: "circle", u2: "circle", u3: "circle" }]);
  });
});

describe("Phase 480: who an escalation can go up to", () => {
  const T = { userType: "TECHNICIAN" as const };

  it("lists technicians with no active technician above them, and managers no escalation reaches", () => {
    // 1 > 2 (requester) > 3 (technician): 1 is covered. 4 > 5 (requester), 6 > nobody, 7 > 8 (off).
    const people = [line(1, T), line(2), line(3, T), line(4, T), line(5), line(6, T), line(7, T), line(8, { ...T, isActive: false })];
    const cover = escalationCover(people, [
      { id: "u1", managerId: "u2", was: null },
      { id: "u2", managerId: "u3", was: null },
      { id: "u4", managerId: "u5", was: null },
      { id: "u7", managerId: "u8", was: null },
    ]);
    expect(cover.technicians).toBe(5);
    expect(cover.without).toEqual([
      { id: "u3", managerId: null },
      { id: "u4", managerId: "u5" },
      { id: "u6", managerId: null },
      { id: "u7", managerId: "u8" },
    ]);
    expect(cover.otherManagers.map((m) => m.id).sort()).toEqual(["u2", "u5", "u8"]);
  });

  it("does not go round for ever in a circle set by hand", () => {
    const cover = escalationCover([line(1, { ...T, reportingToId: "u2" }), line(2, { reportingToId: "u3" }), line(3, { reportingToId: "u2" })], []);
    expect(cover.withoutCount).toBe(1);
  });
});

describe("Phase 480: the preview and what is kept of a run", () => {
  it("counts managers, new departments and sites as if their switches were on, and says which are off", () => {
    const users = [entra(1, { manager: boss(2), department: "Site Works" }), entra(2, { department: "Site Works", officeLocation: "North Yard" })];
    const people = [desk(1)];
    const sites = byName([{ id: "s1", name: "North Yard" }]);
    const preview = previewOf({ entra: users, desk: people, departments: [], plan: (known) => planSync(users, people, byName(known), all, new Set(), sites) }, { managers: false, createDepartments: false, sites: false });
    expect(preview).toMatchObject({ created: 1, updated: 1, fetched: 2 });
    expect(preview.details.departments).toEqual({ on: false, made: ["Site Works"], unknown: [], several: [] });
    expect(preview.details.fields.departmentId).toEqual({ has: 2, changes: 2 });
    expect(preview.details.fields.reportingToId).toEqual({ has: 1, changes: 1 });
    expect(preview.details.fields.siteId).toEqual({ has: 1, changes: 1 });
    expect(preview.details.managers.on).toBe(false);
    expect(SyncDetailsSchema.parse(preview.details)).toEqual(preview.details);
  });

  it("keeps lists short and their counts whole", () => {
    const n = 70;
    const users = Array.from({ length: n }, (_, i) => entra(i + 1, { department: `Dept ${i}`, officeLocation: `Room ${i}`, manager: boss(900 + i) }));
    const people = Array.from({ length: n }, (_, i) => desk(i + 1, { userType: "TECHNICIAN" }));
    const plan = planSync(users, people, none, all);
    const lines = peopleAfter(people, plan);
    const d = detailsOf(plan, planManagers(users, lines), lines, { managers: true, createDepartments: false, sites: false }, []);
    expect([d.managers.left.length, d.managers.leftCount, d.offices.unmatched.length, d.offices.unmatchedCount, d.escalation.without.length, d.escalation.withoutCount]).toEqual([50, n, 50, n, 50, n]);
  });

  it("reads settings and an outcome saved before this phase, with the new switches off", () => {
    const old = { daily: true, groupId: "", createUsers: true, updateProfiles: true, turnOffLeavers: true };
    expect(SETTINGS.entraSync.parse(old)).toEqual({ ...old, managers: false, createDepartments: false, sites: false });
    const result = { created: 1, linked: 0, updated: 2, turnedOff: 0, kept: 0, conflicts: 0, skipped: 0, fetched: 3, note: null, conflictEmails: [], missingNow: 0 };
    expect(SETTINGS.entraSyncState.parse({ at: "2026-12-26T02:45:00.000Z", ok: true, error: null, missing: [], result }).result).toEqual({ ...result, managers: 0, departmentsMade: 0, details: null });
  });
});

describe("Phase 480: reading managers from Microsoft Graph", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetGraphTokens();
  });
  const app = { tenant: oid(80), clientId: oid(81), secret: "s" };
  const stub = () => {
    const calls: { url: string; advanced: boolean }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes("/oauth2/v2.0/token")) return Response.json({ access_token: "t", expires_in: 3600 });
        calls.push({ url, advanced: new Headers(init?.headers).get("ConsistencyLevel") === "eventual" });
        if (url.includes("/transitiveMembers/")) return Response.json({ value: [entra(1), entra(2), entra(3)] });
        return Response.json({ value: [{ ...entra(1), manager: boss(2) }, entra(2)] });
      }),
    );
    return calls;
  };

  it("asks with the list of users, and apart from a group's members", async () => {
    let calls = stub();
    expect((await fetchEntraUsers(app, null, true))[0].manager?.id).toBe(oid(2));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("$expand=manager(");

    calls = stub();
    const members = await fetchEntraUsers(app, oid(82), true);
    // None, and not returned at all, are not the same thing.
    expect(members.map((m) => (m.manager === undefined ? "not read" : (m.manager?.id ?? null)))).toEqual([oid(2), null, "not read"]);
    // The group's advanced query never carries $expand: Graph can ignore it without a word.
    expect(calls.map((c) => [c.advanced, c.url.includes("$expand=manager(")])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it("does not ask while the switch is off", async () => {
    const calls = stub();
    await fetchEntraUsers(app, oid(82));
    expect(calls).toHaveLength(1);
    expect(calls[0].url).not.toContain("$expand");
  });
});
