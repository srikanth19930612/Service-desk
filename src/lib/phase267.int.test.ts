// Phase 267: a change's planned downtimes on the change calendar, on real changes: its own downtimes and
// the downtime window from its form, in the period (one spanning its start too, not one ending exactly at
// it); not a trashed change's, nor downtimes kept on CIs alone; only changes the person may see; the site
// filter by the change's site and the services filter by the downtime's services or the change's.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeDowntimesInPeriod } from "@/lib/changes/calendar-downtimes";
import { changeWhereFor } from "@/lib/changes/scope";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";

const MARK = "@p267.int.test";
const P = "INTP267 ";
const ist = (s: string) => new Date(`${s}:00+05:30`);
// July 2031 in Kolkata, far from other test data.
const FROM = ist("2031-07-01T00:00");
const TO = ist("2031-08-01T00:00");
const ids = { admin: "", outsider: "", site1: "", site2: "" };
const changes = { a: 0, c: 0 };
const g = (scope: "ALL" | "OWN"): Grant => ({ module: "changes", action: "view", scope });
const viewer = (id: string, scope: "ALL" | "OWN") => ({ id, siteId: null, siteIds: [], groupIds: [], grants: [g(scope)] });

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const cids = (await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  await db.ciDowntime.deleteMany({ where: { description: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: cids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: cids } } });
  await db.change.deleteMany({ where: { id: { in: cids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.user.create({ data: { email: `admin${MARK}`, name: "P267 Admin", userType: "TECHNICIAN" } });
  ids.admin = admin.id;
  ids.outsider = (await db.user.create({ data: { email: `outsider${MARK}`, name: "P267 Outsider", userType: "TECHNICIAN" } })).id;
  ids.site1 = (await db.site.create({ data: { name: `${P}Pune` } })).id;
  ids.site2 = (await db.site.create({ data: { name: `${P}Delhi` } })).id;
  const actor = { id: admin.id, name: admin.name, type: "user" as const };
  const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const make = async (title: string, data: { siteId: string; servicesAffected?: string; isDeleted?: boolean; downtimeStart?: Date; downtimeEnd?: Date }) => {
    const { change } = await createChange({ title: `${P}${title}`, workflowId, ownerId: admin.id }, actor, { canChooseWorkflow: true });
    await db.change.update({ where: { id: change.id }, data });
    return change;
  };
  const a = await make("Mail cut-over", { siteId: ids.site1, servicesAffected: "Email", downtimeStart: ist("2031-07-15T09:00"), downtimeEnd: ist("2031-07-15T11:00") });
  const c = await make("Payroll patch", { siteId: ids.site2 });
  const trashed = await make("Trashed", { siteId: ids.site1, isDeleted: true });
  changes.a = a.number;
  changes.c = c.number;
  const downtime = (description: string, start: string, end: string, extra: { changeId?: string; servicesAffected?: string } = {}) =>
    db.ciDowntime.create({ data: { description: `${P}${description}`, scheduledStart: ist(start), scheduledEnd: ist(end), ...extra } });
  await downtime("inside", "2031-07-10T10:00", "2031-07-10T12:00", { changeId: a.id });
  await downtime("spans start", "2031-06-30T20:00", "2031-07-01T08:00", { changeId: a.id });
  await downtime("ends at start", "2031-06-30T22:00", "2031-07-01T00:00", { changeId: a.id });
  await downtime("after", "2031-08-05T10:00", "2031-08-05T12:00", { changeId: a.id });
  await downtime("payroll", "2031-07-20T10:00", "2031-07-20T12:00", { changeId: c.id, servicesAffected: "Payroll" });
  await downtime("trashed", "2031-07-12T10:00", "2031-07-12T12:00", { changeId: trashed.id });
  await downtime("ci only", "2031-07-12T10:00", "2031-07-12T12:00");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const listed = async (userId: string, scope: "ALL" | "OWN", filters: { siteId?: string; service?: string } = {}) =>
  (await changeDowntimesInPeriod(changeWhereFor(viewer(userId, scope), "view")!, FROM, TO, filters))
    .filter((d) => d.changeTitle.startsWith(P))
    .map((d) => (d.form ? `form ${d.changeTitle.slice(P.length)}` : d.description.slice(P.length)));

describe("planned downtimes on the change calendar", () => {
  it("list the changes' own downtimes and form windows in the period, in time order", async () => {
    expect(await listed(ids.admin, "ALL")).toEqual(["spans start", "inside", "form Mail cut-over", "payroll"]);
  });

  it("carry what the card shows", async () => {
    const [d] = (await changeDowntimesInPeriod(changeWhereFor(viewer(ids.admin, "ALL"), "view")!, FROM, TO, { service: "payroll" })).filter((x) => x.changeTitle.startsWith(P));
    expect(d).toMatchObject({ changeNumber: changes.c, changeTitle: `${P}Payroll patch`, services: "Payroll", form: false, start: ist("2031-07-20T10:00"), end: ist("2031-07-20T12:00") });
  });

  it("filter by the change's site, and by the downtime's services or the change's", async () => {
    expect(await listed(ids.admin, "ALL", { siteId: ids.site1 })).toEqual(["spans start", "inside", "form Mail cut-over"]);
    expect(await listed(ids.admin, "ALL", { service: "payroll" })).toEqual(["payroll"]);
    expect(await listed(ids.admin, "ALL", { service: "EMAIL" })).toEqual(["spans start", "inside", "form Mail cut-over"]);
  });

  it("show only the changes the person may see", async () => {
    expect(await listed(ids.outsider, "OWN")).toEqual([]);
    expect(await listed(ids.admin, "OWN")).toEqual(["spans start", "inside", "form Mail cut-over", "payroll"]);
  });
});
