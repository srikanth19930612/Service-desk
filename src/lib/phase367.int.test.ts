// Phase 367: the Problems, Changes, Assets and Projects dashboards. Every widget is rendered as the
// Home page renders it, and every counter, bar, slice and linked number in it is checked against
// the list it opens: the list's own reading of the address (its custom view, or the asset list's
// filters), within the same person's view scope, must give the very number the widget shows, with
// the dashboard's site and group kept. Deleted records stay out; a group-scoped technician counts
// only what their group may see.
import { isValidElement } from "react";
import Link from "next/link";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Bars, Columns, Donut, Share, Tile } from "@/app/(console)/dashboard-charts";
import { ModuleWidget, type ModuleCtx } from "@/app/(console)/dashboard-module-widgets";
import { parseAssetListParams, assetFilterWhere } from "@/lib/assets/list-filter";
import { assetWhereFor } from "@/lib/assets/scope";
import { changeWhereFor } from "@/lib/changes/scope";
import { customViewState } from "@/lib/custom-view-page";
import { DASHBOARDS, type DashboardKey, type WidgetKey } from "@/lib/dashboard-layout";
import { dashboardClock, type DashFilter } from "@/lib/dashboard-modules";
import { db } from "@/lib/db";
import type { Grant, Scope } from "@/lib/permissions";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import type { ScopedUser } from "@/lib/requests/scope";
import type { Prisma } from "@/generated/prisma/client";

const MARK = "P367 int";
const BASE = 9_367_000;
const now = new Date();
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

let user = { id: "" };
let siteA = { id: "" };
let siteB = { id: "" };
let group = { id: "" };
let otherGroup = { id: "" };
let productType = { id: "" };
let product = { id: "" };
let priority = { id: "" };

const grantsAll = (scope: Scope): Grant[] => ["problems", "changes", "assets", "projects"].map((module) => ({ module, action: "view", scope }));

/** A rendered link and the number it shows. */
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
  // Phase 383: a part against its whole, each linked to its list.
  if (type === Share) {
    out.push({ href: props.partHref as string, value: props.part as number, label: props.partLabel as string });
    out.push({ href: props.wholeHref as string, value: props.whole as number, label: props.wholeLabel as string });
    return;
  }
  if (type === Donut || type === Bars || type === Columns) {
    const href = props.href as ((k: string) => string) | undefined;
    for (const r of props.rows as { key: string; label: string; value: number }[]) if (href && r.key !== "other") out.push({ href: href(r.key), value: r.value, label: r.label });
    return;
  }
  if (type === Link) {
    const aria = String(props["aria-label"] ?? "");
    const m = /: (\d+)$/.exec(aria) ?? /^All (\d+) /.exec(aria);
    if (m) out.push({ href: props.href as string, value: Number(m[1]), label: aria });
    return;
  }
  if (typeof type === "function") return walk(await (type as (p: unknown) => unknown)(props), out);
  return walk(props.children, out);
}

function scopesOf(u: ScopedUser) {
  return { problems: problemWhereFor(u, "view"), changes: changeWhereFor(u, "view"), assets: assetWhereFor(u, "view"), projects: projectWhereFor(u, "view") };
}

async function render(dashboard: DashboardKey, u: ScopedUser, filter: DashFilter): Promise<Map<string, Found[]>> {
  const ctx: ModuleCtx = { dashboard, filter, clock: await dashboardClock(now), ...scopesOf(u), releases: null, purchases: null, contracts: null, cmdb: null, software: null };
  const out = new Map<string, Found[]>();
  for (const w of DASHBOARDS[dashboard].widgets) {
    const found: Found[] = [];
    await walk(ModuleWidget({ k: w.key as WidgetKey, ctx }), found);
    out.set(w.key, found);
  }
  return out;
}

/** The total of the list an address opens, as that list counts it for this person. */
async function listTotal(href: string, u: ScopedUser): Promise<number> {
  const url = new URL(href, "http://x");
  const sp = Object.fromEntries(url.searchParams);
  const scopes = scopesOf(u);
  if (url.pathname === "/assets") return db.asset.count({ where: { AND: [scopes.assets!, assetFilterWhere(parseAssetListParams(sp), now)] } });
  const mod = url.pathname.slice(1) as "problems" | "changes" | "projects";
  const cvs = await customViewState(mod, u.id, sp, now);
  // Every dashboard link opens a custom view; a plain list would show its default view instead.
  expect(cvs.active, href).toBe(true);
  expect(cvs.dropped, href).toBe(0);
  const where = { AND: [scopes[mod]!, cvs.where!] };
  if (mod === "problems") return db.problem.count({ where: where as Prisma.ProblemWhereInput });
  if (mod === "changes") return db.change.count({ where: where as Prisma.ChangeWhereInput });
  return db.project.count({ where: where as Prisma.ProjectWhereInput });
}

