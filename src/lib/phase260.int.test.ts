// Phase 260: the reference's Delegate Approvals to an organization role on the real database: the
// holder of the role for an absent approver's own department decides for them, sees and is told of
// their approvals, while the approver is on leave and has no delegation of their own; not after,
// not for a meeting, not when the setting is off; the approver waits when they may not act.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { actingFor, addDelegation, approverIdsFor, delegatesOf, delegatorsOf, roleCover } from "@/lib/delegation";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p260.int.test";
const P = "INTP260 ";
const people = { approver: "", holder: "", other: "", delegate: "", elsewhere: "" };
let original: Awaited<ReturnType<typeof getSetting<"delegation">>>;
let roleId = "";
let deptId = "";
const hour = 3_600_000;
const at = (h: number) => new Date(Date.now() + h * hour);

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.approvalDelegation.deleteMany({ where: { OR: [{ delegatorId: { in: ids } }, { delegateId: { in: ids } }] } });
  await db.technicianUnavailability.deleteMany({ where: { userId: { in: ids } } });
  await db.orgRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.unavailabilityType.deleteMany({ where: { name: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  original = await getSetting("delegation");
  deptId = (await db.department.create({ data: { name: `${P}Finance` } })).id;
  const otherDept = (await db.department.create({ data: { name: `${P}Sales` } })).id;
  for (const key of Object.keys(people) as (keyof typeof people)[]) {
    people[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P260 ${key}`, userType: "TECHNICIAN", departmentId: key === "elsewhere" ? otherDept : deptId } })).id;
  }
  roleId = (await db.orgRole.create({ data: { name: `${P}Cover`, level: "DEPARTMENT", holders: { create: { scopeId: deptId, userId: people.holder } } } })).id;
  // On leave now, for a day.
  await db.technicianUnavailability.create({ data: { userId: people.approver, startsAt: at(-1), endsAt: at(24) } });
});

afterAll(async () => {
  await saveSetting("delegation", original);
  await cleanup();
  await db.$disconnect();
});

const set = (over: Partial<typeof original>) => saveSetting("delegation", { ...original, enabled: true, originalApproverActs: true, approvals: "orgRole", approvalsRoleId: roleId, ...over });

describe("approvals of an approver on leave", () => {
  it("go to the role's holder for the approver's department: deciding, listing and notices", async () => {
    await set({});
    expect(await roleCover(db, people.approver)).toMatchObject({ id: people.holder });
    expect(await actingFor(db, people.approver, people.holder)).toEqual({ onBehalfOf: "P260 approver" });
    expect(await actingFor(db, people.approver, people.other)).toBeNull();
    expect((await delegatorsOf(db, people.holder)).map((d) => d.id)).toContain(people.approver);
    expect(await approverIdsFor(db, people.holder)).toEqual(expect.arrayContaining([people.holder, people.approver]));
    expect((await delegatesOf(db, [people.approver])).map((d) => d.id)).toEqual([people.holder]);
    // The approver may still decide while allowed to.
    expect(await actingFor(db, people.approver, people.approver)).toEqual({ onBehalfOf: null });
  });

  it("stop when the leave ends, and never for a meeting, nobody holding the role, or the setting off", async () => {
    await set({});
    expect(await actingFor(db, people.approver, people.holder, at(48))).toBeNull();
    // A meeting is not leave.
    const meeting = await db.unavailabilityType.create({ data: { name: `${P}Meeting`, isLeave: false } });
    await db.technicianUnavailability.create({ data: { userId: people.other, startsAt: at(-1), endsAt: at(24), typeId: meeting.id } });
    expect(await roleCover(db, people.other)).toBeNull();
    // Nobody holds the role for that department.
    await db.technicianUnavailability.create({ data: { userId: people.elsewhere, startsAt: at(-1), endsAt: at(24) } });
    expect(await roleCover(db, people.elsewhere)).toBeNull();
    // A technician-group role has no holder for a person.
    const groupRole = await db.orgRole.create({ data: { name: `${P}Group head`, level: "GROUP", holders: { create: { scopeId: deptId, userId: people.holder } } } });
    await set({ approvalsRoleId: groupRole.id });
    expect(await roleCover(db, people.approver)).toBeNull();
    await set({ approvals: "none" });
    expect(await actingFor(db, people.approver, people.holder)).toBeNull();
    await set({ enabled: false });
    expect(await delegatesOf(db, [people.approver])).toEqual([]);
  });

  it("give way to the approver's own delegation, and make the approver wait when they may not act", async () => {
    await set({ originalApproverActs: false });
    expect(await actingFor(db, people.approver, people.approver)).toBeNull();
    expect(await approverIdsFor(db, people.approver)).toEqual([]);
    await set({});
    await addDelegation(people.approver, { delegateId: people.delegate, startsAt: at(-1), endsAt: at(24), reason: null });
    expect(await roleCover(db, people.approver)).toBeNull();
    expect(await actingFor(db, people.approver, people.holder)).toBeNull();
    expect(await actingFor(db, people.approver, people.delegate)).toEqual({ onBehalfOf: "P260 approver" });
    expect((await delegatesOf(db, [people.approver])).map((d) => d.id)).toEqual([people.delegate]);
  });
});
