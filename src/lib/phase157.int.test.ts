// Phase 157: the reference's status dialog parts: First Call Resolution as the closing person
// ticks it, and the Status Scheduler (a status change made by the worker when due).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { moveCard } from "@/lib/activity-moves";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { updateRequest } from "@/lib/requests/service";
import { cancelStatusSchedule, runDueStatusSchedules, scheduleStatusChange } from "@/lib/requests/status-schedule";

const MARK = "@p157.int.test";
const P = "INTP157 ";
const ids: Record<string, string> = {};
const status: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.lifeCycle.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const all = (module: string, ...actions: string[]) => actions.map((action) => ({ module, action, scope: "ALL" as const }));
const user = (key: string, actions = ["view", "edit", "assign", "close"]): CurrentUser => ({
  id: ids[key],
  email: `${key}${MARK}`,
  name: `P157 ${key}`,
  userType: "TECHNICIAN",
  siteId: null,
  grants: all("requests", ...actions),
  groupIds: [],
  siteIds: [],
});

async function newRequest(subject: string, data: { templateId?: string; reopenCount?: number } = {}) {
  const last = await db.request.aggregate({ _max: { number: true } });
  return db.request.create({
    data: {
      number: (last._max.number ?? 0) + 1,
      kind: "INCIDENT",
      subject: `${P}${subject}`,
      requesterId: ids.requester,
      technicianId: ids.me,
      statusId: status.open,
      resolution: "Done.",
      templateId: data.templateId ?? null,
      reopenCount: data.reopenCount ?? 0,
    },
  });
}

const row = (id: string) => db.request.findUniqueOrThrow({ where: { id }, include: { statusSchedule: true } });
const history = async (id: string) => (await db.auditLog.findMany({ where: { entityId: id }, orderBy: { createdAt: "asc" } })).map((e) => [e.action, e.actorId]);

