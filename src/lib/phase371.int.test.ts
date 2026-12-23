// Phase 371: the Helpdesk dashboard's click-through. Every widget is rendered as Home renders it,
// and every counter, bar, slice, point and linked number in it is checked against the request list
// it opens: the list's own reading of the address (parseListParams, the person's Time Filter, then
// buildListWhere) must give the very number shown, with the dashboard's site and group kept. The
// person has a narrow Time Filter of their own, which the links must not let narrow the list, and
// an archived request sits in the window, which both sides leave out.
import { isValidElement } from "react";
import Link from "next/link";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Bars, Columns, Donut, Lines, Share, Tile } from "@/app/(console)/dashboard-charts";
import { widgetNodes } from "@/app/(console)/dashboard-nodes";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import type { Grant } from "@/lib/permissions";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import type { ScopedUser } from "@/lib/requests/scope";
import { createRequest, type Actor } from "@/lib/requests/service";
import { effectiveTimeFilter } from "@/lib/requests/time-filter";
import { requestTimeFilterFor, saveRequestTimeFilter } from "@/lib/requests/time-filter-store";
import { appTimeZone } from "@/lib/time";

// The widgets' modules are server-only; the test calls them as the server does.
vi.mock("server-only", () => ({}));

const MARK = "@p371.int.test";
const P = "P371 int ";
// Every date on both sides is read from this moment: the approaching bands move with the clock.
const now = new Date();
const zone = appTimeZone();
const today = DateTime.fromJSDate(now, { zone }).startOf("day");
const atDay = (daysAgo: number, hour = 10) => today.minus({ days: daysAgo }).set({ hour }).toJSDate();
const inMinutes = (m: number) => new Date(now.getTime() + m * 60_000);

/** The widgets that count requests (the others hold lists, reminders, tasks or people). */
const COUNTING = ["tiles", "by-technician", "by-priority", "by-mode", "received", "completed", "trend", "approaching-sla", "sla-violated", "unassigned-open", "sla-by-technician", "kpis", "forecast", "ageing", "workload", "inflow", "by-category"] as const;

let actor: Actor;
let tech = { id: "" };
let requesterId = "";
let siteA = { id: "" };
let siteB = { id: "" };
let group = { id: "" };
let priority = { id: "" };
let mode = { id: "" };
let ids: Record<string, string> = {};

type Found = { href: string; value: number; label: string };

/** Renders the tree (server components are called as functions) and collects every number that is a link. */
async function walk(node: unknown, out: Found[]): Promise<void> {
  if (node == null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) await walk(n, out);
    return;
  }
  if (node instanceof Promise) return walk(await node, out);
  if (!isValidElement(node)) return;
  const type = node.type as unknown;
  const props = node.props as Record<string, unknown>;
  if (type === Tile) {
    out.push({ href: props.href as string, value: props.value as number, label: props.label as string });
    return;
  }
  if (type === Donut || type === Bars || type === Columns) {
    const href = props.href as ((k: string) => string) | undefined;
    for (const r of props.rows as { key: string; label: string; value: number }[]) if (href && r.key !== "other") out.push({ href: href(r.key), value: r.value, label: r.label });
    return;
  }
  // Phase 383: a part against its whole, each linked to its list.
  if (type === Share) {
    out.push({ href: props.partHref as string, value: props.part as number, label: props.partLabel as string });
    out.push({ href: props.wholeHref as string, value: props.whole as number, label: props.wholeLabel as string });
    return;
  }
  if (type === Lines) {
    const href = props.href as ((s: string, d: string) => string) | undefined;
    const days = props.days as DateTime[];
    for (const s of props.series as { key: string; label: string; values: number[] }[])
      s.values.forEach((v, i) => href && out.push({ href: href(s.key, days[i].toISODate()!), value: v, label: `${s.label} ${days[i].toISODate()}` }));
    return;
  }
  if (type === Link) {
    const aria = String(props["aria-label"] ?? "");
    // "Label: N"; a workload row "Name: N open, …"; a forecast day "…: N received"; a key number that
    // counts requests "Received: N, …" (rates and times open lists whose total is not the figure).
    const m = /: (\d+)$/.exec(aria) ?? /: (\d+) open, /.exec(aria) ?? /: (\d+) received$/.exec(aria) ?? /^(?:Received|Resolved|Open backlog|Overdue): ([\d,]+)(?:,|$)/.exec(aria);
    if (m) out.push({ href: props.href as string, value: Number(m[1].replace(/,/g, "")), label: aria });
    return;
  }
  if (typeof type === "function") return walk(await (type as (p: unknown) => unknown)(props), out);
  return walk(props.children, out);
}

const everyone = (): ScopedUser => ({ id: tech.id, grants: [{ module: "requests", action: "view", scope: "ALL" }] as Grant[], groupIds: [], siteIds: [] });

