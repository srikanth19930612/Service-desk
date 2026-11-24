// Phase 310: the technician group, user group and purchase approval level forms keep the people they
// cannot list (Phases 279 and 283) and now name each with a Remove box. A save drops those ticked
// Remove, and only them: what was ticked stays, other kept people stay, and Remove adds no one.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { levelApproversAfterSave, saveGroupMembers, saveUserGroupMembers } from "@/lib/group-members";

const MARK = "@p310.int.test";
const P = "INTP310 ";
const u = { on: "", gone: "", gone2: "", approver: "", formerApprover: "" };
let roleId = "";

async function cleanup() {
  await db.userGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((x) => x.id);
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  roleId = (await db.role.create({ data: { name: `${P}Buyer`, permissions: { create: [{ module: "purchases", action: "approve" }] } } })).id;
  const user = async (key: string, data: object, approves = false) =>
    (await db.user.create({ data: { email: `${key}${MARK}`, name: `P310 ${key}`, userType: "TECHNICIAN", ...data, ...(approves ? { roles: { create: { roleId } } } : {}) } })).id;
  u.on = await user("on", {});
  u.gone = await user("gone", { isActive: false });
  u.gone2 = await user("gone2", { isActive: false });
  u.approver = await user("approver", {}, true);
  u.formerApprover = await user("former", { isActive: false }, true);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const sorted = (...ids: string[]) => [...ids].sort();

describe("Remove beside a kept person", () => {
  it("takes a switched-off member off a technician group, keeping the others", async () => {
    const g = await db.technicianGroup.create({ data: { name: `${P}Network`, members: { create: [{ userId: u.on }, { userId: u.gone }, { userId: u.gone2 }] } } });
    const { members } = await db.$transaction((tx) => saveGroupMembers(tx, g.id, [u.on], [u.gone]));
    expect(sorted(...members)).toEqual(sorted(u.on, u.gone2));
    expect(sorted(...(await db.technicianGroupMember.findMany({ where: { groupId: g.id } })).map((m) => m.userId))).toEqual(sorted(u.on, u.gone2));
    // Remove does not take off someone ticked, nor add someone who was not a member.
    const again = await db.$transaction((tx) => saveGroupMembers(tx, g.id, [u.on], [u.on, u.approver]));
    expect(sorted(...again.members)).toEqual(sorted(u.on, u.gone2));
  });

  it("takes a switched-off member off a user group", async () => {
    const g = await db.userGroup.create({ data: { name: `${P}Finance`, members: { create: [{ userId: u.on }, { userId: u.gone }, { userId: u.gone2 }] } } });
    const members = await db.$transaction((tx) => saveUserGroupMembers(tx, g.id, [u.on], [u.gone, u.gone2]));
    expect(members).toEqual([u.on]);
  });

  it("takes a kept approver off a purchase approval level, even the last one named", async () => {
    expect(await levelApproversAfterSave(db, [u.approver, u.formerApprover], [u.approver], [u.formerApprover])).toEqual([u.approver]);
    // Removing every named approver leaves the level open to anyone who may approve purchases.
    expect(await levelApproversAfterSave(db, [u.formerApprover], [], [u.formerApprover])).toEqual([]);
    // Without Remove the kept approver stays (Phase 283).
    expect(await levelApproversAfterSave(db, [u.formerApprover], [])).toEqual([u.formerApprover]);
  });
});
