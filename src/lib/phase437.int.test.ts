// Phase 437: the Activities dashboard's numbers and the charts that count by a chosen property open
// exactly what they count; its task list holds only the person's own and what they may see; the tasks
// ticked are closed only where the person may; and the panel at the side shows no record its reader
// could not open.
import { isValidElement } from "react";
import Link from "next/link";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/session", async () => {
  const { scopeFor } = await import("@/lib/permissions");
  return {
    requireUser: async () => session.user,
    can: (user: { grants: Parameters<typeof scopeFor>[0] }, module: string, action: string) => scopeFor(user.grants, module, action) !== null,
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { Bars, Columns, Donut, Tile } from "@/app/(console)/dashboard-charts";
import { widgetNodes } from "@/app/(console)/dashboard-nodes";
import { dashboardHref } from "@/app/(console)/dashboard-widgets";
import { drillBulkAction } from "@/app/(console)/dashboard/drill-actions";
import { workTasksAction, workTasksBulkAction } from "@/app/(console)/dashboard/work-actions";
import { recordPanelAction } from "@/app/(console)/record-panel-action";
import type { CurrentUser } from "@/lib/auth/session";
import type { DashboardKey } from "@/lib/dashboard-layout";
import { drillRequests } from "@/lib/dashboards/drill";
import { PICKS } from "@/lib/dashboards/picks";
import { dashboardRange } from "@/lib/dashboards/range";
import { workTasks } from "@/lib/dashboards/work-tasks";
import { db } from "@/lib/db";
import type { Grant, Scope } from "@/lib/permissions";

const MARK = "@p437.int.test";
const P = "INTP437 ";
const HOUR = 3_600_000;
type Found = { href: string; value: number; label: string };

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
    for (const r of props.rows as { key: string; label: string; value: number }[]) out.push({ href: href?.(r.key) ?? "", value: r.value, label: r.label });
    return;
  }
  if (type === Link) {
    const m = /: (\d+)$/.exec(String(props["aria-label"] ?? ""));
    if (m) out.push({ href: props.href as string, value: Number(m[1]), label: String(props["aria-label"]) });
    return;
  }
  if (typeof type === "function") return walk(await (type as (p: unknown) => unknown)(props), out);
  return walk(props.children, out);
}

const people: Record<string, CurrentUser> = {};
const ids: Record<string, string> = {};
const grants = (actions: string[], scope: Scope): Grant[] => actions.map((action) => ({ module: "requests", action, scope }));
const person = (id: string, name: string, g: Grant[], groupIds: string[] = []): CurrentUser =>
  ({ id, email: `${name}${MARK}`, name, userType: "TECHNICIAN", siteId: null, grants: g, groupIds, timeZone: null }) as unknown as CurrentUser;

async function cleanup() {
  const mine = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: mine.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { subject: { startsWith: P } } });
  await db.activity.deleteMany({ where: { title: { startsWith: P } } });
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  for (const m of ["mode", "level", "category", "priority"] as const) await (db[m] as unknown as { deleteMany: (a: object) => Promise<unknown> }).deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const group = (await db.technicianGroup.create({ data: { name: `${P}Desk` } })).id;
  const make = async (key: string) => (await db.user.create({ data: { email: `${key}${MARK}`, name: `P437 ${key}`, userType: "TECHNICIAN" } })).id;
  people.boss = person(await make("boss"), "boss", grants(["view", "assign", "edit", "close"], "ALL"));
  people.desk = person(await make("desk"), "desk", grants(["view", "assign", "edit"], "GROUP"), [group]);
  people.reader = person(await make("reader"), "reader", grants(["view"], "ALL"));
  people.nobody = person(await make("nobody"), "nobody", []);
  await db.technicianGroupMember.create({ data: { groupId: group, userId: people.desk.id } });
  const [mode, level, category, priority, open] = await Promise.all([
    db.mode.create({ data: { name: `${P}Pigeon` } }),
    // Inactive: its name still shows while requests carry it.
    db.level.create({ data: { name: `${P}Level`, isActive: false } }),
    db.category.create({ data: { name: `${P}Category` } }),
    db.priority.create({ data: { name: `${P}Priority` } }),
    db.status.findUniqueOrThrow({ where: { systemKey: "open" } }),
  ]);
  const raise = async (name: string, data: object, due?: number) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const r = await db.request.create({
      data: { number: Number(nextval), subject: `${P}${name}`, requesterId: people.reader.id, createdById: people.reader.id, statusId: open.id, resolutionDueAt: due === undefined ? null : new Date(Date.now() + due * HOUR), ...data },
    });
    ids[name] = r.id;
  };
  await raise("all four", { groupId: group, modeId: mode.id, levelId: level.id, categoryId: category.id, priorityId: priority.id, isOverdue: true }, -2);
  await raise("reopened", { groupId: group, modeId: mode.id, reopenCount: 2 }, 1);
  await raise("waiting", { approvalStatus: "PENDING", levelId: level.id });
  await raise("the boss's", { technicianId: people.boss.id, categoryId: category.id }, 30);
  const task = async (name: string, requestId: string, data: object) => {
    ids[`task ${name}`] = (await db.requestTask.create({ data: { title: `${P}${name}`, requestId, ...data } })).id;
  };
  await task("late", ids["all four"], { ownerId: people.desk.id, dueAt: new Date(Date.now() - HOUR) });
  await task("someday", ids["all four"], { ownerId: people.desk.id });
  await task("done", ids["all four"], { ownerId: people.desk.id, status: "COMPLETED" });
  // On a request the desk may not see.
  await task("hidden", ids["the boss's"], { ownerId: people.boss.id });
  ids.activity = (await db.activity.create({ data: { title: `${P}call back`, ownerId: people.desk.id, createdById: people.desk.id } })).id;
  ids.reminder = (await db.reminder.create({ data: { userId: people.desk.id, note: `${P}ring`, remindAt: new Date(Date.now() + HOUR) } })).id;
  ids.news = (await db.announcement.create({ data: { title: `${P}news`, body: "For all.", startsAt: new Date(Date.now() - HOUR), createdById: people.boss.id } })).id;
});