async function expectParity(widgets: Map<string, Found[]>, u: ScopedUser) {
  let checked = 0;
  for (const [key, found] of widgets) {
    for (const f of found) {
      expect(await listTotal(f.href, u), `${key} · ${f.label} · ${f.href}`).toBe(f.value);
      checked++;
    }
  }
  return checked;
}

const valueOf = (widgets: Map<string, Found[]>, key: string, label: string) => widgets.get(key)!.find((f) => f.label === label)?.value;

async function cleanUp() {
  await db.problem.deleteMany({ where: { title: { startsWith: MARK } } });
  await db.change.deleteMany({ where: { title: { startsWith: MARK } } });
  await db.project.deleteMany({ where: { title: { startsWith: MARK } } });
  await db.asset.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.product.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.productType.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.site.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@p367.int.test" } } });
}

beforeAll(async () => {
  await cleanUp();
  user = await db.user.create({ data: { email: "tech@p367.int.test", name: `${MARK} tech`, userType: "TECHNICIAN" } });
  siteA = await db.site.create({ data: { name: `${MARK} site A` } });
  siteB = await db.site.create({ data: { name: `${MARK} site B` } });
  group = await db.technicianGroup.create({ data: { name: `${MARK} group` } });
  otherGroup = await db.technicianGroup.create({ data: { name: `${MARK} other group` } });
  priority = (await db.priority.findFirst({ orderBy: { sortOrder: "asc" } }))!;

  // Problems: open and in progress in site A and the group, one without priority, one with no
  // group, one in site B, one closed, one deleted and one not updated for ten days.
  const problems = [
    { status: "OPEN", siteId: siteA.id, groupId: group.id, priorityId: priority.id },
    { status: "IN_PROGRESS", siteId: siteA.id, groupId: group.id, technicianId: user.id },
    { status: "OPEN", siteId: siteB.id, groupId: group.id, priorityId: priority.id },
    { status: "OPEN", siteId: siteA.id, groupId: null, priorityId: priority.id },
    { status: "CLOSED", siteId: siteA.id, groupId: group.id },
    { status: "OPEN", siteId: siteA.id, groupId: group.id, priorityId: priority.id, isDeleted: true, deletedAt: now },
    { status: "OPEN", siteId: siteA.id, groupId: otherGroup.id },
    { status: "OPEN", siteId: siteA.id, groupId: group.id, stale: true },
  ] as const;
  for (const [i, p] of problems.entries()) {
    const { stale, ...data } = p as typeof p & { stale?: boolean };
    const row = await db.problem.create({ data: { ...data, number: BASE + i, title: `${MARK} problem ${i}` } as Prisma.ProblemUncheckedCreateInput });
    if (stale) await db.$executeRaw`UPDATE "Problem" SET "updatedAt" = ${daysAgo(10)} WHERE id = ${row.id}`;
  }

  // Changes: open (one waiting for the CAB, one starting tomorrow), one completed, one in site B.
  const workflow = (await db.changeWorkflow.findFirst())!;
  const status = (await db.stageStatus.findFirst({ where: { module: "CHANGE" } }))!;
  const base = { workflowId: workflow.id, stage: status.stage, statusId: status.id, siteId: siteA.id, groupId: group.id };
  const changes: Partial<Prisma.ChangeUncheckedCreateInput>[] = [
    { cabStatus: "PENDING", priorityId: priority.id },
    { scheduledStart: new Date(now.getTime() + 86_400_000) },
    { completedAt: now },
    { siteId: siteB.id },
    { groupId: otherGroup.id },
  ];
  for (const [i, c] of changes.entries()) await db.change.create({ data: { ...base, ...c, number: BASE + i, title: `${MARK} change ${i}` } as Prisma.ChangeUncheckedCreateInput });

  // Projects: open and past their end date in site A, one completed, one in site B.
  const statuses = await db.projectStatus.findMany();
  const pending = statuses.find((s) => s.statusType === "PENDING")!;
  const completed = statuses.find((s) => s.statusType === "COMPLETED")!;
  const projects = [
    { statusId: pending.id, siteId: siteA.id, endDate: daysAgo(3) },
    { statusId: pending.id, siteId: siteA.id },
    { statusId: completed.id, siteId: siteA.id },
    { statusId: pending.id, siteId: siteB.id },
  ];
  for (const [i, p] of projects.entries()) await db.project.create({ data: { ...p, number: BASE + i, title: `${MARK} project ${i}` } });

  // Assets: two in site A in different states, one in site B, one deleted.
  productType = await db.productType.create({ data: { name: `${MARK} type`, kind: "IT" } });
  product = await db.product.create({ data: { name: `${MARK} product`, productTypeId: productType.id } });
  const states = await db.assetState.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, take: 2 });
  const assets = [
    { siteId: siteA.id, stateId: states[0].id },
    { siteId: siteA.id, stateId: states[1].id },
    { siteId: siteB.id, stateId: states[0].id },
    { siteId: siteA.id, stateId: states[0].id, isDeleted: true, deletedAt: now },
  ];
  for (const [i, a] of assets.entries()) await db.asset.create({ data: { ...a, productId: product.id, name: `${MARK} asset ${i}`, tag: `P367-${i}` } });
});

