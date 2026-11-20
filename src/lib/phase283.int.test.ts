// Phase 283: a user group's form lists only active people, and a purchase approval level's form only
// active technicians whose role may approve purchases. Both saves replaced the list with what was
// picked, so a member or approver switched off since was dropped by the next save. For a level that
// could leave nobody named, which lets anyone who may approve purchases decide it. They now stay.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { levelApproversAfterSave, saveUserGroupMembers } from "@/lib/group-members";

const MARK = "@p283.int.test";
const P = "INTP283 ";
const u = { on: "", off: "", approver: "", formerApprover: "", requester: "" };
let roleId = "";

async function cleanup() {
  await db.userGroup.deleteMany({ where: { name: { startsWith: P } } });
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((x) => x.id);
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  roleId = (await db.role.create({ data: { name: `${P}Buyer`, permissions: { create: [{ module: "purchases", action: "approve" }] } } })).id;
  const user = async (key: string, data: object, approves = false) =>
    (await db.user.create({ data: { email: `${key}${MARK}`, name: `P283 ${key}`, userType: "TECHNICIAN", ...data, ...(approves ? { roles: { create: { roleId } } } : {}) } })).id;
  u.on = await user("on", {});
  u.off = await user("off", { isActive: false });
  u.approver = await user("approver", {}, true);
  u.formerApprover = await user("former", { isActive: false }, true);
  u.requester = await user("requester", { userType: "REQUESTER" });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const sorted = (...ids: string[]) => [...ids].sort();

describe("a user group's members saved from its form", () => {
  it("keep the people the form did not list, and take those picked", async () => {
    const g = await db.userGroup.create({ data: { name: `${P}Floor 4`, members: { create: [{ userId: u.on }, { userId: u.off }] } } });
    await db.$transaction((tx) => saveUserGroupMembers(tx, g.id, [u.requester]));
    expect((await db.userGroupMember.findMany({ where: { groupId: g.id } })).map((m) => m.userId).sort()).toEqual(sorted(u.requester, u.off));
    await db.$transaction((tx) => saveUserGroupMembers(tx, g.id, []));
    expect((await db.userGroupMember.findMany({ where: { groupId: g.id } })).map((m) => m.userId)).toEqual([u.off]);
  });
});

describe("a purchase approval level's approvers saved from its form", () => {
  it("keep an approver switched off, and one whose role no longer approves", async () => {
    expect(await levelApproversAfterSave(db, [u.approver, u.formerApprover], [u.approver])).toEqual([u.approver, u.formerApprover]);
    // "on" is an active technician who cannot approve purchases: not listed on the form, so kept.
    expect(await levelApproversAfterSave(db, [u.approver, u.on], [])).toEqual([u.on]);
  });

  it("never become empty because the only approvers were switched off", async () => {
    expect(await levelApproversAfterSave(db, [u.formerApprover], [])).toEqual([u.formerApprover]);
  });

  it("take only active technicians from what was ticked", async () => {
    expect(await levelApproversAfterSave(db, [], [u.approver, u.off, u.requester, "missing"])).toEqual([u.approver]);
  });
});
