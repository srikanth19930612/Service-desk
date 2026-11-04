// Phase 133: a role's "Filter users based on criteria". A built-in release role and a custom
// change role refuse people outside their criteria when newly given; whoever already holds a
// role keeps it when a filter is set later. The built-in role's filter is put back afterwards.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createRelease, updateRelease } from "@/lib/releases/service";
import { syncRoleHolders } from "@/lib/stage-roles";

const MARK = "@p133.int.test";
const P = "INTP133 ";
let inside = { id: "", name: "" };
let outside = { id: "", name: "" };
let departmentId = "";
let savedFilter: unknown = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...releases, ...changes].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.stageRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  departmentId = (await db.department.create({ data: { name: `${P}Platform` } })).id;
  inside = await db.user.create({ data: { email: `inside${MARK}`, name: "P133 Inside", userType: "TECHNICIAN", departmentId }, select: { id: true, name: true } });
  outside = await db.user.create({ data: { email: `outside${MARK}`, name: "P133 Outside", userType: "TECHNICIAN" }, select: { id: true, name: true } });
  savedFilter = (await db.stageRole.findUniqueOrThrow({ where: { module_key: { module: "RELEASE", key: "engineer" } } })).userFilter;
});

afterAll(async () => {
  await db.stageRole.update({ where: { module_key: { module: "RELEASE", key: "engineer" } }, data: { userFilter: savedFilter as object } });
  await cleanup();
  await db.$disconnect();
});

const actor = () => ({ id: inside.id, name: inside.name, type: "user" as const });

describe("a role's user criteria", () => {
  it("hold for a built-in release role when someone is newly given it, not for who holds it", async () => {
    const before = await createRelease({ title: `${P}Before the filter`, engineerId: outside.id }, actor());
    await db.stageRole.update({ where: { module_key: { module: "RELEASE", key: "engineer" } }, data: { userFilter: { departmentIds: [departmentId] } } });

    await expect(createRelease({ title: `${P}Outsider`, engineerId: outside.id }, actor())).rejects.toMatchObject({ fieldErrors: { engineerId: [expect.stringContaining("criteria")] } });
    const ok = await createRelease({ title: `${P}Insider`, engineerId: inside.id }, actor());
    expect(ok.engineerId).toBe(inside.id);
    await expect(updateRelease(ok.id, { engineerId: outside.id }, actor())).rejects.toMatchObject({ fieldErrors: { engineerId: [expect.any(String)] } });
    // The engineer given before the filter stays through other edits.
    await updateRelease(before.id, { title: `${P}Before the filter, renamed` }, actor());
    expect((await db.release.findUniqueOrThrow({ where: { id: before.id } })).engineerId).toBe(outside.id);
  });

  it("hold for a custom change role", async () => {
    const role = await db.stageRole.create({
      data: { module: "CHANGE", key: "role_intp133_vip", name: `${P}VIP liaison`, playedBy: "TECHNICIANS", userFilter: { vipOnly: true }, permissions: { submission: { view: true } } },
    });
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Move the VIP floor`, workflowId: standard, ownerId: inside.id }, actor(), { canChooseWorkflow: true });
    await expect(db.$transaction((tx) => syncRoleHolders(tx, "CHANGE", change.id, { [role.id]: outside.id }))).rejects.toMatchObject({ fieldErrors: { [`role:${role.id}`]: [expect.any(String)] } });
    await db.user.update({ where: { id: outside.id }, data: { isVip: true } });
    await db.$transaction((tx) => syncRoleHolders(tx, "CHANGE", change.id, { [role.id]: outside.id }));
    expect(await db.changeRoleHolder.count({ where: { changeId: change.id, roleId: role.id, userId: outside.id } })).toBe(1);
  });
});
