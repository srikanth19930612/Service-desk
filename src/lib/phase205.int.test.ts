// Phase 205: a change stage's own schedule (UAT's four dates, the Release stage's actual ones) and
// the Review stage's Next review on for changes and releases, as the reference has them: saved with
// the history, only on stages of the change's workflow, checked, and not copied by Copy change.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ChangeError, changeStageSchedules, createChange, saveChangeStageSchedule, updateChange } from "@/lib/changes/service";
import { copyChange } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { createRelease, updateRelease } from "@/lib/releases/service";
import { EMPTY_SCHEDULE } from "@/lib/releases/stage-schedule";

const MARK = "@p205.int.test";
const P = "INTP205 ";
let user: { id: string; name: string };
const actor = () => ({ id: user.id, name: user.name, type: "user" as const });
const at = (s: string) => new Date(s);
const ids = {} as Record<"normal" | "standard", string>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const recordIds = [...changes, ...releases].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: recordIds } }, { actorId: { in: users.map((x) => x.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: recordIds } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((x) => x.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((x) => x.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const x = await db.user.create({ data: { email: `tech${MARK}`, name: "P205 tech", userType: "TECHNICIAN" } });
  user = { id: x.id, name: x.name };
  const workflow = async (name: string) => (await db.changeWorkflow.findUniqueOrThrow({ where: { name } })).id;
  ids.normal = (await createChange({ title: `${P}Rotate keys`, workflowId: await workflow("Normal change") }, actor(), { canChooseWorkflow: true })).change.id;
  ids.standard = (await createChange({ title: `${P}Restart a service`, workflowId: await workflow("Standard change") }, actor(), { canChooseWorkflow: true })).change.id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const historyOf = (id: string, action: string) => db.auditLog.findMany({ where: { entityId: id, action }, orderBy: { createdAt: "asc" } });
const labels = (rows: { changes: unknown }[]) => rows.flatMap((r) => ((r.changes as { changes?: { label: string }[] }).changes ?? []).map((c) => c.label));

describe("a change's stage schedule", () => {
  it("keeps UAT's four dates and the Release stage's actual ones only, with the history", async () => {
    const uat = { scheduledStart: at("2031-09-01T03:30:00Z"), scheduledEnd: at("2031-09-02T12:30:00Z"), actualStart: at("2031-09-01T04:00:00Z"), actualEnd: null };
    await saveChangeStageSchedule(ids.normal, "uat", uat, actor());
    // Scheduled dates given for the Release stage are not kept: it has actual dates only.
    await saveChangeStageSchedule(ids.normal, "release", { ...uat, actualStart: at("2031-09-03T04:00:00Z"), actualEnd: at("2031-09-03T06:00:00Z") }, actor());
    expect(await changeStageSchedules(ids.normal)).toEqual({ uat, release: { ...EMPTY_SCHEDULE, actualStart: at("2031-09-03T04:00:00Z"), actualEnd: at("2031-09-03T06:00:00Z") } });
    const log = await historyOf(ids.normal, "change.stage_schedule");
    expect(log.map((l) => (l.changes as { detail: string }).detail)).toEqual(["UAT", "Release"]);
    expect(labels(log)).toEqual(["UAT scheduled start", "UAT scheduled end", "UAT actual start", "Release actual start", "Release actual end"]);
    // The same dates again write nothing.
    await saveChangeStageSchedule(ids.normal, "uat", uat, actor());
    expect(await historyOf(ids.normal, "change.stage_schedule")).toHaveLength(2);
  });

  it("is refused on a stage without one, a stage outside the workflow, with an end before its start, or on a closed change", async () => {
    const refused = (id: string, stage: string, s = EMPTY_SCHEDULE): Promise<ChangeError> =>
      saveChangeStageSchedule(id, stage, s, actor()).then(
        () => Promise.reject(new Error("saved")),
        (e: unknown) => e as ChangeError,
      );
    for (const stage of ["planning", "review", "close", "testing"]) expect((await refused(ids.normal, stage)).message).toBe("That stage has no schedule of its own.");
    expect((await refused(ids.standard, "uat")).message).toBe("That stage is not part of this change's workflow.");
    expect((await refused(ids.normal, "uat", { ...EMPTY_SCHEDULE, actualStart: at("2031-09-02T00:00:00Z"), actualEnd: at("2031-09-01T00:00:00Z") })).fieldErrors).toEqual({ actualEnd: ["The actual end must be after the actual start."] });
    const closed = (await createChange({ title: `${P}Done already`, workflowId: (await db.change.findUniqueOrThrow({ where: { id: ids.normal } })).workflowId }, actor(), { canChooseWorkflow: true })).change;
    await db.change.update({ where: { id: closed.id }, data: { completedAt: new Date() } });
    expect((await refused(closed.id, "uat", { ...EMPTY_SCHEDULE, scheduledStart: at("2031-09-01T00:00:00Z") })).message).toBe("This change is closed.");
    expect(await db.changeStageSchedule.count({ where: { changeId: { in: [ids.standard, closed.id] } } })).toBe(0);
  });
});

describe("the Review stage's Next review on", () => {
  it("is saved on a change and a release with the history, and not copied with a change", async () => {
    await updateChange(ids.normal, { nextReviewAt: at("2031-12-01T05:30:00Z") }, actor());
    expect((await db.change.findUniqueOrThrow({ where: { id: ids.normal } })).nextReviewAt).toEqual(at("2031-12-01T05:30:00Z"));
    expect(labels(await historyOf(ids.normal, "change.updated"))).toContain("Next review on");
    const release = await createRelease({ title: `${P}Directory upgrade` }, actor());
    await updateRelease(release.id, { nextReviewAt: at("2032-01-15T05:30:00Z") }, actor());
    expect((await db.release.findUniqueOrThrow({ where: { id: release.id } })).nextReviewAt).toEqual(at("2032-01-15T05:30:00Z"));
    expect(labels(await historyOf(release.id, "release.updated"))).toEqual(["Next review on"]);
    const copy = await copyChange(ids.normal, actor(), { canChooseWorkflow: true });
    expect((await db.change.findUniqueOrThrow({ where: { id: copy.id } })).nextReviewAt).toBeNull();
    expect(await changeStageSchedules(copy.id)).toEqual({});
  });
});
