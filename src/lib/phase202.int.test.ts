// Phase 202: a release stage's own schedule (Development to Review), as the reference has it: the
// four dates saved by stage with the history, the checks and refusals, and Copy release bringing a
// ticked stage's scheduled dates (never its actual ones).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyReleaseParts, releaseCopySource } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { readCopyParts } from "@/lib/releases/copy-parts";
import { createRelease, ReleaseError, releaseStageSchedules, saveReleaseStageSchedule, trashRelease } from "@/lib/releases/service";
import { EMPTY_SCHEDULE } from "@/lib/releases/stage-schedule";

const MARK = "@p202.int.test";
const P = "INTP202 ";
let user: { id: string; name: string; email: string };
const actor = () => ({ id: user.id, name: user.name, type: "user" as const });
const viewer = () => ({ id: user.id, email: user.email, name: user.name, userType: "TECHNICIAN" as const, siteId: null, siteIds: [], groupIds: [], grants: [{ module: "releases", action: "view", scope: "ALL" as const }] });
const at = (s: string) => new Date(s);

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: releases.map((r) => r.id) } }, { actorId: { in: users.map((x) => x.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: releases.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((x) => x.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((x) => x.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const x = await db.user.create({ data: { email: `tech${MARK}`, name: "P202 tech", userType: "TECHNICIAN" } });
  user = { id: x.id, name: x.name, email: x.email };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const historyOf = (id: string) => db.auditLog.findMany({ where: { entityType: "Release", entityId: id, action: "release.stage_schedule" }, orderBy: { createdAt: "asc" } });

describe("a stage's schedule", () => {
  it("is saved by stage with the history, and a save changing nothing writes nothing", async () => {
    const r = await createRelease({ title: `${P}Directory upgrade` }, actor());
    expect(await releaseStageSchedules(r.id)).toEqual({});
    const testing = { ...EMPTY_SCHEDULE, scheduledStart: at("2031-09-01T03:30:00Z"), scheduledEnd: at("2031-09-05T12:30:00Z") };
    await saveReleaseStageSchedule(r.id, "testing", testing, actor());
    await saveReleaseStageSchedule(r.id, "review", { ...EMPTY_SCHEDULE, actualStart: at("2031-10-01T04:00:00Z") }, actor());
    expect(await releaseStageSchedules(r.id)).toEqual({ testing, review: { ...EMPTY_SCHEDULE, actualStart: at("2031-10-01T04:00:00Z") } });
    let log = await historyOf(r.id);
    expect(log.map((l) => (l.changes as { detail: string }).detail)).toEqual(["Testing", "Review"]);
    expect((log[0].changes as { changes: { label: string; to: string }[] }).changes.map((c) => [c.label, c.to])).toEqual([
      ["Testing scheduled start", "2031-09-01T03:30:00.000Z"],
      ["Testing scheduled end", "2031-09-05T12:30:00.000Z"],
    ]);
    // The actual dates come later; the same dates again write nothing.
    await saveReleaseStageSchedule(r.id, "testing", { ...testing, actualStart: at("2031-09-02T04:00:00Z"), actualEnd: at("2031-09-04T10:00:00Z") }, actor());
    await saveReleaseStageSchedule(r.id, "testing", { ...testing, actualStart: at("2031-09-02T04:00:00Z"), actualEnd: at("2031-09-04T10:00:00Z") }, actor());
    log = await historyOf(r.id);
    expect(log).toHaveLength(3);
    expect((log[2].changes as { changes: { label: string }[] }).changes.map((c) => c.label)).toEqual(["Testing actual start", "Testing actual end"]);
    // Clearing a date.
    await saveReleaseStageSchedule(r.id, "testing", { ...testing, scheduledEnd: null, actualStart: at("2031-09-02T04:00:00Z"), actualEnd: at("2031-09-04T10:00:00Z") }, actor());
    expect((await releaseStageSchedules(r.id)).testing?.scheduledEnd).toBeNull();
    expect(await db.releaseStageSchedule.count({ where: { releaseId: r.id } })).toBe(2);
  });

  it("refuses an end before its start, a stage without a schedule, and a release in the trash, saving nothing", async () => {
    const r = await createRelease({ title: `${P}Patch window` }, actor());
    const refused = (stage: string, s = EMPTY_SCHEDULE, id = r.id): Promise<ReleaseError> =>
      saveReleaseStageSchedule(id, stage, s, actor()).then(
        () => Promise.reject(new Error(`the ${stage} schedule was saved`)),
        (e: unknown) => e as ReleaseError,
      );
    const backwards = await refused("uat", { ...EMPTY_SCHEDULE, scheduledStart: at("2031-09-05T00:00:00Z"), scheduledEnd: at("2031-09-01T00:00:00Z") });
    expect(backwards).toBeInstanceOf(ReleaseError);
    expect(backwards.fieldErrors).toEqual({ scheduledEnd: ["The scheduled end must be after the scheduled start."] });
    for (const stage of ["submission", "planning", "closure", "mars"]) expect((await refused(stage)).message).toBe("That stage has no schedule of its own.");
    expect((await refused("uat", { ...EMPTY_SCHEDULE, actualEnd: new Date(Number.NaN) })).fieldErrors).toEqual({ actualEnd: ["Enter a date and time."] });
    await trashRelease(r.id, actor());
    expect((await refused("uat", { ...EMPTY_SCHEDULE, scheduledStart: at("2031-09-01T00:00:00Z") })).message).toBe("That release no longer exists.");
    expect(await db.releaseStageSchedule.count({ where: { releaseId: r.id } })).toBe(0);
    expect(await historyOf(r.id)).toHaveLength(0);
  });
});

describe("Copy release", () => {
  it("brings a ticked stage's scheduled dates, never the actual ones, and nothing for unticked stages", async () => {
    const r = await createRelease({ title: `${P}Mail upgrade` }, actor());
    await saveReleaseStageSchedule(r.id, "testing", { scheduledStart: at("2031-09-01T03:30:00Z"), scheduledEnd: at("2031-09-05T12:30:00Z"), actualStart: at("2031-09-02T03:30:00Z"), actualEnd: null }, actor());
    await saveReleaseStageSchedule(r.id, "deployment", { ...EMPTY_SCHEDULE, scheduledStart: at("2031-09-10T03:30:00Z") }, actor());
    const copy = await createRelease({ title: `${P}Mail upgrade (copy)` }, actor());
    await copyReleaseParts((await releaseCopySource(viewer(), r.id))!, copy, readCopyParts(["schedule:testing", "schedule:uat"]), [], actor());
    expect(await releaseStageSchedules(copy.id)).toEqual({ testing: { scheduledStart: at("2031-09-01T03:30:00Z"), scheduledEnd: at("2031-09-05T12:30:00Z"), actualStart: null, actualEnd: null } });
  });
});
