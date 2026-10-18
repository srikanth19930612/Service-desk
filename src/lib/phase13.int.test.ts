import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { createFolder, deleteFolder, moveReport } from "@/lib/reports/folders";
import { createRequest } from "@/lib/requests/service";
import { teamAvailability, weekStart } from "@/lib/scheduler";
import { timesheet } from "@/lib/timesheets";

const MARK = "@p13.int.test";
let aliceId: string;
let bobId: string;
let requesterId: string;

const viewer = (id: string, scope: "ALL" | "OWN", extra: CurrentUser["grants"] = []): CurrentUser => ({
  id,
  email: `x${MARK}`,
  name: "x",
  userType: "TECHNICIAN",
  siteId: null,
  groupIds: [],
  siteIds: [],
  grants: [{ module: "requests", action: "view", scope }, ...extra],
});

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.report.deleteMany({ where: { ownerId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  aliceId = (await db.user.create({ data: { email: `alice${MARK}`, name: "P13 Alice", userType: "TECHNICIAN" } })).id;
  bobId = (await db.user.create({ data: { email: `bob${MARK}`, name: "P13 Bob", userType: "TECHNICIAN" } })).id;
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P13 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("scheduler", () => {
  it("snaps weeks to Monday and hides leave reasons and records outside the viewer's scope", async () => {
    expect(weekStart("2026-10-22", "Asia/Kolkata").toISODate()).toBe("2026-10-19");
    expect(weekStart("not a date", "UTC").weekday).toBe(1);

    const start = weekStart("2026-11-02", "UTC");
    await db.technicianUnavailability.create({ data: { userId: bobId, startsAt: new Date("2026-11-03T00:00:00Z"), endsAt: new Date("2026-11-04T12:00:00Z"), reason: "Dentist" } });
    const actor = { id: aliceId, name: "P13 Alice", type: "user" as const };
    const r = await createRequest({ kind: "INCIDENT", subject: "P13 due Wednesday", requesterId, technicianId: bobId }, actor, { source: "console" });
    await db.request.update({ where: { id: r.id }, data: { resolutionDueAt: new Date("2026-11-04T10:00:00Z") } });

    const all = await teamAvailability(viewer(aliceId, "ALL"), start);
    const bob = all.rows.find((x) => x.id === bobId)!;
    expect(bob.days.map((d) => Boolean(d.leave))).toEqual([false, true, true, false, false, false, false]);
    expect(bob.days[1].leave?.reason).toBeNull(); // Alice may not see Bob's reason
    expect(bob.days[2].due).toBe(1);

    const asBob = await teamAvailability(viewer(bobId, "OWN"), start);
    expect(asBob.rows.find((x) => x.id === bobId)!.days[1].leave?.reason).toBe("Dentist");
    // A technician with "own" access who has nothing to do with the request does not count it.
    const stranger = await db.user.create({ data: { email: `stranger${MARK}`, name: "P13 Stranger", userType: "TECHNICIAN" } });
    const asStranger = await teamAvailability(viewer(stranger.id, "OWN"), start);
    expect(asStranger.rows.find((x) => x.id === bobId)!.days[2].due).toBe(0);

    const asAdmin = await teamAvailability(viewer(aliceId, "ALL", [{ module: "admin.automation", action: "manage", scope: "ALL" }]), start);
    expect(asAdmin.rows.find((x) => x.id === bobId)!.days[1].leave?.reason).toBe("Dentist");
  });
});

describe("timesheets", () => {
  it("bucket by local day across a clock change and hide records the viewer cannot open", async () => {
    const actor = { id: aliceId, name: "P13 Alice", type: "user" as const };
    const r = await createRequest({ kind: "INCIDENT", subject: "P13 timesheet work", requesterId, technicianId: aliceId }, actor, { source: "console" });
    // Europe/London leaves summer time on Sunday 25 October 2026.
    const start = weekStart("2026-10-21", "Europe/London");
    expect(start.toISODate()).toBe("2026-10-19");
    await db.worklog.createMany({
      data: [
        { requestId: r.id, technicianId: aliceId, startedAt: new Date("2026-10-18T23:30:00Z"), endedAt: new Date("2026-10-19T00:00:00Z"), minutes: 30 }, // Mon 00:30 BST
        { requestId: r.id, technicianId: aliceId, startedAt: new Date("2026-10-25T23:30:00Z"), endedAt: new Date("2026-10-26T00:00:00Z"), minutes: 45 }, // Sun 23:30 GMT
        { requestId: r.id, technicianId: aliceId, startedAt: new Date("2026-10-26T00:30:00Z"), endedAt: new Date("2026-10-26T01:00:00Z"), minutes: 20 }, // next Monday
        { requestId: r.id, technicianId: aliceId, startedAt: new Date("2026-10-21T09:00:00Z"), endedAt: null, minutes: 0 }, // running timer
      ],
    });
    const own = await timesheet(viewer(aliceId, "OWN"), aliceId, start);
    expect(own.rows).toHaveLength(1);
    expect(own.rows[0].minutes).toEqual([30, 0, 0, 0, 0, 0, 45]);
    expect(own.total).toBe(75);

    await expect(timesheet(viewer(bobId, "ALL"), aliceId, start)).rejects.toThrow(/own timesheet/);
    // A reports manager sees the hours, but not the titles of records they cannot open.
    const manager = viewer(bobId, "OWN", [{ module: "reports", action: "view", scope: "ALL" }]);
    const theirs = await timesheet(manager, aliceId, start);
    expect(theirs.rows).toHaveLength(0);
    expect(theirs.hidden).toEqual([30, 0, 0, 0, 0, 0, 45]);
    expect(theirs.total).toBe(75);
  });
});

describe("report folders", () => {
  it("only file the owner's reports in the owner's folders", async () => {
    const config = { dataset: "requests", groupBy: "priority" };
    const mine = await db.report.create({ data: { name: "P13 mine", config, ownerId: aliceId } });
    const theirs = await db.report.create({ data: { name: "P13 theirs", config, ownerId: bobId, isShared: true } });
    const f = await createFolder(aliceId, "Weekly");
    const other = await createFolder(bobId, "Bob's");
    await expect(createFolder(aliceId, " Weekly ")).rejects.toThrow(/already have/);

    await moveReport(aliceId, mine.id, f.id);
    expect((await db.report.findUniqueOrThrow({ where: { id: mine.id } })).folderId).toBe(f.id);
    await expect(moveReport(aliceId, theirs.id, f.id)).rejects.toThrow(/owner/);
    await expect(moveReport(aliceId, mine.id, other.id)).rejects.toThrow(/not yours/);
    await expect(deleteFolder(aliceId, other.id)).rejects.toThrow(/not yours/);

    await deleteFolder(aliceId, f.id);
    expect((await db.report.findUniqueOrThrow({ where: { id: mine.id } })).folderId).toBeNull();
  });
});