afterAll(cleanup);

async function found(u: CurrentUser, dashboard: DashboardKey, key: string, chosen: Record<string, string> = {}) {
  const out: Found[] = [];
  await walk((await widgetNodes(u, dashboard, { siteId: "", groupId: "", chosen }))(key), out);
  return out;
}

describe("Phase 437: the Activities dashboard and what charts count by", () => {
  it("opens exactly what each number counts", async () => {
    for (const key of ["boss", "desk"]) {
      const tiles = [...(await found(people[key], "activities", "act-numbers")), ...(await found(people[key], "activities", "act-inflow"))];
      expect(tiles).toHaveLength(11);
      for (const t of tiles) expect((await drillRequests(people[key], t.href))?.total, `${key}: ${t.label} → ${t.href}`).toBe(t.value);
      const of = (label: string) => tiles.find((t) => t.label === label)!.value;
      expect(of("Reopened")).toBeGreaterThanOrEqual(1);
      expect(of("Due this week")).toBeGreaterThanOrEqual(of("Due today"));
    }
    expect((await found(people.boss, "activities", "act-numbers")).find((t) => t.label === "Pending approval")!.value).toBeGreaterThanOrEqual(1);
  });

  it("counts by each property offered, every part opening its requests", async () => {
    for (const by of PICKS.counts) {
      const rows = await found(people.boss, "helpdesk", "by-technician", { counts: by });
      expect(rows.length, by).toBeGreaterThan(2);
      for (const r of rows) expect((await drillRequests(people.boss, r.href))?.total, `${by}: ${r.label}`).toBe(r.value);
    }
    for (const by of PICKS.open) {
      const rows = await found(people.boss, "helpdesk", "by-mode", { open: by });
      expect(rows.map((r) => r.label), by).toContain(`${P}${{ mode: "Pigeon", category: "Category", level: "Level" }[by]}`);
      for (const r of rows) expect((await drillRequests(people.boss, r.href))?.total, `${by}: ${r.label}`).toBe(r.value);
    }
    const missed: Record<string, string> = { technician: "Unassigned", priority: `${P}Priority`, category: `${P}Category`, level: `${P}Level`, group: `${P}Desk` };
    for (const by of PICKS.sla) expect((await found(people.boss, "helpdesk", "sla-by-technician", { sla: by })).map((r) => r.label), by).toContain(missed[by]);
  });

  it("keeps the dashboard, its filters and the other widgets' choices in a menu's links", () => {
    const ctx = { dashboard: "d:abc" as const, filters: { site: "s1" }, range: dashboardRange({ period: "30d" }, new Date(), "Asia/Kolkata"), chosen: { trend: "this-week", counts: "level" } };
    expect(Object.fromEntries(new URL(dashboardHref(ctx, { sla: "group" }), "http://x").searchParams)).toEqual({ dashboard: "d:abc", site: "s1", period: "30d", trend: "this-week", counts: "level", sla: "group" });
    expect(dashboardHref({ ...ctx, dashboard: "helpdesk", filters: {}, range: dashboardRange({}, new Date(), "Asia/Kolkata"), chosen: { counts: "level" } }, { counts: "" })).toBe("/dashboard");
  });

  it("closes requests only for a person with the right to", async () => {
    const form = (id: string) => {
      const f = new FormData();
      f.set("op", "close");
      f.append("ids", id);
      return f;
    };
    session.user = people.desk;
    expect((await drillBulkAction("requests", form(ids["all four"])))?.error).toBe("You do not have permission to do that.");
    expect((await drillBulkAction("problems", form("x")))?.error).toBe("Choose an action.");
    expect((await db.request.findUniqueOrThrow({ where: { id: ids["all four"] }, include: { status: true } })).status.statusType).toBe("IN_PROGRESS");
  });

  it("gives the requests closed a resolution where there is none yet, and keeps the one there is", async () => {
    session.user = people.boss;
    // Its own two requests, made after the counts above (cleanup removes them with their audit rows).
    const base = await db.request.findUniqueOrThrow({ where: { id: ids["the boss's"] }, select: { statusId: true, requesterId: true } });
    const made: string[] = [];
    for (const resolution of [null, "Fixed by phone."]) {
      const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
      made.push((await db.request.create({ data: { number: Number(nextval), subject: `${P}to close ${resolution ?? ""}`, requesterId: base.requesterId, createdById: base.requesterId, statusId: base.statusId, resolution } })).id);
    }
    const f = new FormData();
    f.set("op", "close");
    f.set("resolution", "Restarted.");
    f.set("acknowledged", "on");
    for (const id of made) f.append("ids", id);
    expect(await drillBulkAction("requests", f)).toMatchObject({ ok: true });
    const after = await Promise.all(made.map((id) => db.request.findUniqueOrThrow({ where: { id }, include: { status: true } })));
    expect(after.map((r) => [r.resolution, r.status.systemKey])).toEqual([["Restarted.", "closed"], ["Fixed by phone.", "closed"]]);
  });
});

