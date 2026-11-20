// Phase 229: the request list's other columns, as the reference's column chooser offers them, read
// for real requests: the records a request points to, its dates and approval, the request it is
// linked to, and the values kept in other tables (history, maintenance, projects, worklogs).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { saveProject } from "@/lib/projects/service";
import { CELL_COLUMNS } from "@/lib/requests/list-cells";
import { requestListCells } from "@/lib/requests/list-cells-data";
import { formatRef } from "@/lib/requests/ref";
import { createRequest } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";

const MARK = "@p229.int.test";
const P = "INTP229 ";
const ids: Record<string, string> = {};
const names: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.maintenanceRun.deleteMany({ where: { recordId: { in: rids } } });
  await db.requestLink.deleteMany({ where: { OR: [{ fromId: { in: rids } }, { toId: { in: rids } }] } });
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
  const mk = (n: string, name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") =>
    db.user.create({ data: { email: `${n}${MARK}`, name, userType, ...(userType === "TECHNICIAN" ? { roles: { create: { roleId: admin.id } } } : {}) } });
  const [t, ann, ed, requester] = await Promise.all([mk("tech", "P229 Tech"), mk("ann", "Ann P229"), mk("ed", "Ed P229", "REQUESTER"), mk("req", "P229 Requester", "REQUESTER")]);
  const tech = { id: t.id, name: t.name, type: "user" as const };
  for (const key of ["full", "empty"]) ids[key] = (await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, requesterId: requester.id }, tech)).id;

  // The records "full" points to: the first of each in the desk's own lists.
  const [department, mode, level, impact, urgency, requestType, item, template, sla] = await Promise.all([
    db.department.findFirstOrThrow({ select: { id: true, name: true } }),
    db.mode.findFirstOrThrow({ select: { id: true, name: true } }),
    db.level.findFirstOrThrow({ select: { id: true, name: true } }),
    db.impact.findFirstOrThrow({ select: { id: true, name: true } }),
    db.urgency.findFirstOrThrow({ select: { id: true, name: true } }),
    db.requestType.findFirstOrThrow({ select: { id: true, name: true } }),
    db.item.findFirstOrThrow({ select: { id: true, name: true, subCategory: { select: { id: true, name: true, categoryId: true } } } }),
    db.requestTemplate.findFirstOrThrow({ where: { serviceCategoryId: { not: null } }, select: { id: true, name: true, serviceCategory: { select: { name: true } } } }),
    db.sla.findFirstOrThrow({ select: { id: true, name: true } }),
  ]);
  Object.assign(names, {
    department: department.name,
    mode: mode.name,
    level: level.name,
    impact: impact.name,
    urgency: urgency.name,
    requestType: requestType.name,
    item: item.name,
    subCategory: item.subCategory.name,
    template: template.name,
    serviceCategory: template.serviceCategory!.name,
    sla: sla.name,
  });
  await db.request.update({
    where: { id: ids.full },
    data: {
      createdById: t.id,
      departmentId: department.id,
      modeId: mode.id,
      levelId: level.id,
      impactId: impact.id,
      urgencyId: urgency.id,
      requestTypeId: requestType.id,
      categoryId: item.subCategory.categoryId,
      subCategoryId: item.subCategory.id,
      itemId: item.id,
      templateId: template.id,
      slaId: sla.id,
      editorId: ed.id,
      approvalStatus: "APPROVED",
      responseDueAt: new Date("2026-11-20T06:00:00Z"),
      firstRespondedAt: new Date("2026-11-18T06:00:00Z"),
      resolvedAt: new Date("2026-11-19T06:00:00Z"),
      closedAt: new Date("2026-11-19T07:00:00Z"),
    },
  });
  // "empty" is linked to "full"; "full" was last updated by Ann, raised by a schedule, linked to a
  // project and has worklogs.
  await db.requestLink.create({ data: { fromId: ids.empty, toId: ids.full } });
  await db.auditLog.create({ data: { actorId: ann.id, action: "request.updated", entityType: "Request", entityId: ids.full, createdAt: new Date(Date.now() + 60_000) } });
  const schedule = await db.maintenanceSchedule.create({ data: { number: 9_929_001, name: `${P}Weekly backup`, subject: "Weekly backup", requesterId: requester.id, startsAt: new Date() } });
  await db.maintenanceRun.create({ data: { scheduleId: schedule.id, ok: true, recordType: "REQUEST", recordId: ids.full } });
  const project = await saveProject(null, { title: `${P}Rollout`, ownerId: t.id }, tech);
  await db.projectRequest.create({ data: { projectId: project.id, requestId: ids.full } });
  names.project = String(project.number);
  await db.worklog.createMany({
    data: [
      { requestId: ids.full, technicianId: t.id, startedAt: new Date(), minutes: 60, cost: 120, otherCharges: 30.5 },
      { requestId: ids.full, technicianId: t.id, startedAt: new Date(), minutes: 30, cost: 60 },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request list's other columns on real requests", () => {
  it("read nothing when none of them is shown", async () => {
    expect((await requestListCells([ids.full], ["requester", "status", "cf.tier"])).size).toBe(0);
    expect((await requestListCells([], [...CELL_COLUMNS])).size).toBe(0);
  });

  it("show the records the request points to, its dates and its approval", async () => {
    const cells = (await requestListCells([ids.full, ids.empty], [...CELL_COLUMNS])).get(ids.full)!;
    for (const k of ["department", "mode", "level", "impact", "urgency", "requestType", "item", "subCategory", "template", "serviceCategory", "sla"]) expect(cells[k as "mode"]).toBe(names[k].trim());
    expect(cells.createdBy).toBe("P229 Tech");
    expect(cells.editor).toBe("Ed P229");
    expect(cells.approvalStatus).toBe("Approved");
    for (const k of ["responseDue", "responded", "resolved", "completed"] as const) expect(cells[k]).toMatch(/Nov 2026/);
    expect(cells.linkedTo).toBeNull();
  });

  it("show the values kept in other tables", async () => {
    const operations = await getSetting("operations");
    const cells = (await requestListCells([ids.full], ["lastUpdatedBy", "maintenance", "project", "totalCost"])).get(ids.full)!;
    expect(cells).toEqual({
      lastUpdatedBy: "Ann P229",
      maintenance: `${P}Weekly backup`,
      project: `${operations.projectPrefix}${names.project}`,
      totalCost: formatMoney(210.5, operations.currency),
    });
  });

  it("show none for a request without them, and the request it is linked to", async () => {
    const settings = await getSetting("requests");
    const full = await db.request.findUniqueOrThrow({ where: { id: ids.full }, select: { number: true, kind: true } });
    const cells = (await requestListCells([ids.empty], [...CELL_COLUMNS])).get(ids.empty)!;
    expect(cells.linkedTo).toBe(formatRef(full, settings));
    // A new request's own defaults (its SLA, template, who made it) are left aside.
    for (const k of ["responded", "resolved", "completed", "subCategory", "item", "editor", "approvalStatus", "maintenance", "project", "totalCost"] as const) expect([k, cells[k]]).toEqual([k, null]);
  });
});
