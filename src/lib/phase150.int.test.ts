// Phase 150: a project's resource timeline counts each member's open tasks against the working
// time of the project site's own calendar, and shows only the tasks the viewer may see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { hoursOf } from "@/lib/projects/resource-plan";
import { resourcePlan } from "@/lib/projects/resource-plan-data";
import { saveProject, saveTask, setMember } from "@/lib/projects/service";

const MARK = "@p150.int.test";
const P = "INTP150 ";
const zone = "Asia/Kolkata";
const ids: Record<string, string> = {};
const actor = (key: string) => ({ id: ids[key], name: `P150 ${key}`, type: "user" as const });
const grants: Grant[] = [
  { module: "projects", action: "view", scope: "OWN" },
  { module: "projects", action: "edit", scope: "OWN" },
];
const as = (key: string) => ({ id: ids[key], name: `P150 ${key}`, grants, groupIds: [], siteIds: [] });
const at = (s: string) => new Date(`${s}:00+05:30`);
// The reference's demo week: Tuesday 3 November 2026, weeks starting on Sunday.
const ctx = { zone, first: 7, now: at("2026-11-03T08:00") };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: projects.map((p) => p.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.operationalHours.deleteMany({ where: { name: { startsWith: P } } });
  await db.holidayGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

let projectId = "";
let holidayGroupId = "";

beforeAll(async () => {
  await cleanup();
  for (const key of ["lead", "member", "doer", "other"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P150 ${key}`, userType: "TECHNICIAN" } })).id;
  // The site's own hours (Monday to Friday, 09:00 to 18:00) and holidays, not the desk's defaults.
  const hours = await db.operationalHours.create({
    data: { name: `${P}Hours`, days: { create: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: weekday >= 1 && weekday <= 5, startMinute: 540, endMinute: 1080 })) } },
  });
  holidayGroupId = (await db.holidayGroup.create({ data: { name: `${P}Holidays` } })).id;
  const site = await db.site.create({ data: { name: `${P}Site`, timeZone: zone, operationalHoursId: hours.id, holidayGroupId } });
  const p = await saveProject(null, { title: `${P}SD-WAN`, siteId: site.id }, actor("lead"));
  projectId = p.id;
  await setMember(p.id, ids.member, "prole_member", actor("lead"));
  const ops = { view: true, add: false, edit: true, delete: false, full: false };
  const doer = await db.projectRole.create({ data: { name: `${P}Doer`, sortOrder: 99, visibility: "TASKS", permissions: { projects: ops, milestones: ops, tasks: ops } } });
  await setMember(p.id, ids.doer, doer.id, actor("lead"));
  const task = async (title: string, owner: string | null, start: string | null, end: string | null, percent = 0) => {
    const t = await saveTask(p.id, null, { title, ownerId: owner ? ids[owner] : null, percent }, actor("lead"));
    await db.projectTask.update({ where: { id: t.id }, data: { startDate: start ? at(start) : null, dueDate: end ? at(end) : null } });
  };
  await task("Datacenter core routers", "lead", "2026-11-03T11:20", "2026-11-05T11:20");
  await task("Remove the old controller", "member", "2026-11-03T09:00", "2026-11-06T18:00", 100);
  await task("Legacy DC migration", null, "2026-11-01T11:20", "2026-11-03T11:20");
  await task("Doer's own", "doer", "2026-11-04T09:00", "2026-11-04T13:00");
  await task("Site survey", "lead", null, null);
  // Someone who left the project still owns a task.
  await task("Old hand's task", "other", "2026-11-09T09:00", "2026-11-09T18:00");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the resource timeline", () => {
  it("counts each member's open tasks against the site's working time", async () => {
    const plan = (await resourcePlan(as("lead"), projectId, { zoom: "days", on: "2026-11-03", unassigned: true }, ctx))!;
    expect(plan.win.title).toBe("3 Nov 2026 – 9 Nov 2026");
    const row = (label: string) => plan.rows.find((r) => r.label === label)!;
    expect(plan.rows.map((r) => r.label)).toEqual(["Unassigned", "P150 lead", "P150 member", "P150 doer", "P150 other (not a member)"]);
    // 18 h of 45 h, with 2h 20m, 6h 40m and two whole days free.
    expect([hoursOf(row("P150 lead").load), hoursOf(row("P150 lead").capacity!)]).toEqual([18, 45]);
    expect(row("P150 lead").flags.map((f) => f.free)).toEqual([140, 400, 540, 540]);
    expect(row("P150 lead").unscheduled.map((t) => t.title)).toEqual(["Site survey"]);
    // A completed task takes no time; the unassigned row has no capacity.
    expect(row("P150 member").load).toBe(0);
    expect([row("Unassigned").count, row("Unassigned").load, row("Unassigned").capacity]).toEqual([1, 140, null]);
    expect(row("P150 other (not a member)").load).toBe(540);
  });

  it("leaves the site's holidays out of the working time", async () => {
    await db.holiday.create({ data: { holidayGroupId, name: `${P}Founders' day`, date: new Date("2026-11-06T00:00:00Z") } });
    const plan = (await resourcePlan(as("lead"), projectId, { zoom: "days", on: "2026-11-03" }, ctx))!;
    expect(plan.win.cells.map((c) => c.kind)).toEqual(["working", "working", "working", "holiday", "weekend", "weekend", "working"]);
    expect(hoursOf(plan.rows.find((r) => r.label === "P150 lead")!.capacity!)).toBe(36);
    await db.holiday.deleteMany({ where: { holidayGroupId } });
  });

  it("shows the members asked for, and only the tasks the viewer sees", async () => {
    const some = (await resourcePlan(as("lead"), projectId, { zoom: "weeks", on: "2026-11-03", members: [ids.member, ids.other, ids.doer] }, ctx))!;
    expect([some.win.title, some.rows.map((r) => r.label)]).toEqual(["1 Nov 2026 – 28 Nov 2026", ["P150 member", "P150 doer"]]);
    // A role that sees only its own tasks: the others' work is not counted.
    const doer = (await resourcePlan(as("doer"), projectId, { zoom: "days", on: "2026-11-03", unassigned: true }, ctx))!;
    const loads = Object.fromEntries(doer.rows.map((r) => [r.label, r.load]));
    expect(loads).toEqual({ Unassigned: 0, "P150 lead": 0, "P150 member": 0, "P150 doer": 240 });
    expect(await resourcePlan(as("other"), projectId, {}, ctx)).toBeNull();
  });
});
