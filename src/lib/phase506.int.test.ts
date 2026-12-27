// Phase 506: what the re-test of Phases 502 and 504 left. A role for some sites saw, suspended and
// deleted every customer's maintenance schedules; and handing approvals on still answered an unknown
// address differently from another company's person when the dates were wrong as well.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { addDelegation, NOBODY_TO_COVER } from "@/lib/delegation";
import { scheduleWhereFor } from "@/lib/maintenance/scope";
import { deleteSchedule, saveSchedule, type MaintenanceInput } from "@/lib/maintenance/service";
import type { Grant } from "@/lib/permissions";
import { delegateApproval } from "@/lib/requests/approval-delegation";
import { submitForApproval } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";
import { globalSearch } from "@/lib/search";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p506.int.test";
const P = "INTP506 ";
type Key = "admin" | "tech" | "atA" | "atB" | "nowhere" | "stranger";
const who = {} as Record<Key, string>;
const site = {} as Record<"a" | "b", string>;
const group = {} as Record<"a" | "b", string>;
let delegation: Awaited<ReturnType<typeof getSetting<"delegation">>>;

async function cleanup() {
  const people = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const schedules = (await db.maintenanceSchedule.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((s) => s.id);
  const requests = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...schedules, ...requests, ...people] } }, { actorId: { in: people } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: requests } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.request.deleteMany({ where: { id: { in: requests } } });
  for (const id of schedules) await deleteSchedule(id);
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  delegation = await getSetting("delegation");
  await saveSetting("delegation", { ...delegation, enabled: true, requesters: true, technicians: true, adHoc: true });
  for (const k of ["a", "b"] as const) {
    const customerId = (await db.customer.create({ data: { name: `${P}Customer ${k}` } })).id;
    site[k] = (await db.site.create({ data: { name: `${P}Site ${k}`, customerId } })).id;
    group[k] = (await db.technicianGroup.create({ data: { name: `${P}Group ${k}`, siteId: site[k] } })).id;
  }
  const person = async (key: Key, data: object = {}) => {
    who[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P506 ${key}`, ...data } })).id;
  };
  await person("admin", { userType: "TECHNICIAN" });
  await person("tech", { userType: "TECHNICIAN" });
  await person("atA", { siteId: site.a });
  await person("atB", { siteId: site.b });
  await person("stranger", { siteId: site.b });
  await person("nowhere");
  const add = (name: string, requester: Key, over: Partial<MaintenanceInput> = {}, by: Key = "admin") =>
    saveSchedule(null, { name: `${P}${name}`, kind: "REQUEST", subject: `${P}${name}`, requesterId: who[requester], startsAt: new Date(Date.now() + 86_400_000), recurrence: "DAILY", interval: 1, timeZone: "UTC", ...over }, who[by]);
  await add("sets A", "atB", { requestFields: { siteId: site.a } });
  await add("sets B", "atA", { requestFields: { siteId: site.b }, groupId: group.a });
  await add("of A", "atA");
  await add("of B", "atB", { groupId: group.a });
  await add("group A", "nowhere", { groupId: group.a });
  await add("group B", "nowhere", { groupId: group.b });
  await add("change of A", "atA", { kind: "CHANGE" });
  await add("change of B", "atB", { kind: "CHANGE" });
  await add("nowhere", "nowhere");
  await add("given", "atB", { technicianId: who.tech });
  await add("own", "atB", {}, "tech");
});
afterAll(async () => {
  await saveSetting("delegation", delegation);
  await cleanup();
  await db.$disconnect();
});

const as = (scopes: { view?: Grant["scope"]; edit?: Grant["scope"] }, over: Partial<CurrentUser> = {}): CurrentUser => ({
  id: who.tech, email: `tech${MARK}`, name: "P506 tech", userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [],
  grants: Object.entries(scopes).map(([action, scope]) => ({ module: "maintenance", action, scope })), ...over,
});
const strip = (names: string[]) => names.map((n) => n.slice(P.length)).sort();
const seen = async (user: CurrentUser, action: "view" | "edit" = "view") => {
  const where = scheduleWhereFor(user, action);
  return where ? strip((await db.maintenanceSchedule.findMany({ where: { AND: [where, { name: { startsWith: P } }] }, select: { name: true } })).map((m) => m.name)) : null;
};
const OWN = ["given", "own"];
const AT_A = ["change of A", "given", "group A", "of A", "own", "sets A"];

describe("maintenance schedules", () => {
  it("are limited to the scope of the right: the sites, the groups, the person's own", async () => {
    expect(await seen(as({ view: "SITE" }, { siteIds: [site.a] }))).toEqual(AT_A);
    expect(await seen(as({ view: "SITE" }, { siteIds: [site.b] }))).toEqual(["change of B", "given", "group B", "of B", "own", "sets B"]);
    expect(await seen(as({ view: "SITE" }))).toEqual(OWN);
    expect(await seen(as({ view: "GROUP" }, { groupIds: [group.b] }))).toEqual(["given", "group B", "own"]);
    expect(await seen(as({ view: "OWN" }, { siteIds: [site.a], groupIds: [group.a] }))).toEqual(OWN);
    expect((await seen(as({ view: "ALL" })))!.length).toBe(11);
    expect(await seen(as({}))).toBeNull();
  });

  it("may be seen without being changed", async () => {
    const user = as({ view: "ALL", edit: "SITE" }, { siteIds: [site.a] });
    expect([(await seen(user))!.length, await seen(user, "edit")]).toEqual([11, AT_A]);
    expect(await seen(as({ view: "ALL" }), "edit")).toBeNull();
  });

  it("are found by the search within the same limit", async () => {
    const found = async (user: CurrentUser) => strip((await globalSearch(user, "INTP506", 25, { module: "maintenance" })).flatMap((g) => g.hits.map((h) => h.title)));
    expect(await found(as({ view: "SITE" }, { siteIds: [site.a] }))).toEqual(AT_A);
    expect((await found(as({ view: "ALL" }))).length).toBe(11);
    expect(await found(as({}))).toEqual([]);
  });
});

describe("handing approvals on", () => {
  const said = (p: Promise<unknown>) => p.then(() => "done", (e: { message: string; fieldErrors?: object }) => ({ message: e.message, fields: e.fieldErrors }));

  it("answers an address nobody has and another company's person alike, whatever else is wrong", async () => {
    const day = 86_400_000;
    const now = Date.now();
    const periods = { good: [now, now + day], "ends before it starts": [now, now - day], "longer than a year": [now, now + 400 * day] };
    for (const [name, [from, to]] of Object.entries(periods)) {
      const ask = (delegateId: string) => said(addDelegation(who.atA, { delegateId, startsAt: new Date(from), endsAt: new Date(to), reason: null }));
      const unknown = await ask("");
      expect([name, await ask(who.stranger)]).toEqual([name, unknown]);
      if (name === "good") expect(unknown).toEqual({ message: "Check the highlighted fields.", fields: { delegateId: [NOBODY_TO_COVER] } });
      else expect(unknown).toMatchObject({ fields: { endsAt: [expect.any(String)] } });
    }
    expect(await db.approvalDelegation.count({ where: { delegatorId: who.atA } })).toBe(0);
  });

  it("does so for a single approval too", async () => {
    const me = { id: who.atA, name: "P506 atA", type: "user" as const };
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}Approval`, requesterId: who.atA }, me);
    await submitForApproval(r.id, [[who.atA]], me);
    const approval = await db.approval.findFirstOrThrow({ where: { stage: { requestId: r.id } } });
    const unknown = await said(delegateApproval(approval.id, "", me));
    expect(unknown).toEqual({ message: "Check the highlighted fields.", fields: { delegateEmail: [NOBODY_TO_COVER] } });
    expect(await said(delegateApproval(approval.id, who.stranger, me))).toEqual(unknown);
  });
});