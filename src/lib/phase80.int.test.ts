// Phase 80: search in columns on the request list, and technician availability set by the
// technician, by the system (leave) or by the system with the technician's mark taking over.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { availabilityFor, availabilityOf, availableWhere, AvailabilityError, setMyAvailability } from "@/lib/availability";
import { db } from "@/lib/db";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { listQuery } from "@/lib/requests/list-columns";
import { createRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p80.int.test";
const P = "INTP80 ";
let tech: Actor;
let techId = "";
let requesterId = "";
let viewer: Parameters<typeof buildListWhere>[0];
const ids: Record<string, string> = {};
let saved: Awaited<ReturnType<typeof getSetting<"requests">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const userIds = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: userIds } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { entityId: { in: userIds } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
}

/** The P80 requests the list shows for these query parameters. */
async function listed(params: Record<string, string>) {
  const where = buildListWhere(viewer, parseListParams({ view: "all", ...params }));
  const rows = await db.request.findMany({ where: { AND: [where!, { requesterId }] }, select: { subject: true } });
  return rows.map((r) => r.subject.replace(P, "")).sort();
}

beforeAll(async () => {
  await cleanup();
  saved = await getSetting("requests");
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P80 Tech Quinn", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  techId = t.id;
  requesterId = (await db.user.create({ data: { email: `req.zephyr${MARK}`, name: "P80 Requester" } })).id;
  viewer = { id: t.id, grants: [{ module: "requests", action: "view", scope: "ALL" }], groupIds: [], siteIds: [] };
  for (const [key, subject, extra] of [
    ["printer", "Printer jam on floor 3", { technicianId: t.id }],
    ["vpn", "VPN drops at night", {}],
  ] as const) {
    ids[key] = (await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId, ...extra }, tech, { source: "console" })).id;
  }
});

afterAll(async () => {
  await saveSetting("requests", saved);
  await cleanup();
  await db.$disconnect();
});

describe("search in columns", () => {
  it("matches each column as contains, all boxes together", async () => {
    expect(await listed({ cs_subject: "jam" })).toEqual(["Printer jam on floor 3"]);
    expect(await listed({ cs_subject: "NIGHT" })).toEqual(["VPN drops at night"]);
    expect(await listed({ cs_technician: "quinn" })).toEqual(["Printer jam on floor 3"]);
    // Requester by name or email.
    expect(await listed({ cs_requester: "zephyr" })).toEqual(["Printer jam on floor 3", "VPN drops at night"]);
    expect(await listed({ cs_subject: "jam", cs_technician: "nobody" })).toEqual([]);
    const status = await db.request.findUniqueOrThrow({ where: { id: ids.vpn }, select: { status: { select: { name: true } } } });
    expect(await listed({ cs_status: status.status.name.slice(0, 3).toLowerCase(), cs_subject: "vpn" })).toEqual(["VPN drops at night"]);
  });

  it("finds a request by its number with or without a prefix, and ignores empty boxes", async () => {
    const { number } = await db.request.findUniqueOrThrow({ where: { id: ids.vpn }, select: { number: true } });
    expect(await listed({ cs_id: String(number) })).toEqual(["VPN drops at night"]);
    expect(await listed({ cs_id: `INC-${number}` })).toEqual(["VPN drops at night"]);
    expect(await listed({ cs_id: "no digits" })).toEqual([]);
    expect(await listed({ cs_subject: "   " })).toEqual(["Printer jam on floor 3", "VPN drops at night"]);
  });

  it("travels in the list's address (saved views, export)", () => {
    const q = listQuery(parseListParams({ cs_subject: "jam", cs_site: "HQ", cs_unknown: "x" }));
    expect(q).toContain("cs_subject=jam");
    expect(q).toContain("cs_site=HQ");
    expect(q).not.toContain("cs_unknown");
  });
});

describe("technician availability", () => {
  it("decides by mode: the technician's mark, leave, or the mark over leave", () => {
    expect(availabilityOf("SYSTEM", false, false)).toMatchObject({ available: true, by: "default", canChange: false, marked: null });
    expect(availabilityOf("SYSTEM", true, true)).toMatchObject({ available: false, by: "leave" });
    expect(availabilityOf("TECHNICIAN", null, true)).toMatchObject({ available: true, by: "default", canChange: true });
    expect(availabilityOf("TECHNICIAN", false, false)).toMatchObject({ available: false, by: "mark", marked: false });
    expect(availabilityOf("BOTH", null, true)).toMatchObject({ available: false, by: "leave" });
    expect(availabilityOf("BOTH", true, true)).toMatchObject({ available: true, by: "mark" });
  });

  it("filters auto-assign candidates the same way", async () => {
    const now = new Date();
    const mk = (name: string, markedAvailable: boolean | null) => db.user.create({ data: { email: `${name}${MARK}`, name: `P80 ${name}`, userType: "TECHNICIAN", markedAvailable } });
    const free = await mk("free", null);
    const off = await mk("off", false);
    const onLeave = await mk("leave", null);
    const onLeaveButIn = await mk("leavein", true);
    for (const u of [onLeave, onLeaveButIn]) {
      await db.technicianUnavailability.create({ data: { userId: u.id, startsAt: new Date(now.getTime() - 3_600_000), endsAt: new Date(now.getTime() + 3_600_000) } });
    }
    const pool = [free, off, onLeave, onLeaveButIn].map((u) => u.id);
    const names = async (mode: "TECHNICIAN" | "SYSTEM" | "BOTH") =>
      (await db.user.findMany({ where: { AND: [{ id: { in: pool } }, availableWhere(mode, now)] }, select: { name: true } })).map((u) => u.name).sort();
    expect(await names("SYSTEM")).toEqual(["P80 free", "P80 off"]);
    expect(await names("TECHNICIAN")).toEqual(["P80 free", "P80 leave", "P80 leavein"]);
    expect(await names("BOTH")).toEqual(["P80 free", "P80 leavein"]);
  });

  it("lets technicians mark themselves only when the mode allows it", async () => {
    await saveSetting("requests", { ...saved, availabilityMode: "SYSTEM" });
    await expect(setMyAvailability(techId, "unavailable")).rejects.toBeInstanceOf(AvailabilityError);

    await saveSetting("requests", { ...saved, availabilityMode: "BOTH" });
    await setMyAvailability(techId, "unavailable");
    expect(await availabilityFor(techId)).toMatchObject({ available: false, by: "mark", canChange: true });
    await setMyAvailability(techId, "system");
    expect(await availabilityFor(techId)).toMatchObject({ available: true, by: "default", marked: null });
    // Requesters have no availability.
    await expect(setMyAvailability(requesterId, "available")).rejects.toBeInstanceOf(AvailabilityError);
  });
});