async function render(u: ScopedUser, filter: { siteId: string; groupId: string }) {
  const nodeOf = await widgetNodes(u as unknown as CurrentUser, "helpdesk", filter);
  const out = new Map<string, Found[]>();
  for (const key of COUNTING) {
    const found: Found[] = [];
    await walk(nodeOf(key), found);
    out.set(key, found);
  }
  return out;
}

/** The total of the request list an address opens, as the list page counts it for this person. */
async function listTotal(href: string, u: ScopedUser) {
  const url = new URL(href, "http://x");
  const p = parseListParams(Object.fromEntries(url.searchParams));
  const time = effectiveTimeFilter(p, p.range ? "all" : await requestTimeFilterFor(u.id));
  const where = buildListWhere(u, { ...p, ...time }, new Date(), { firstWeekday: await firstWeekday() });
  return db.request.count({ where: where! });
}

async function expectParity(widgets: Map<string, Found[]>, u: ScopedUser) {
  let checked = 0;
  for (const [key, found] of widgets) {
    for (const f of found) {
      // My approvals opens the approvals page, which counts every pending approval of the person.
      if (f.label === "My approvals") {
        expect(f.href).toBe("/approvals");
        continue;
      }
      const url = new URL(f.href, "http://x");
      expect(url.pathname, `${key} · ${f.label}`).toBe("/requests");
      expect(url.searchParams.get("range"), `${key} · ${f.label}`).toBe("all");
      expect(await listTotal(f.href, u), `${key} · ${f.label} · ${f.href}`).toBe(f.value);
      checked++;
    }
  }
  return checked;
}

const valueOf = (w: Map<string, Found[]>, key: string, label: string) => w.get(key)!.find((f) => f.label === label)?.value;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const userIds = users.map((x) => x.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: userIds } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: userIds } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  // Frozen for the whole file, so the widgets, the list and the fixtures share one clock.
  vi.useFakeTimers({ toFake: ["Date"], now });
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: `${P}tech`, userType: "TECHNICIAN" } });
  tech = { id: t.id };
  actor = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: `${P}requester` } })).id;
  siteA = await db.site.create({ data: { name: `${P}site A` } });
  siteB = await db.site.create({ data: { name: `${P}site B` } });
  group = await db.technicianGroup.create({ data: { name: `${P}group` } });
  priority = await db.priority.findFirstOrThrow({ orderBy: { sortOrder: "asc" } });
  mode = await db.mode.findFirstOrThrow({ orderBy: { sortOrder: "asc" } });
  const open = await db.status.findFirstOrThrow({ where: { statusType: "IN_PROGRESS", stopTimer: false }, orderBy: { sortOrder: "asc" } });
  const onHold = await db.status.findFirstOrThrow({ where: { statusType: "IN_PROGRESS", stopTimer: true } });
  const resolved = await db.status.findFirstOrThrow({ where: { statusType: "COMPLETED", systemKey: "resolved" } });
  const closed = await db.status.findFirstOrThrow({ where: { statusType: "COMPLETED", systemKey: "closed" } });
  // The list's last activity is old for some, so a narrow Time Filter of the person's would hide them.
  const old = atDay(12);
  const fixtures: Record<string, Record<string, unknown>> = {
    soon: { siteId: siteA.id, groupId: group.id, technicianId: tech.id, priorityId: priority.id, modeId: mode.id, statusId: open.id, createdAt: atDay(2), resolutionDueAt: inMinutes(30), isOverdue: false, slaPausedAt: null, lastActivityAt: old },
    later: { siteId: siteA.id, groupId: null, technicianId: null, priorityId: null, modeId: null, statusId: open.id, createdAt: atDay(2, 14), resolutionDueAt: inMinutes(90), isOverdue: false, slaPausedAt: null },
    held: { siteId: siteA.id, groupId: group.id, technicianId: tech.id, priorityId: priority.id, modeId: mode.id, statusId: onHold.id, createdAt: atDay(4), resolutionDueAt: atDay(1, 9), isOverdue: true, lastActivityAt: old },
    awaiting: { siteId: siteA.id, groupId: null, technicianId: tech.id, priorityId: null, modeId: mode.id, statusId: open.id, createdAt: atDay(0, 0), resolutionDueAt: null, isOverdue: false, awaitingSince: now },
    resolved: { siteId: siteA.id, groupId: group.id, technicianId: tech.id, statusId: resolved.id, createdAt: atDay(5), resolvedAt: atDay(1), closedAt: null, resolutionDueAt: null, isOverdue: false, lastActivityAt: old },
    // Closed without a resolution time, after missing its target four days ago.
    closed: { siteId: siteA.id, groupId: null, technicianId: null, statusId: closed.id, createdAt: atDay(6), resolvedAt: null, closedAt: atDay(3), resolutionDueAt: atDay(4, 11), isOverdue: true },
    // Archived: off the list, and so off the dashboard.
    archived: { siteId: siteA.id, groupId: group.id, technicianId: tech.id, statusId: resolved.id, createdAt: atDay(3), resolvedAt: atDay(2), resolutionDueAt: atDay(2, 15), isOverdue: true, archivedAt: now },
    elsewhere: { siteId: siteB.id, groupId: group.id, technicianId: tech.id, statusId: open.id, createdAt: atDay(1), resolutionDueAt: inMinutes(30), isOverdue: false, slaPausedAt: null },
    nowhere: { siteId: null, groupId: null, technicianId: tech.id, statusId: open.id, createdAt: atDay(1), resolutionDueAt: inMinutes(150), isOverdue: false, slaPausedAt: null },
  };
  ids = {};
  for (const [name, data] of Object.entries(fixtures)) {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId }, actor, { source: "console" });
    await db.request.update({ where: { id: r.id }, data });
    ids[name] = r.id;
  }
  await saveRequestTimeFilter(tech.id, "last_24_hours");
});