beforeAll(async () => {
  await cleanup();
  for (const key of ["me", "requester"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P157 ${key}`, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  for (const key of ["open", "in_progress", "on_hold", "closed"]) status[key] = (await db.status.findFirstOrThrow({ where: { systemKey: key } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const actor = () => ({ id: ids.me, name: "P157 me", type: "user" as const });

describe("First Call Resolution", () => {
  it("is what the closing person ticked, over the worked-out value either way", async () => {
    const plain = await newRequest("Plain");
    await updateRequest(plain.id, { statusId: status.closed }, actor());
    expect((await row(plain.id)).firstCallResolved).toBe(true);

    const unticked = await newRequest("Unticked");
    await updateRequest(unticked.id, { statusId: status.closed }, actor(), { firstCallResolved: false });
    expect((await row(unticked.id)).firstCallResolved).toBe(false);

    const reopened = await newRequest("Reopened before", { reopenCount: 1 });
    await updateRequest(reopened.id, { statusId: status.closed }, actor(), { firstCallResolved: true });
    expect((await row(reopened.id)).firstCallResolved).toBe(true);
  });

  it("is only taken when the change closes the request", async () => {
    const r = await newRequest("Not closing");
    await updateRequest(r.id, { statusId: status.in_progress }, actor(), { firstCallResolved: true });
    expect((await row(r.id)).firstCallResolved).toBe(false);
  });
});

describe("the Status Scheduler", () => {
  it("makes the change when due, as the person who set it, and clears it", async () => {
    const r = await newRequest("Wait for parts");
    const runAt = new Date(Date.now() + 3_600_000);
    await scheduleStatusChange(user("me"), r.id, { statusId: status.on_hold, runAt });
    expect((await row(r.id)).statusSchedule).toMatchObject({ statusId: status.on_hold, createdById: ids.me, failedAt: null });

    // Not yet due: nothing happens.
    await runDueStatusSchedules(new Date(runAt.getTime() - 60_000));
    expect((await row(r.id)).statusId).toBe(status.open);

    await runDueStatusSchedules(new Date(runAt.getTime() + 60_000));
    const after = await row(r.id);
    expect([after.statusId, after.statusSchedule]).toEqual([status.on_hold, null]);
    expect(await history(r.id)).toEqual([
      ["status.scheduled", ids.me],
      ["request.updated", ids.me],
    ]);
  });

  it("replaces an earlier schedule, and is cancelled from the request", async () => {
    const r = await newRequest("Changed mind");
    const runAt = new Date(Date.now() + 3_600_000);
    await scheduleStatusChange(user("me"), r.id, { statusId: status.on_hold, runAt });
    await scheduleStatusChange(user("me"), r.id, { statusId: status.in_progress, runAt });
    expect(await db.requestStatusSchedule.count({ where: { requestId: r.id } })).toBe(1);
    expect((await row(r.id)).statusSchedule?.statusId).toBe(status.in_progress);
    await cancelStatusSchedule(user("me"), r.id);
    expect((await row(r.id)).statusSchedule).toBeNull();
    expect((await history(r.id)).map((h) => h[0])).toEqual(["status.scheduled", "status.scheduled", "status.schedule_cancelled"]);
  });

  it("needs the close right to schedule a closing status", async () => {
    const r = await newRequest("No close right");
    await expect(scheduleStatusChange(user("me", ["view", "edit"]), r.id, { statusId: status.closed, runAt: new Date(Date.now() + 60_000) })).rejects.toThrow("You do not have permission to resolve or close requests.");
  });

  it("keeps a change the request's life cycle refuses, with why, and does not try it again", async () => {
    const cycle = await db.lifeCycle.create({ data: { name: `${P}Cycle`, transitions: { create: [{ fromStatusId: status.open, toStatusId: status.in_progress }] } } });
    const template = await db.requestTemplate.create({ data: { name: `${P}Template`, kind: "INCIDENT", lifeCycleId: cycle.id } });
    const r = await newRequest("Held to its cycle", { templateId: template.id });
    const runAt = new Date(Date.now() + 60_000);
    await scheduleStatusChange(user("me"), r.id, { statusId: status.on_hold, runAt });
    const later = new Date(runAt.getTime() + 60_000);
    expect(await runDueStatusSchedules(later)).toMatchObject({ failed: 1 });
    const after = await row(r.id);
    expect(after.statusId).toBe(status.open);
    expect(after.statusSchedule?.failedAt).toEqual(later);
    expect(after.statusSchedule?.error).toBeTruthy();
    expect((await history(r.id)).map((h) => h[0])).toContain("status.schedule_failed");
    // Failed ones wait to be cancelled or set again.
    await runDueStatusSchedules(new Date(later.getTime() + 60_000));
    expect((await history(r.id)).filter((h) => h[0] === "status.schedule_failed")).toHaveLength(1);
  });

  it("just clears a change the request already has", async () => {
    const r = await newRequest("Already there");
    const runAt = new Date(Date.now() + 60_000);
    await scheduleStatusChange(user("me"), r.id, { statusId: status.in_progress, runAt });
    await updateRequest(r.id, { statusId: status.in_progress }, actor());
    await runDueStatusSchedules(new Date(runAt.getTime() + 60_000));
    expect((await row(r.id)).statusSchedule).toBeNull();
    expect((await history(r.id)).map((h) => h[0])).toEqual(["status.scheduled", "request.updated"]);
  });

  it("is checked before the move it comes with, so a refusal leaves the request as it was", async () => {
    const r = await newRequest("Refused together");
    await expect(
      moveCard(user("me", ["view", "edit"]), { source: "request", id: r.id }, "status", "in progress", { schedule: { statusId: status.closed, runAt: new Date(Date.now() + 3_600_000) } }),
    ).rejects.toThrow("You do not have permission to resolve or close requests.");
    const after = await row(r.id);
    expect([after.statusId, after.statusSchedule]).toEqual([status.open, null]);
  });

  it("is not made by the system when the person who set it is no longer active", async () => {
    const r = await newRequest("Author left");
    const runAt = new Date(Date.now() + 60_000);
    await scheduleStatusChange(user("me"), r.id, { statusId: status.on_hold, runAt });
    await db.user.update({ where: { id: ids.me }, data: { isActive: false } });
    try {
      await runDueStatusSchedules(new Date(runAt.getTime() + 60_000));
    } finally {
      await db.user.update({ where: { id: ids.me }, data: { isActive: true } });
    }
    const after = await row(r.id);
    expect(after.statusId).toBe(status.open);
    expect(after.statusSchedule?.error).toBe("The person who set it is no longer active.");
  });

  it("is set from a card moved on the Activities board too", async () => {
    const r = await newRequest("From the board");
    const runAt = new Date(Date.now() + 3_600_000);
    const message = await moveCard(user("me"), { source: "request", id: r.id }, "status", "in progress", { schedule: { statusId: status.on_hold, runAt }, firstCallResolved: false });
    expect(message).toBe("Status updated to In Progress; a later status change is scheduled");
    expect((await row(r.id)).statusSchedule).toMatchObject({ statusId: status.on_hold });
  });
});
