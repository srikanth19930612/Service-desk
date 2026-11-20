// Phase 234: the request list's search row for the Phase 229 columns, on real requests: names of the
// records a request points to, its template's service category, who last updated it (a person, the
// last one) and the maintenance schedule that raised it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { createRequest } from "@/lib/requests/service";
import { columnSearchIds } from "@/lib/requests/sort-ids";

const MARK = "@p234.int.test";
const P = "INTP234 ";
const ids: Record<string, string> = {};
let techId = "";
const names: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.maintenanceRun.deleteMany({ where: { recordId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.maintenanceSchedule.deleteMany({ where: { name: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

/** This test's requests a search row (cs_ parameters) shows, by key. */
async function found(sp: Record<string, string>) {
  const ctx = await loadUserContext(techId);
  const p = parseListParams({ view: "all", ...sp });
  const where = buildListWhere(ctx!, p, new Date(), { searchIds: await columnSearchIds(p.cs) });
  const rows = await db.request.findMany({ where: { AND: [where!, { subject: { startsWith: P } }] }, select: { subject: true } });
  return rows.map((r) => r.subject.slice(P.length)).sort();
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const mk = (n: string, name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") =>
    db.user.create({ data: { email: `${n}${MARK}`, name, userType, ...(userType === "TECHNICIAN" ? { roles: { create: { roleId: admin.id } } } : {}) } });
  const [t, ann, zed, ed, requester] = await Promise.all([mk("tech", "P234 Tech"), mk("ann", "Annabel P234"), mk("zed", "Zed P234"), mk("ed", "Edmund P234", "REQUESTER"), mk("req", "P234 Requester", "REQUESTER")]);
  techId = t.id;
  const actor = { id: t.id, name: t.name, type: "user" as const };
  for (const key of ["north", "south"]) ids[key] = (await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, requesterId: requester.id }, actor)).id;
  const [department, level, template] = await Promise.all([
    db.department.findFirstOrThrow({ select: { id: true, name: true } }),
    db.level.findFirstOrThrow({ select: { id: true, name: true } }),
    db.requestTemplate.findFirstOrThrow({ where: { serviceCategoryId: { not: null } }, select: { id: true, serviceCategory: { select: { name: true } } } }),
  ]);
  names.department = department.name;
  names.level = level.name;
  names.service = template.serviceCategory!.name;
  await db.request.update({ where: { id: ids.north }, data: { departmentId: department.id, levelId: level.id, templateId: template.id, editorId: ed.id } });
  // History: Ann updated both; Zed later updated "south", so Ann is last only on "north".
  const later = (m: number) => new Date(Date.now() + m * 60_000);
  await db.auditLog.createMany({
    data: [
      { actorId: ann.id, action: "request.updated", entityType: "Request", entityId: ids.north, createdAt: later(1) },
      { actorId: ann.id, action: "request.updated", entityType: "Request", entityId: ids.south, createdAt: later(1) },
      { actorId: zed.id, action: "request.updated", entityType: "Request", entityId: ids.south, createdAt: later(2) },
    ],
  });
  const schedule = await db.maintenanceSchedule.create({ data: { number: 9_934_001, name: `${P}Nightly backup`, subject: "Nightly backup", requesterId: requester.id, startsAt: new Date() } });
  await db.maintenanceRun.create({ data: { scheduleId: schedule.id, ok: true, recordType: "REQUEST", recordId: ids.south } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request list's search row for the newer columns", () => {
  it("matches the names of the records a request points to", async () => {
    expect(await found({ cs_department: names.department.slice(0, 4).toUpperCase() })).toEqual(["north"]);
    expect(await found({ cs_level: names.level.toLowerCase() })).toEqual(["north"]);
    expect(await found({ cs_editor: "edmund" })).toEqual(["north"]);
    expect(await found({ cs_serviceCategory: names.service })).toEqual(["north"]);
    expect(await found({ cs_editor: "nobody at all" })).toEqual([]);
  });

  it("matches who last updated a request, a person, the last one", async () => {
    expect(await found({ cs_lastUpdatedBy: "annabel" })).toEqual(["north"]);
    expect(await found({ cs_lastUpdatedBy: "zed p234" })).toEqual(["south"]);
    expect(await found({ cs_lastUpdatedBy: "p234" })).toEqual(["north", "south"]);
  });

  it("matches the maintenance schedule that raised a request, with other boxes too", async () => {
    expect(await found({ cs_maintenance: "nightly" })).toEqual(["south"]);
    expect(await found({ cs_maintenance: "nightly", cs_lastUpdatedBy: "annabel" })).toEqual([]);
    expect(await found({ cs_maintenance: "no such schedule" })).toEqual([]);
  });
});
