// Phase 79: the technician availability chart (a month per technician and day: leave or
// other unavailability, holidays and weekends of their site, requests due, online state),
// the request list's due-day filter behind "View details", and the leave form defaults.
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { leaveDayDefaults } from "@/lib/leave";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { createRequest } from "@/lib/requests/service";
import { monthStart, teamAvailability } from "@/lib/scheduler";
import { appTimeZone } from "@/lib/time";

const MARK = "@p79.int.test";
const NAME = "P79 ";
let siteTech = "";
let plainTech = "";
let requesterId = "";
let siteId = "";

const viewer = (id: string, extra: CurrentUser["grants"] = []): CurrentUser => ({
  id,
  email: `x${MARK}`,
  name: "x",
  userType: "TECHNICIAN",
  siteId: null,
  groupIds: [],
  siteIds: [],
  grants: [{ module: "requests", action: "view", scope: "ALL" }, ...extra],
});

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.holidayGroup.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.operationalHours.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.unavailabilityType.deleteMany({ where: { name: { startsWith: NAME } } });
}

beforeAll(async () => {
  await cleanup();
  // A site that works Saturday to Thursday (Friday off) and keeps 10 November every year.
  const hours = await db.operationalHours.create({
    data: { name: `${NAME}Sat-Thu`, days: { create: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: weekday !== 5 })) } },
  });
  const holidays = await db.holidayGroup.create({ data: { name: `${NAME}Holidays`, holidays: { create: [{ name: "Founders day", date: new Date("2020-11-10"), recurring: true }] } } });
  siteId = (await db.site.create({ data: { name: `${NAME}Site`, operationalHoursId: hours.id, holidayGroupId: holidays.id } })).id;
  siteTech = (await db.user.create({ data: { email: `site${MARK}`, name: "P79 Site Tech", userType: "TECHNICIAN", siteId } })).id;
  plainTech = (await db.user.create({ data: { email: `plain${MARK}`, name: "P79 Plain Tech", userType: "TECHNICIAN" } })).id;
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P79 Requester" } })).id;

  const meeting = await db.unavailabilityType.create({ data: { name: `${NAME}Meeting`, isLeave: false, color: "#0ea5e9" } });
  const sick = await db.unavailabilityType.create({ data: { name: `${NAME}Sick`, isLeave: true } });
  const at = (iso: string) => new Date(iso);
  await db.technicianUnavailability.createMany({
    data: [
      // 3 Nov: a meeting only (not leave). 4 Nov: a meeting and sick leave, leave wins.
      { userId: siteTech, startsAt: at("2026-11-03T05:00:00Z"), endsAt: at("2026-11-03T07:00:00Z"), typeId: meeting.id, reason: "Planning" },
      { userId: siteTech, startsAt: at("2026-11-04T04:00:00Z"), endsAt: at("2026-11-04T06:00:00Z"), typeId: meeting.id },
      { userId: siteTech, startsAt: at("2026-11-04T00:00:00Z"), endsAt: at("2026-11-04T20:00:00Z"), typeId: sick.id, reason: "Flu" },
      // 20 Nov: leave without a type counts as leave.
      { userId: plainTech, startsAt: at("2026-11-20T00:00:00Z"), endsAt: at("2026-11-20T12:00:00Z") },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("availability chart", () => {
  it("reads a month from yyyy-MM and spans all its days", () => {
    expect(monthStart("2026-02", "UTC").toISODate()).toBe("2026-02-01");
    expect(monthStart("2026-02", "UTC").daysInMonth).toBe(28);
    expect(monthStart("2026-13", "UTC").day).toBe(1);
    expect(monthStart(undefined, "UTC").day).toBe(1);
  });

  it("marks leave over other unavailability, holidays and site weekends, and filters by site and technician", async () => {
    const zone = "UTC";
    const start = monthStart("2026-11", zone);
    const { days, rows } = await teamAvailability(viewer(plainTech), start, { days: start.daysInMonth!, siteId });
    expect(days).toHaveLength(30);
    expect(rows.map((r) => r.id)).toEqual([siteTech]);
    const day = (n: number) => rows[0].days[n - 1];
    expect(day(3).leave).toMatchObject({ isLeave: false, color: "#0ea5e9", reason: null, type: null });
    expect(day(4).leave).toMatchObject({ isLeave: true });
    expect(day(5).leave).toBeNull();
    // Recurring holiday from the site's holiday group.
    expect(day(10).holiday).toBe("Founders day");
    // Friday 6 Nov is off at this site; Saturday 7 Nov is worked.
    expect(day(6).weekend).toBe(true);
    expect(day(7).weekend).toBe(false);

    // The technician themself sees reasons and type names.
    const own = await teamAvailability(viewer(siteTech), start, { days: 30, technicianId: siteTech });
    expect(own.rows.map((r) => r.id)).toEqual([siteTech]);
    expect(own.rows[0].days[2].leave).toMatchObject({ reason: "Planning", type: `${NAME}Meeting` });
    expect(own.rows[0].days[3].leave).toMatchObject({ reason: "Flu", type: `${NAME}Sick` });

    const plain = await teamAvailability(viewer(plainTech), start, { days: 30, technicianId: plainTech });
    expect(plain.rows[0].days[19].leave).toMatchObject({ isLeave: true, type: null });
    expect(plain.rows[0].online).toBe(false);
  });

  it("counts open requests due on each local day, across a clock change", async () => {
    const actor = { id: siteTech, name: "P79 Site Tech", type: "user" as const };
    const r = await createRequest({ kind: "INCIDENT", subject: "P79 due after the clock change", requesterId, technicianId: plainTech }, actor, { source: "console" });
    // 23:30 UTC on 29 March is 00:30 on the 30th in London (summer time began on the 29th).
    await db.request.update({ where: { id: r.id }, data: { resolutionDueAt: new Date("2026-03-29T23:30:00Z") } });
    const start = monthStart("2026-03", "Europe/London");
    const { days, rows } = await teamAvailability(viewer(siteTech), start, { days: start.daysInMonth!, technicianId: plainTech });
    expect(days).toHaveLength(31);
    expect(rows[0].days[28].due).toBe(0);
    expect(rows[0].days[29].due).toBe(1);
  });
});

describe("request list due-day filter", () => {
  it("keeps requests due on that day in the app's time zone", async () => {
    const actor = { id: siteTech, name: "P79 Site Tech", type: "user" as const };
    const r = await createRequest({ kind: "INCIDENT", subject: "P79 due on the day", requesterId, technicianId: siteTech }, actor, { source: "console" });
    const zone = appTimeZone();
    const noon = DateTime.fromISO("2026-12-01T12:00", { zone });
    await db.request.update({ where: { id: r.id }, data: { resolutionDueAt: noon.toJSDate() } });
    const has = async (sp: Record<string, string>) =>
      (await db.request.count({ where: { AND: [buildListWhere(viewer(siteTech), parseListParams({ view: "all", ...sp }))!, { id: r.id }] } })) > 0;
    expect(await has({ due: "2026-12-01", technician: siteTech })).toBe(true);
    expect(await has({ due: "2026-12-02" })).toBe(false);
    expect(await has({ due: "2026-11-30" })).toBe(false);
    // A bad day is ignored rather than failing.
    expect(parseListParams({ due: "2026-12-40" }).due).toBe("");
    expect(await has({ due: "nonsense" })).toBe(true);
  });
});

describe("leave form defaults", () => {
  it("fills a whole day from a yyyy-mm-dd date, or nothing", () => {
    expect(leaveDayDefaults("2026-11-30")).toEqual({ startsAt: "2026-11-30T00:00", endsAt: "2026-12-01T00:00" });
    expect(leaveDayDefaults("2026-02-30")).toBeNull();
    expect(leaveDayDefaults(["2026-11-30"])).toBeNull();
    expect(leaveDayDefaults(undefined)).toBeNull();
  });
});
