// Phase 279: a technician group's form lists only active technicians, and a technician's form only
// active groups; both saves replaced every membership with the boxes ticked, so a membership the form
// never showed was lost on the next save. The saves now replace only what the form listed.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { saveGroupMembers, saveUserGroups } from "@/lib/group-members";

const MARK = "@p279.int.test";
const P = "INTP279 ";
const u = { active: "", inactive: "", requester: "", other: "" };
const g = { active: "", inactive: "", another: "" };

async function cleanup() {
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const user = async (key: string, data: object) => (await db.user.create({ data: { email: `${key}${MARK}`, name: `P279 ${key}`, userType: "TECHNICIAN", ...data } })).id;
  u.active = await user("active", {});
  u.inactive = await user("inactive", { isActive: false });
  u.requester = await user("requester", { userType: "REQUESTER" });
  u.other = await user("other", {});
  const group = async (name: string, isActive = true) => (await db.technicianGroup.create({ data: { name: `${P}${name}`, isActive } })).id;
  g.active = await group("active");
  g.inactive = await group("inactive", false);
  g.another = await group("another");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const membersOf = async (groupId: string) => (await db.technicianGroupMember.findMany({ where: { groupId } })).map((m) => m.userId).sort();
const groupsOf = async (userId: string) => (await db.technicianGroupMember.findMany({ where: { userId } })).map((m) => m.groupId).sort();
const sorted = (...ids: string[]) => [...ids].sort();

describe("a technician group's members saved from its form", () => {
  it("keep the members the form did not list, and take the technicians ticked", async () => {
    await db.technicianGroupMember.createMany({ data: [u.active, u.inactive, u.requester].map((userId) => ({ groupId: g.active, userId })) });
    // The form lists the active technicians; only "active" was ticked, and "other" is ticked now.
    const saved = await db.$transaction((tx) => saveGroupMembers(tx, g.active, [u.active, u.other]));
    expect(saved.unseen.sort()).toEqual(sorted(u.inactive, u.requester));
    expect(await membersOf(g.active)).toEqual(sorted(u.active, u.inactive, u.requester, u.other));
    // Everything unticked: only the listed technicians go.
    await db.$transaction((tx) => saveGroupMembers(tx, g.active, []));
    expect(await membersOf(g.active)).toEqual(sorted(u.inactive, u.requester));
  });

  it("start a new group with the technicians ticked", async () => {
    await db.$transaction((tx) => saveGroupMembers(tx, g.another, [u.active]));
    expect(await membersOf(g.another)).toEqual([u.active]);
  });
});

describe("a technician's groups saved from their form", () => {
  it("keep the groups the form did not list, and take the groups ticked", async () => {
    await db.technicianGroupMember.deleteMany({ where: { userId: u.other } });
    await db.technicianGroupMember.createMany({ data: [g.active, g.inactive].map((groupId) => ({ groupId, userId: u.other })) });
    expect(await db.$transaction((tx) => saveUserGroups(tx, u.other, [g.another]))).toEqual([g.another, g.inactive]);
    expect(await groupsOf(u.other)).toEqual(sorted(g.another, g.inactive));
    await db.$transaction((tx) => saveUserGroups(tx, u.other, []));
    expect(await groupsOf(u.other)).toEqual([g.inactive]);
  });
});
