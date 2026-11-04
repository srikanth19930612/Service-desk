// Phase 135: release roles' "Allow to add or edit approvals" and "Allow to delete approvals".
// A role holder may add or delete approval levels on a stage they edit only when a role they
// hold allows it; the release manager and engineer do by default. The QA manager role is put
// back afterwards.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRelease } from "@/lib/releases/service";
import { stageRights } from "@/lib/stage-roles";

const MARK = "@p135.int.test";
const P = "INTP135 ";
let qa = { id: "", name: "" };
let engineer = { id: "", name: "" };
let saved = { addApprovals: false, deleteApprovals: false };
const scoped = (id: string) => ({ id, groupIds: [], siteIds: [], grants: [{ module: "releases", action: "view", scope: "OWN" as const }, { module: "releases", action: "edit", scope: "OWN" as const }] });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: releases.map((r) => r.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: releases.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  qa = await db.user.create({ data: { email: `qa${MARK}`, name: "P135 QA", userType: "TECHNICIAN" }, select: { id: true, name: true } });
  engineer = await db.user.create({ data: { email: `eng${MARK}`, name: "P135 Engineer", userType: "TECHNICIAN" }, select: { id: true, name: true } });
  const role = await db.stageRole.findUniqueOrThrow({ where: { module_key: { module: "RELEASE", key: "qaManager" } } });
  saved = { addApprovals: role.addApprovals, deleteApprovals: role.deleteApprovals };
  await db.stageRole.update({ where: { id: role.id }, data: { addApprovals: false, deleteApprovals: false } });
});

afterAll(async () => {
  await db.stageRole.update({ where: { module_key: { module: "RELEASE", key: "qaManager" } }, data: saved });
  await cleanup();
  await db.$disconnect();
});

describe("release roles and approval levels", () => {
  it("let a holder add or delete levels only when a role they hold allows it", async () => {
    const r = await createRelease({ title: `${P}Payroll 9`, qaManagerId: qa.id, engineerId: engineer.id }, { id: engineer.id, name: engineer.name, type: "user" });
    await db.release.update({ where: { id: r.id }, data: { stage: "testing" } });
    const qaRights = (await stageRights(scoped(qa.id), "RELEASE", r.id))!;
    // The QA manager edits Testing, but its role does not allow approvals.
    expect(qaRights.canEdit("testing")).toBe(true);
    expect(qaRights.canAddApprovals("testing")).toBe(false);
    expect(qaRights.canDeleteApprovals("testing")).toBe(false);

    await db.stageRole.update({ where: { module_key: { module: "RELEASE", key: "qaManager" } }, data: { addApprovals: true } });
    const after = (await stageRights(scoped(qa.id), "RELEASE", r.id))!;
    expect(after.canAddApprovals("testing")).toBe(true);
    expect(after.canDeleteApprovals("testing")).toBe(false);

    // The engineer's role allows both by default, on the stages it edits (Deployment, not Testing).
    const eng = (await stageRights(scoped(engineer.id), "RELEASE", r.id))!;
    expect(eng.canAddApprovals("testing")).toBe(false);
    expect(eng.canAddApprovals("deployment")).toBe(true);
    expect(eng.canDeleteApprovals("deployment")).toBe(true);
  });
});
