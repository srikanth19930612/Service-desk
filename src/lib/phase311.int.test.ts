// Phase 311: a technician's form in Setup > Users keeps their memberships of switched-off groups
// (Phase 279) and now names them, each with a Remove box. A save drops those ticked Remove, and only
// them: ticked groups stay, other kept groups stay, and Remove joins them to nothing.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { saveUserGroups } from "@/lib/group-members";

const MARK = "@p311.int.test";
const P = "INTP311 ";
const g = { on: "", old: "", older: "", other: "" };
let techId = "";

async function cleanup() {
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P311 Tech", userType: "TECHNICIAN" } })).id;
  const group = async (name: string, isActive: boolean, member: boolean) =>
    (await db.technicianGroup.create({ data: { name: `${P}${name}`, isActive, ...(member ? { members: { create: { userId: techId } } } : {}) } })).id;
  g.on = await group("Network", true, true);
  g.old = await group("Old desk", false, true);
  g.older = await group("Older desk", false, true);
  g.other = await group("Not theirs", false, false);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const groupsOf = async () => (await db.technicianGroupMember.findMany({ where: { userId: techId } })).map((m) => m.groupId).sort();

describe("Remove beside a switched-off group on a technician's form", () => {
  it("takes that membership off and keeps the rest", async () => {
    await db.$transaction((tx) => saveUserGroups(tx, techId, [g.on], [g.old]));
    expect(await groupsOf()).toEqual([g.on, g.older].sort());
  });

  it("neither leaves a ticked group nor joins a group the person was not in", async () => {
    await db.$transaction((tx) => saveUserGroups(tx, techId, [g.on], [g.on, g.other]));
    expect(await groupsOf()).toEqual([g.on, g.older].sort());
  });

  it("keeps a switched-off group without Remove (Phase 279)", async () => {
    await db.$transaction((tx) => saveUserGroups(tx, techId, []));
    expect(await groupsOf()).toEqual([g.older]);
  });
});
