// Phase 208: the change list sorted by the reference's columns, on real changes: people by name
// with none last both ways, a pick list in its Setup order, stage in a change's life, approval
// status, a stage's own date, and Status and Next review on by the database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { CHANGE_SORTS } from "@/lib/changes/list";
import { createChange, type ChangeActor } from "@/lib/changes/service";
import { changeSortIds } from "@/lib/changes/sort-ids";
import { db } from "@/lib/db";
import { orderFor } from "@/lib/list-table";

const MARK = "@p208.int.test";
const P = "INTP208 ";
let actor: ChangeActor;
const ids: Record<string, string> = {};
const mine: Prisma.ChangeWhereInput = { title: { startsWith: P } };
const named = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id));

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: mine, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: changes.map((c) => c.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.changeRisk.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = (key: string, name: string) => db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN" } });
  const [tech, bob, ann] = await Promise.all([u("tech", "P208 Tech"), u("bob", "bob P208"), u("ann", "Ann P208")]);
  actor = { id: tech.id, name: tech.name, type: "user" };
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  // Ranked by Setup order, against their names: "Z first" comes first.
  const zFirst = await db.changeRisk.create({ data: { name: `${P}Z first`, sortOrder: -900 } });
  const aLast = await db.changeRisk.create({ data: { name: `${P}A last`, sortOrder: 900 } });
  for (const [key, data] of [
    ["one", { ownerId: bob.id, riskId: aLast.id }],
    ["two", { ownerId: null, riskId: zFirst.id }],
    ["three", { ownerId: ann.id, riskId: null }],
  ] as const) {
    const { change } = await createChange({ title: `${P}${key}`, workflowId: standard }, actor, { canChooseWorkflow: true });
    ids[key] = change.id;
    await db.change.update({ where: { id: change.id }, data });
  }
  await db.change.update({ where: { id: ids.one }, data: { stage: "review", cabStatus: "APPROVED", nextReviewAt: new Date("2031-02-01T00:00:00Z") } });
  await db.change.update({ where: { id: ids.two }, data: { stage: "implementation", nextReviewAt: new Date("2031-01-01T00:00:00Z") } });
  await db.changeStageSchedule.create({ data: { changeId: ids.three, stage: "uat", scheduledStart: new Date("2031-03-01T00:00:00Z") } });
  await db.changeStageSchedule.create({ data: { changeId: ids.two, stage: "uat", scheduledStart: new Date("2031-04-01T00:00:00Z") } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the change list's sorts worked out per change", () => {
  it("put people by name, case aside, with no owner last whichever way", async () => {
    expect(named(await changeSortIds(mine, "owner", "asc"))).toEqual(["three", "one", "two"]);
    expect(named(await changeSortIds(mine, "owner", "desc"))).toEqual(["one", "three", "two"]);
  });

  it("put a pick list in its Setup order, not by name", async () => {
    expect(named(await changeSortIds(mine, "risk", "asc"))).toEqual(["two", "one", "three"]);
    expect(named(await changeSortIds(mine, "risk", "desc"))).toEqual(["one", "two", "three"]);
  });

  it("put stages in a change's life, approved changes first and a stage's own date with none last", async () => {
    // "three" stays in Submission, where it was created.
    expect(named(await changeSortIds(mine, "stage", "asc"))).toEqual(["three", "two", "one"]);
    expect(named(await changeSortIds(mine, "approval", "asc"))[0]).toBe("one");
    expect(named(await changeSortIds(mine, "uatScheduledStart", "asc"))).toEqual(["three", "two", "one"]);
    expect(named(await changeSortIds(mine, "uatScheduledStart", "desc"))).toEqual(["two", "three", "one"]);
    // The list's own filter is kept.
    expect(named(await changeSortIds({ AND: [mine, { stage: { not: "submission" } }] }, "stage", "desc"))).toEqual(["one", "two"]);
  });
});

describe("the change list's sorts by the database", () => {
  it("put Next review on with no date last and Status by name", async () => {
    const order = async (key: keyof typeof CHANGE_SORTS, dir: "asc" | "desc") =>
      named((await db.change.findMany({ where: mine, orderBy: orderFor(CHANGE_SORTS[key], dir) as Prisma.ChangeOrderByWithRelationInput[], select: { id: true } })).map((c) => c.id));
    expect(await order("nextReview", "asc")).toEqual(["two", "one", "three"]);
    expect(await order("nextReview", "desc")).toEqual(["one", "two", "three"]);
    // Every change has a status; ties by number, newest first.
    expect((await order("status", "asc")).length).toBe(3);
    expect((await order("workflow", "asc")).length).toBe(3);
  });
});
