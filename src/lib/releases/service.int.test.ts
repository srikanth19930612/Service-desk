import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { addTask, setTaskStatus } from "@/lib/work/items";
import { advanceRelease, cancelRelease, createRelease, linkChange, sendBackRelease, setReleaseStatus, unlinkChange, type ReleaseActor } from "./service";
import { RELEASE_STAGE_KEYS } from "./stages";

const MARK = "@rl.int.test";
let actor: ReleaseActor;
let manager: ReleaseActor;

async function cleanup() {
  const releases = await db.release.findMany({ where: { title: { startsWith: "INTRL " } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: "INTRL " } }, select: { id: true } });
  const ids = [...releases, ...changes].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `eng${MARK}`, name: "RL Engineer", userType: "TECHNICIAN" } });
  const m = await db.user.create({ data: { email: `mgr${MARK}`, name: "RL Manager", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
  manager = { id: m.id, name: m.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("releases", () => {
  it("walks every stage, gated by stage tasks, and completes", async () => {
    const r = await createRelease({ title: "INTRL Payroll 2.0", managerId: manager.id }, actor);
    expect(r.stage).toBe("submission");
    // The manager is told about the new release: its status, and (Phase 48) that it is theirs to manage.
    const toManager = await db.emailMessage.findMany({ where: { entityType: "Release", entityId: r.id, toAddresses: { has: `mgr${MARK}` } }, select: { subject: true } });
    expect(toManager.filter((m) => m.subject.includes("Release status")).length).toBe(1);
    expect(toManager.filter((m) => m.subject.includes("You are the manager")).length).toBe(1);
    const owner = { kind: "release" as const, id: r.id };
    const t = await addTask(owner, { title: "Write release notes", stage: "submission" }, actor);
    await expect(advanceRelease(r.id, null, actor)).rejects.toThrow(/Submission tasks first/);
    await setTaskStatus(owner, t.id, "COMPLETED", actor);
    for (let i = 1; i < RELEASE_STAGE_KEYS.length; i++) await advanceRelease(r.id, null, actor);
    const now = await db.release.findUniqueOrThrow({ where: { id: r.id } });
    expect(now.stage).toBe("closure");
    await expect(advanceRelease(r.id, null, actor)).rejects.toThrow(/last stage/);
    const done = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "RELEASE", systemKey: "closure.completed" } } });
    await setReleaseStatus(r.id, done.id, null, actor);
    expect((await db.release.findUniqueOrThrow({ where: { id: r.id } })).completedAt).not.toBeNull();
  });

  it("refuses change statuses and stages that are not its own", async () => {
    const r = await createRelease({ title: "INTRL Wrong status" }, actor);
    const changeStatus = await db.stageStatus.findFirstOrThrow({ where: { module: "CHANGE", stage: "submission", systemKey: null } });
    await expect(setReleaseStatus(r.id, changeStatus.id, null, actor)).rejects.toThrow(/not available/);
    await advanceRelease(r.id, null, actor);
    await expect(sendBackRelease(r.id, "testing", "no", actor)).rejects.toThrow(/earlier stage/);
    await sendBackRelease(r.id, "submission", "Scope changed.", actor);
    await cancelRelease(r.id, "Merged into another release.", actor);
    expect((await db.release.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } })).status.systemKey).toBe("closure.cancelled");
  });

  it("links changes and records it on both sides", async () => {
    const { change } = await createChange({ title: "INTRL Database upgrade" }, actor);
    const r = await createRelease({ title: "INTRL Bundle" }, actor, { fromChangeId: change.id });
    expect(await db.releaseChangeLink.count({ where: { releaseId: r.id } })).toBe(1);
    const changeHistory = await db.auditLog.findMany({ where: { entityType: "Change", entityId: change.id } });
    expect(changeHistory.map((h) => h.action)).toContain("change.release_linked");
    await unlinkChange(r.id, change.id, actor);
    await linkChange(r.id, change.id, actor);
    expect(await db.releaseChangeLink.count({ where: { releaseId: r.id } })).toBe(1);
  });
});
