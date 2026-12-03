// Phase 296: the stage status form lists a change's or release's own status even when the stage no
// longer offers it (switched off since, or set by the system), and sends it back with the comment. The
// status save takes its own status as no change instead of refusing it; another one switched off is
// still refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, setStatus, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createRelease, setReleaseStatus } from "@/lib/releases/service";

const MARK = "@p296.int.test";
const P = "INTP296 ";
let actor: ChangeActor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...changes, ...releases].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { contains: P } }] } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.stageStatus.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P296 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** Two statuses of the record's stage, made for the test: the record is put on the first, then both are switched off. */
async function offStatuses(module: "CHANGE" | "RELEASE", stage: string) {
  const own = await db.stageStatus.create({ data: { module, stage, name: `${P}Own`, sortOrder: 9998 } });
  const other = await db.stageStatus.create({ data: { module, stage, name: `${P}Other`, sortOrder: 9999 } });
  return { own, other, off: () => db.stageStatus.updateMany({ where: { id: { in: [own.id, other.id] } }, data: { isActive: false } }) };
}

describe("a record's own stage status switched off since", () => {
  it("is no change for a change, and another switched-off status is still refused", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Patch`, workflowId: standard }, actor, { canChooseWorkflow: true });
    const s = await offStatuses("CHANGE", change.stage);
    await db.change.update({ where: { id: change.id }, data: { statusId: s.own.id } });
    await s.off();
    await expect(setStatus(change.id, s.own.id, "Still on it", actor)).resolves.toBeUndefined();
    expect((await db.change.findUniqueOrThrow({ where: { id: change.id } })).statusId).toBe(s.own.id);
    await expect(setStatus(change.id, s.other.id, null, actor)).rejects.toThrow("That status is not available in this stage.");
  });

  it("is no change for a release, and another switched-off status is still refused", async () => {
    const release = await createRelease({ title: `${P}Payroll` }, actor);
    const s = await offStatuses("RELEASE", release.stage);
    await db.release.update({ where: { id: release.id }, data: { statusId: s.own.id } });
    await s.off();
    await expect(setReleaseStatus(release.id, s.own.id, "Still on it", actor)).resolves.toBeUndefined();
    expect((await db.release.findUniqueOrThrow({ where: { id: release.id } })).statusId).toBe(s.own.id);
    await expect(setReleaseStatus(release.id, s.other.id, null, actor)).rejects.toThrow("That status is not available in this stage.");
  });
});
