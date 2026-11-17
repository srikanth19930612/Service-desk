// Phase 212: custom view conditions on real changes and releases: a change stage's own dates
// (a change without the stage's row has no date), Next review on, and a release's Last updated time.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { createChange, type ChangeActor } from "@/lib/changes/service";
import { CHANGE_CRITERIA, RELEASE_CRITERIA } from "@/lib/custom-view-catalogues";
import { db } from "@/lib/db";
import type { Condition } from "@/lib/record-criteria";
import { criteriaWhere } from "@/lib/record-criteria-where";
import { createRelease } from "@/lib/releases/service";

const MARK = "@p212.int.test";
const P = "INTP212 ";
const clock = { now: new Date("2031-03-10T06:00:00Z"), zone: "UTC", firstWeekday: 1 };
let actor: ChangeActor;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const all = [...changes, ...releases].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: all } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: all } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const one = (field: string, operator: Condition["operator"], value?: Condition["value"]) => ({ match: "all" as const, conditions: [{ field, operator, value }] });
const changesWhere = async (field: string, operator: Condition["operator"], value?: Condition["value"]) =>
  (
    await db.change.findMany({
      where: { AND: [{ title: { startsWith: P } }, criteriaWhere(one(field, operator, value), CHANGE_CRITERIA, clock) as Prisma.ChangeWhereInput] },
      orderBy: { title: "asc" },
      select: { title: true },
    })
  ).map((c) => c.title.slice(P.length));

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P212 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  for (const key of ["early", "late", "none", "blank"]) ids[key] = (await createChange({ title: `${P}${key}`, workflowId: standard }, actor, { canChooseWorkflow: true })).change.id;
  await db.changeStageSchedule.createMany({
    data: [
      { changeId: ids.early, stage: "uat", scheduledStart: new Date("2031-03-03T09:00:00Z"), actualEnd: new Date("2031-03-05T09:00:00Z") },
      { changeId: ids.late, stage: "uat", scheduledStart: new Date("2031-03-20T09:00:00Z") },
      // "late" has a Release row, with no UAT date in it.
      { changeId: ids.late, stage: "release", actualStart: new Date("2031-03-21T09:00:00Z") },
      // "blank" has a UAT row holding no scheduled start.
      { changeId: ids.blank, stage: "uat", actualStart: new Date("2031-03-01T09:00:00Z") },
    ],
  });
  await db.change.update({ where: { id: ids.early }, data: { nextReviewAt: new Date("2031-03-12T00:00:00Z") } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a change stage's dates in a custom view", () => {
  it("find the changes whose stage row holds the date", async () => {
    expect(await changesWhere("uatScheduledStart", "lt", "2031-03-10")).toEqual(["early"]);
    expect(await changesWhere("uatScheduledStart", "between", ["2031-03-01", "2031-03-31"])).toEqual(["early", "late"]);
    expect(await changesWhere("uatActualEnd", "is", "2031-03-05")).toEqual(["early"]);
    expect(await changesWhere("releaseActualStart", "isNotEmpty")).toEqual(["late"]);
  });

  it("count a change without the row, or with the date empty, as having none", async () => {
    expect(await changesWhere("uatScheduledStart", "isEmpty")).toEqual(["blank", "none"]);
    expect(await changesWhere("uatScheduledStart", "isNot", "2031-03-03")).toEqual(["blank", "late", "none"]);
    expect(await changesWhere("uatScheduledStart", "notBetween", ["2031-03-15", "2031-03-31"])).toEqual(["blank", "early", "none"]);
  });

  it("find Next review on, this week or not set", async () => {
    expect(await changesWhere("nextReviewAt", "is", "this_week")).toEqual(["early"]);
    expect(await changesWhere("nextReviewAt", "isEmpty")).toEqual(["blank", "late", "none"]);
  });
});

describe("a release's Last updated time and Next review on in a custom view", () => {
  it("filter releases by them", async () => {
    const a = await createRelease({ title: `${P}reviewed` }, actor);
    const b = await createRelease({ title: `${P}quiet` }, actor);
    await db.release.update({ where: { id: a.id }, data: { nextReviewAt: new Date("2031-03-11T00:00:00Z") } });
    const titles = async (field: string, operator: Condition["operator"], value?: Condition["value"]) =>
      (
        await db.release.findMany({
          where: { AND: [{ id: { in: [a.id, b.id] } }, criteriaWhere(one(field, operator, value), RELEASE_CRITERIA, clock) as Prisma.ReleaseWhereInput] },
          orderBy: { title: "asc" },
          select: { title: true },
        })
      ).map((r) => r.title.slice(P.length));
    expect(await titles("nextReviewAt", "is", "2031-03-11")).toEqual(["reviewed"]);
    expect(await titles("nextReviewAt", "isEmpty")).toEqual(["quiet"]);
    // Both were updated now, long before the test's clock.
    expect(await titles("updatedAt", "lt", "this_week")).toEqual(["quiet", "reviewed"]);
  });
});