afterAll(cleanUp);

const everyone = (): ScopedUser => ({ id: user.id, grants: grantsAll("ALL"), groupIds: [], siteIds: [] });

describe("every number opens the list with that many records", () => {
  it("Problems: site and group kept, deleted problems out", async () => {
    const widgets = await render("problems", everyone(), { site: siteA.id, group: group.id });
    // Open: problem 0 and the stale one (no group, the other group, site B and the deleted one out).
    expect(valueOf(widgets, "prb-overview", "Open")).toBe(2);
    expect(valueOf(widgets, "prb-overview", "In progress")).toBe(1);
    expect(valueOf(widgets, "prb-overview", "Unassigned and open")).toBe(2);
    expect(widgets.get("prb-no-update")!.find((f) => f.label.startsWith("All"))?.value).toBe(1);
    expect(widgets.get("prb-by-priority")!.find((f) => f.label !== "Not set")?.value).toBe(1);
    expect(await expectParity(widgets, everyone())).toBeGreaterThan(10);
  });

  it("Problems: no group, and the whole desk", async () => {
    const noGroup = await render("problems", everyone(), { site: siteA.id, group: "none" });
    expect(valueOf(noGroup, "prb-overview", "Open")).toBe(1);
    await expectParity(noGroup, everyone());
    const allGroups = await render("problems", everyone(), { site: siteA.id, group: "" });
    expect(valueOf(allGroups, "prb-overview", "Open")).toBe(4);
    await expectParity(allGroups, everyone());
  });

  it("Problems: a group technician counts only their group's problems", async () => {
    const scoped: ScopedUser = { id: user.id, grants: grantsAll("GROUP"), groupIds: [group.id], siteIds: [] };
    const widgets = await render("problems", scoped, { site: siteA.id, group: "" });
    // Not the problem without a group nor the other group's; the one assigned to them counts as their own.
    expect(valueOf(widgets, "prb-overview", "Open")).toBe(2);
    await expectParity(widgets, scoped);
  });

  it("Changes", async () => {
    const widgets = await render("changes", everyone(), { site: siteA.id, group: group.id });
    expect(valueOf(widgets, "chg-overview", "Open")).toBe(2);
    expect(valueOf(widgets, "chg-overview", "Waiting for CAB")).toBe(1);
    expect(valueOf(widgets, "chg-overview", "Starting in the next 7 days")).toBe(1);
    expect(await expectParity(widgets, everyone())).toBeGreaterThan(5);
  });

  it("Projects: site kept, no group", async () => {
    const widgets = await render("projects", everyone(), { site: siteA.id, group: "" });
    expect(valueOf(widgets, "prj-overview", "Pending")).toBe(2);
    expect(valueOf(widgets, "prj-overview", "Past their end date")).toBe(1);
    expect(valueOf(widgets, "prj-overview", "Completed")).toBe(1);
    expect(await expectParity(widgets, everyone())).toBeGreaterThan(4);
  });

  it("Assets: site kept, deleted assets out", async () => {
    const widgets = await render("assets", everyone(), { site: siteA.id, group: "" });
    expect(valueOf(widgets, "ast-overview", "Total assets")).toBe(2);
    expect(valueOf(widgets, "ast-overview", "IT assets")).toBe(2);
    expect(widgets.get("ast-by-type")!.find((f) => f.label === `${MARK} type`)?.value).toBe(2);
    expect(await expectParity(widgets, everyone())).toBeGreaterThan(5);
  });

  it("a module the person cannot see shows no numbers", async () => {
    const none: ScopedUser = { id: user.id, grants: [], groupIds: [], siteIds: [] };
    for (const d of ["problems", "changes", "assets", "projects"] as const) {
      const widgets = await render(d, none, { site: "", group: "" });
      expect([...widgets.values()].flat()).toEqual([]);
    }
  });
});
