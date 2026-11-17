// Phase 230: the reference's worklog timer on real requests: starting it with comments (once at a
// time), stopping it without logging, logging time from it (the timer's entry becomes the log), and
// the request list's Tasks and Worklog timer columns.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { requestListActivity } from "@/lib/requests/list-cells-data";
import { createRequest } from "@/lib/requests/service";
import { addWorklog, discardTimer, startTimer, timerMinutesNow, toggleTimer } from "@/lib/requests/service-extras";

const MARK = "@p230.int.test";
const P = "INTP230 ";
const ids: Record<string, string> = {};
const people: Record<string, { id: string; name: string; type: "user" }> = {};
const running = (requestId: string, technicianId: string) => db.worklog.findMany({ where: { requestId, technicianId, endedAt: null } });
const history = (requestId: string, action: string) => db.auditLog.count({ where: { entityType: "Request", entityId: requestId, action } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const mk = (n: string, name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") =>
    db.user.create({ data: { email: `${n}${MARK}`, name, userType, ...(userType === "TECHNICIAN" ? { roles: { create: { roleId: admin.id } } } : {}) } });
  const [t, ann, zed, requester] = await Promise.all([mk("tech", "P230 Tech"), mk("ann", "Ann P230"), mk("zed", "Zed P230"), mk("req", "P230 Requester", "REQUESTER")]);
  for (const u of [t, ann, zed]) people[u.email.split("@")[0]] = { id: u.id, name: u.name, type: "user" };
  for (const key of ["timer", "log", "list", "quiet", "race"]) ids[key] = (await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, requesterId: requester.id }, people.tech)).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the worklog timer on a request", () => {
  it("starts once with its comments, however often it is asked at once", async () => {
    const tries = await Promise.allSettled([startTimer(ids.timer, people.tech, "  Checking the switch  "), startTimer(ids.timer, people.tech, "again")]);
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
    const rejected = tries.find((t) => t.status === "rejected") as PromiseRejectedResult;
    expect(String(rejected.reason?.message)).toBe("Your timer is already running.");
    const [timer] = await running(ids.timer, people.tech.id);
    expect(timer.description).toMatch(/^(Checking the switch|again)$/);
    expect(await history(ids.timer, "worklog.timer_started")).toBe(1);
    expect(await timerMinutesNow(ids.timer, timer.startedAt)).toBeGreaterThanOrEqual(1);
  });

  it("makes one entry when the Worklogs tab's start races Start my timer", async () => {
    // Either order: one start wins; the other is refused, or (the tab's toggle second) stops it.
    for (let i = 0; i < 3; i++) {
      await db.worklog.deleteMany({ where: { requestId: ids.race } });
      await Promise.allSettled([toggleTimer(ids.race, people.zed), startTimer(ids.race, people.zed)]);
      expect(await db.worklog.count({ where: { requestId: ids.race, technicianId: people.zed.id } })).toBe(1);
    }
  });

  it("stops without logging the time, and says so when none runs", async () => {
    await discardTimer(ids.timer, people.tech);
    expect(await db.worklog.count({ where: { requestId: ids.timer } })).toBe(0);
    expect(await history(ids.timer, "worklog.timer_discarded")).toBe(1);
    await expect(discardTimer(ids.timer, people.tech)).rejects.toThrow("Your timer is not running.");
  });

  it("logs its time as the timer's own entry, which stops it", async () => {
    const timer = await startTimer(ids.log, people.tech, "Replaced the cable");
    // Another technician's timer and a task's time leave it running.
    await startTimer(ids.log, people.ann);
    const task = await db.requestTask.create({ data: { requestId: ids.log, title: `${P}cable` } });
    await addWorklog(ids.log, { minutes: 5 }, people.tech, { requestTaskId: task.id, useTimer: true });
    expect(await running(ids.log, people.tech.id)).toHaveLength(1);

    const log = await addWorklog(ids.log, { minutes: 42, description: "Replaced the cable", otherCharges: 10 }, people.tech, { useTimer: true });
    expect(log.id).toBe(timer.id);
    expect(log.startedAt).toEqual(timer.startedAt);
    expect(log.endedAt).not.toBeNull();
    expect(log.minutes).toBe(42);
    expect(Number(log.otherCharges)).toBe(10);
    expect(await running(ids.log, people.tech.id)).toHaveLength(0);
    expect(await running(ids.log, people.ann.id)).toHaveLength(1);
    expect(await history(ids.log, "worklog.timer_stopped")).toBe(1);
    // Without a timer running, logging time adds an entry as before.
    const plain = await addWorklog(ids.log, { minutes: 15 }, people.tech, { useTimer: true });
    expect(plain.id).not.toBe(timer.id);
    expect(await db.worklog.count({ where: { requestId: ids.log, technicianId: people.tech.id } })).toBe(3);
  });
});

describe("the request list's Tasks and Worklog timer columns", () => {
  beforeAll(async () => {
    await db.requestTask.createMany({
      data: [
        { requestId: ids.list, title: `${P}one`, status: "COMPLETED" },
        { requestId: ids.list, title: `${P}two`, status: "OPEN", percentComplete: 100 },
        { requestId: ids.list, title: `${P}three`, status: "CANCELED" },
      ],
    });
    await startTimer(ids.list, people.ann);
    await startTimer(ids.list, people.zed);
  });

  it("read nothing when neither is shown", async () => {
    expect((await requestListActivity([ids.list], ["requester", "totalCost"], people.tech.id)).size).toBe(0);
  });

  it("show the tasks completed of all, a task at 100% still open not done", async () => {
    const out = await requestListActivity([ids.list, ids.quiet], ["tasks"], people.tech.id);
    expect(out.get(ids.list)).toEqual({ progress: { done: 1, total: 3, percent: 33 } });
    expect(out.get(ids.quiet)).toEqual({ progress: null });
  });

  it("show who is working on it, worded for the person looking", async () => {
    const asTech = await requestListActivity([ids.list, ids.quiet], ["worklogTimer"], people.tech.id);
    expect(asTech.get(ids.list)).toEqual({ working: { count: 2, text: "2 technicians are working on this request" } });
    expect(asTech.get(ids.quiet)).toEqual({ working: null });
    const asAnn = await requestListActivity([ids.list], ["worklogTimer", "tasks"], people.ann.id);
    expect(asAnn.get(ids.list)?.working).toEqual({ count: 2, text: "I and one other technician are working on this request" });
  });
});
