// Phase 77: the request list's advanced filter (conditions on any field, all or any) and the
// "updated during" time range, run against the database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { buildListWhere, parseListParams, rangeSpan } from "@/lib/requests/queries";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p77.int.test";
const P = "INTP77 ";
let tech: Actor;
let requesterId = "";
let viewer: Parameters<typeof buildListWhere>[0];
const ids: Record<string, string> = {};
const DAY = 86_400_000;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

/** The P77 requests the list shows for these query parameters (all views, so status does not hide any). */
async function listed(params: Record<string, string>) {
  const where = buildListWhere(viewer, parseListParams({ view: "all", ...params }));
  const rows = await db.request.findMany({ where: { AND: [where!, { requesterId }] }, select: { subject: true } });
  return rows.map((r) => r.subject.replace(P, "")).sort();
}
const adv = (match: "all" | "any", conditions: object[]) => ({ adv: JSON.stringify({ match, conditions }) });

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P77 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P77 Requester" } })).id;
  viewer = { id: t.id, grants: [{ module: "requests", action: "view", scope: "ALL" }], groupIds: [], siteIds: [] };
  const high = await db.priority.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  for (const [key, subject, extra] of [
    ["printer", "Printer jam", { priorityId: high.id }],
    ["vpn", "VPN drops", { kind: "SERVICE_REQUEST" as const }],
    ["mail", "Mail bounce", {}],
  ] as const) {
    ids[key] = (await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId, ...extra }, tech, { source: "console" })).id;
  }
  await db.request.update({ where: { id: ids.printer }, data: { customFields: { asset_tag: "PR-1" } } });
  // Activity dates: printer today, vpn 10 days ago, mail 45 days ago.
  await db.request.update({ where: { id: ids.vpn }, data: { lastActivityAt: new Date(Date.now() - 10 * DAY) } });
  await db.request.update({ where: { id: ids.mail }, data: { lastActivityAt: new Date(Date.now() - 45 * DAY) } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("advanced filter", () => {
  it("matches text, reference and kind conditions, all or any", async () => {
    expect(await listed(adv("all", [{ field: "subject", operator: "contains", value: "jam" }]))).toEqual(["Printer jam"]);
    expect(await listed(adv("all", [{ field: "subject", operator: "notContains", value: "jam" }]))).toEqual(["Mail bounce", "VPN drops"]);
    expect(await listed(adv("all", [{ field: "subject", operator: "startsWith", value: `${P}vp` }]))).toEqual(["VPN drops"]);
    expect(await listed(adv("all", [{ field: "kind", operator: "is", value: ["SERVICE_REQUEST"] }]))).toEqual(["VPN drops"]);
    const printer = await db.request.findUniqueOrThrow({ where: { id: ids.printer } });
    expect(await listed(adv("all", [{ field: "priorityId", operator: "is", value: [printer.priorityId!] }, { field: "kind", operator: "is", value: ["INCIDENT"] }]))).toContain("Printer jam");
    expect(await listed(adv("any", [{ field: "subject", operator: "contains", value: "jam" }, { field: "subject", operator: "contains", value: "bounce" }]))).toEqual(["Mail bounce", "Printer jam"]);
    expect(await listed(adv("all", [{ field: "technicianId", operator: "isEmpty" }]))).toEqual(["Mail bounce", "Printer jam", "VPN drops"]);
  });

  it("reads additional fields, filled or empty", async () => {
    expect(await listed(adv("all", [{ field: "cf.asset_tag", operator: "is", value: "PR-1" }]))).toEqual(["Printer jam"]);
    expect(await listed(adv("all", [{ field: "cf.asset_tag", operator: "isEmpty" }]))).toEqual(["Mail bounce", "VPN drops"]);
    expect(await listed(adv("all", [{ field: "cf.asset_tag", operator: "isNotEmpty" }]))).toEqual(["Printer jam"]);
  });

  it("ignores a broken or empty filter instead of failing", async () => {
    expect(await listed({ adv: "{not json" })).toEqual(["Mail bounce", "Printer jam", "VPN drops"]);
    expect(await listed(adv("all", []))).toEqual(["Mail bounce", "Printer jam", "VPN drops"]);
  });
});

describe("updated during", () => {
  it("narrows the list by last activity, presets and custom days", async () => {
    expect(await listed({ range: "today" })).toEqual(["Printer jam"]);
    expect(await listed({ range: "last7" })).toEqual(["Printer jam"]);
    expect(await listed({ range: "last30" })).toEqual(["Printer jam", "VPN drops"]);
    expect(await listed({})).toEqual(["Mail bounce", "Printer jam", "VPN drops"]);
    const day = (ms: number) => new Date(Date.now() - ms).toISOString().slice(0, 10);
    expect(await listed({ range: "custom", from: day(50 * DAY), to: day(40 * DAY) })).toEqual(["Mail bounce"]);
  });

  it("spans whole days in the app's time zone", () => {
    const now = new Date("2026-10-22T10:00:00Z");
    const today = rangeSpan({ range: "today", from: "", to: "" }, now)!;
    expect(today.lt!.getTime() - today.gte!.getTime()).toBe(DAY);
    const custom = rangeSpan({ range: "custom", from: "2026-10-01", to: "2026-10-01" }, now)!;
    expect(custom.lt!.getTime() - custom.gte!.getTime()).toBe(DAY);
    expect(rangeSpan({ range: "", from: "", to: "" }, now)).toBeNull();
  });
});