afterAll(async () => {
  await cleanup();
  vi.useRealTimers();
});

describe("every Helpdesk number opens the list it counts", () => {
  it("with a site", async () => {
    const w = await render(everyone(), { siteId: siteA.id, groupId: "" });
    // Every counting widget links its numbers, but SLA violations by technician (no list counts a
    // rolling 30 days of either target).
    for (const key of COUNTING) expect(w.get(key)!.length > 0, key).toBe(key !== "sla-by-technician");
    expect(await expectParity(w, everyone())).toBeGreaterThan(40);
    expect(valueOf(w, "tiles", "My open")).toBe(3);
    expect(valueOf(w, "tiles", "On hold")).toBe(1);
    expect(valueOf(w, "approaching-sla", "60 min")).toBe(1);
    expect(valueOf(w, "approaching-sla", "120 min")).toBe(1);
    expect(valueOf(w, "by-priority", "Not set")).toBe(2);
    // The archived request is in neither the received nor the completed days.
    expect(w.get("received")!.reduce((a, f) => a + f.value, 0)).toBe(6);
    expect(w.get("completed")!.reduce((a, f) => a + f.value, 0)).toBe(2);
    expect(valueOf(w, "trend", `Overdue ${today.minus({ days: 1 }).toISODate()}`)).toBe(1);
  });

  it("with a site and a group, and with no group", async () => {
    const withGroup = await render(everyone(), { siteId: siteA.id, groupId: group.id });
    expect(await expectParity(withGroup, everyone())).toBeGreaterThan(30);
    expect(valueOf(withGroup, "tiles", "My open")).toBe(2);
    const noGroup = await render(everyone(), { siteId: siteA.id, groupId: "none" });
    expect(await expectParity(noGroup, everyone())).toBeGreaterThan(30);
    expect(valueOf(noGroup, "unassigned-open", "Unassigned")).toBe(1);
  });

  it("without a site, and across the whole help desk", async () => {
    const noSite = await render(everyone(), { siteId: "none", groupId: "" });
    expect(await expectParity(noSite, everyone())).toBeGreaterThan(30);
    expect(valueOf(noSite, "approaching-sla", "180 min")).toBeGreaterThanOrEqual(1);
    expect(await expectParity(await render(everyone(), { siteId: "", groupId: "" }), everyone())).toBeGreaterThan(40);
  });

  it("keeps the person's own Time Filter out of it", async () => {
    const w = await render(everyone(), { siteId: siteA.id, groupId: "" });
    const mine = w.get("tiles")!.find((f) => f.label === "My open")!;
    const url = new URL(mine.href, "http://x");
    url.searchParams.delete("range");
    // Without "All", the person's Last 24 hours hides the two quiet requests.
    expect(await listTotal(url.pathname + url.search, everyone())).toBe(mine.value - 2);
  });
});

describe("the list's new filters", () => {
  it("read only days, the offered bands and a site", () => {
    const p = parseListParams({ created: "2026-12-01", completed: "nope", missed: "1", approaching: "90", site: "none", priority: "none" });
    expect([p.created, p.completed, p.missed, p.approaching, p.siteId, p.priorityId]).toEqual(["2026-12-01", "", true, 0, "none", "none"]);
    expect(parseListParams({ approaching: "120", missed: "yes" })).toMatchObject({ approaching: 120, missed: false });
    // Phase 406: "created" also reads the rolling last 24 hours; "completed" and "due" still read days only.
    const rolling = parseListParams({ created: "last_24_hours", completed: "last_24_hours", due: "last_24_hours" });
    expect([rolling.created, rolling.completed, rolling.due]).toEqual(["last_24_hours", "", ""]);
  });
});