describe("Phase 437: the task list and the panel at the side", () => {
  const titles = (r: { rows: { title: string }[] } | null) => (r?.rows ?? []).map((t) => t.title).filter((t) => t.startsWith(P)).map((t) => t.slice(P.length));

  it("lists the person's open tasks, the overdue ones, and everyone's they may see", async () => {
    expect(titles(await workTasks(people.desk, "mine")).sort()).toEqual(["call back", "late", "someday"]);
    expect(titles(await workTasks(people.desk, "overdue"))).toEqual(["late"]);
    expect((await workTasks(people.desk, "mine")).counts).toMatchObject({ mine: { n: 3, more: false }, overdue: { n: 1, more: false } });
    expect(titles(await workTasks(people.desk, "all"))).not.toContain("hidden");
    session.user = people.desk;
    expect(await workTasksAction("nope")).toBeNull();
    session.user = { ...people.desk, userType: "REQUESTER" };
    expect(await workTasksAction("all")).toBeNull();
  });

  it("closes the ticked tasks, and says which it could not", async () => {
    const href = (n: string) => `/tasks/request/${ids[`task ${n}`]}`;
    session.user = people.reader;
    expect((await workTasksBulkAction("close", [href("late"), `/activities/${ids.activity}`]))?.error).toMatch(/^0 tasks closed\. 2 tasks not changed: /);
    session.user = people.desk;
    expect((await workTasksBulkAction("delete", [href("late")]))?.error).toBe("Choose an action.");
    expect((await workTasksBulkAction("close", ["/requests/1", "javascript:alert(1)"]))?.error).toBe("Tick at least one task.");
    expect((await workTasksBulkAction("close", [href("late"), href("hidden"), `/activities/${ids.activity}`]))?.error).toMatch(/^2 tasks closed\. 1 task not changed: /);
    const state = await db.requestTask.findMany({ where: { id: { in: [ids["task late"], ids["task hidden"]] } }, select: { title: true, status: true }, orderBy: { title: "asc" } });
    expect(state.map((t) => t.status)).toEqual(["OPEN", "COMPLETED"]);
    expect((await db.activity.findUniqueOrThrow({ where: { id: ids.activity } })).status).toBe("COMPLETED");
  });

  it("shows a record only to someone who may open it", async () => {
    const task = `/tasks/request/${ids["task someday"]}`;
    session.user = people.desk;
    expect(await recordPanelAction(task)).toMatchObject({ kicker: "Task", title: `${P}someday` });
    expect(await recordPanelAction(`/tasks/request/${ids["task hidden"]}`)).toBeNull();
    expect(await recordPanelAction(`/activities/${ids.activity}`)).toMatchObject({ kicker: "Activity" });
    expect(await recordPanelAction(`/reminders/${ids.reminder}`)).toMatchObject({ kicker: "Reminder", title: `${P}ring` });
    expect(await recordPanelAction(`/announcements/${ids.news}`)).toMatchObject({ kicker: "Announcement", title: `${P}news` });
    expect(await recordPanelAction("/requests/1")).toBeNull();
    expect(await recordPanelAction("https://evil.example/tasks/work/x")).toBeNull();
    // Another person's reminder, a task without the request's right, and a requester.
    session.user = people.nobody;
    expect(await recordPanelAction(`/reminders/${ids.reminder}`)).toBeNull();
    expect(await recordPanelAction(task)).toBeNull();
    session.user = { ...people.desk, userType: "REQUESTER" };
    for (const h of [task, `/activities/${ids.activity}`, `/reminders/${ids.reminder}`, `/announcements/${ids.news}`]) expect(await recordPanelAction(h), h).toBeNull();
  });
});
