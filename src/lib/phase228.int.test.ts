// Phase 228: the request list's sorts the reference has that Phase 213 found nothing behind, on real
// requests: Editor, Last updated by (its history), Maintenance (the schedule that raised it), Project
// ID (the linked project) and Total cost (its worklogs).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { saveProject } from "@/lib/projects/service";
import { createRequest } from "@/lib/requests/service";
import { requestSortIds } from "@/lib/requests/sort-ids";

const MARK = "@p228.int.test";
const P = "INTP228 ";
const ids: Record<string, string> = {};
const mine = { subject: { startsWith: P } };
const named = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id));

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: mine, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.maintenanceRun.deleteMany({ where: { recordId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.maintenanceSchedule.deleteMany({ where: { name: { startsWith: P } } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const mk = (n: string, name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => db.user.create({ data: { email: `${n}${MARK}`, name, userType, ...(userType === "TECHNICIAN" ? { roles: { create: { roleId: admin.id } } } : {}) } });
  const [t, ann, zed, requester] = await Promise.all([mk("tech", "P228 Tech"), mk("ann", "Ann P228"), mk("zed", "Zed P228"), mk("req", "P228 Requester", "REQUESTER")]);
  const tech = { id: t.id, name: t.name, type: "user" as const };
  for (const key of ["one", "two", "three", "four"]) {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, requesterId: requester.id }, tech);
    ids[key] = r.id;
  }
  // Editors: "two" Zed, "three" Ann; the others none.
  await db.request.update({ where: { id: ids.two }, data: { editorId: zed.id } });
  await db.request.update({ where: { id: ids.three }, data: { editorId: ann.id } });
  // History: each was created by the tech; then "one" updated by Zed, "two" by Ann and later by the
  // system (not a person), "four" by Zed and then Ann. "three" keeps its creator.
  const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
  await db.auditLog.createMany({
    data: [
      { actorId: zed.id, action: "request.updated", entityType: "Request", entityId: ids.one, createdAt: later(1) },
      { actorId: ann.id, action: "request.updated", entityType: "Request", entityId: ids.two, createdAt: later(1) },
      { actorType: "system", action: "request.sla_escalated", entityType: "Request", entityId: ids.two, createdAt: later(2) },
      { actorId: zed.id, action: "request.updated", entityType: "Request", entityId: ids.four, createdAt: later(1) },
      { actorId: ann.id, action: "request.updated", entityType: "Request", entityId: ids.four, createdAt: later(3) },
    ],
  });
  // Maintenance: "three" raised by "Weekly backup", "one" by "Monthly patching".
  const schedule = (name: string, number: number) =>
    db.maintenanceSchedule.create({ data: { number, name: `${P}${name}`, subject: name, requesterId: requester.id, startsAt: new Date() } });
  const weekly = await schedule("Weekly backup", 9_920_001);
  const monthly = await schedule("Monthly patching", 9_920_002);
  await db.maintenanceRun.createMany({
    data: [
      { scheduleId: weekly.id, ok: true, recordType: "REQUEST", recordId: ids.three },
      { scheduleId: monthly.id, ok: true, recordType: "REQUEST", recordId: ids.one },
    ],
  });
  // Projects: "four" linked to two projects (the lower number counts), "two" to the later one.
  const pa = await saveProject(null, { title: `${P}first`, ownerId: t.id }, tech);
  const pb = await saveProject(null, { title: `${P}second`, ownerId: t.id }, tech);
  await db.projectRequest.createMany({
    data: [
      { projectId: pb.id, requestId: ids.four },
      { projectId: pa.id, requestId: ids.four },
      { projectId: pb.id, requestId: ids.two },
    ],
  });
  // Worklogs: "one" 30 + 5 other charges; "three" 100; "two" none.
  await db.worklog.createMany({
    data: [
      { requestId: ids.one, technicianId: t.id, startedAt: new Date(), minutes: 30, cost: 30, otherCharges: 5 },
      { requestId: ids.three, technicianId: t.id, startedAt: new Date(), minutes: 60, cost: 60 },
      { requestId: ids.three, technicianId: t.id, startedAt: new Date(), minutes: 40, cost: 40 },
      { requestId: ids.four, technicianId: t.id, startedAt: new Date(), minutes: 0, cost: 0 },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request list's sorts looked up per request", () => {
  it("sort by the editor's name, none last either way", async () => {
    expect(named(await requestSortIds(mine, "editor", "asc"))).toEqual(["three", "two", "four", "one"]);
    expect(named(await requestSortIds(mine, "editor", "desc"))).toEqual(["two", "three", "four", "one"]);
  });

  it("sort by who last updated it, a person not the system", async () => {
    // one: Zed; two: Ann (the system's later entry is not a person); three: the tech; four: Ann.
    expect(named(await requestSortIds(mine, "lastUpdatedBy", "asc"))).toEqual(["four", "two", "three", "one"]);
  });

  it("sort by the maintenance schedule that raised it, none last", async () => {
    expect(named(await requestSortIds(mine, "maintenance", "asc"))).toEqual(["one", "three", "four", "two"]);
    expect(named(await requestSortIds(mine, "maintenance", "desc"))).toEqual(["three", "one", "four", "two"]);
  });

  it("sort by the linked project's number, the lowest when there are several", async () => {
    // four: the first project; two: the second; one and three: none.
    expect(named(await requestSortIds(mine, "project", "asc"))).toEqual(["four", "two", "three", "one"]);
    expect(named(await requestSortIds(mine, "project", "desc"))).toEqual(["two", "four", "three", "one"]);
  });

  it("sort by the total cost of its worklogs, none without worklogs", async () => {
    // four 0; one 35; three 100; two no worklogs.
    expect(named(await requestSortIds(mine, "totalCost", "asc"))).toEqual(["four", "one", "three", "two"]);
    expect(named(await requestSortIds(mine, "totalCost", "desc"))).toEqual(["three", "one", "four", "two"]);
  });
});
