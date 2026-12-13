// Phase 373: the Releases, Purchases, Contracts, CMDB and Software dashboards. As in Phase 367, every
// widget is rendered as the Home page renders it, and every tile, bar, slice and linked number is
// checked against the list it opens: the list's own reading of the address (a custom view for
// releases and purchase orders; the list filters for contracts, CIs and software), within the same
// person's view scope, must give the very number the widget shows, with the dashboard's site and
// group kept. Deleted records stay out; a group-scoped technician counts only their group's releases.
import { isValidElement } from "react";
import Link from "next/link";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { Bars, Columns, Donut, Share, Tile } from "@/app/(console)/dashboard-charts";
import { ModuleWidget, type ModuleCtx } from "@/app/(console)/dashboard-module-widgets";
import { assetWhereFor } from "@/lib/assets/scope";
import { complianceReport } from "@/lib/assets/software";
import { expiringWindow, softwareFilterOf } from "@/lib/assets/software-filter";
import { ciFilterWhere, ciSiteOf } from "@/lib/cmdb/list-filter";
import { ciWhereFor } from "@/lib/cmdb/service";
import { contractFilterOf, contractFilterWhere } from "@/lib/contracts/list-filter";
import { contractWhereFor } from "@/lib/contracts/service";
import { contractViewOf, contractViewWhere } from "@/lib/contracts/views";
import { customViewState } from "@/lib/custom-view-page";
import { DASHBOARDS, type DashboardKey, type WidgetKey } from "@/lib/dashboard-layout";
import { dashboardClock, type DashFilter } from "@/lib/dashboard-modules";
import { db } from "@/lib/db";
import type { Grant, Scope } from "@/lib/permissions";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import type { ScopedUser } from "@/lib/requests/scope";
import type { Prisma } from "@/generated/prisma/client";

const MARK = "P373 int";
const BASE = 9_373_000;
const now = new Date();
const DAY = 86_400_000;
const days = (n: number) => new Date(now.getTime() + n * DAY);

let user = { id: "" };
let siteA = { id: "" };
let siteB = { id: "" };
let group = { id: "" };
let otherGroup = { id: "" };
let vendor = { id: "" };
let contractType = { id: "" };
let ciType = { id: "" };
let category = { id: "" };

const MODULES = ["releases", "purchases", "contracts", "assets"];
const grantsAll = (scope: Scope): Grant[] => MODULES.map((module) => ({ module, action: "view", scope }));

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
  return {
    problems: null,
    changes: null,
    assets: assetWhereFor(u, "view"),
    projects: null,
    releases: releaseWhereFor(u, "view"),
    purchases: purchaseWhereFor(u, "view"),
    contracts: contractWhereFor(u, "view"),
    cmdb: ciWhereFor(u, "view"),
    software: u.grants.some((g) => g.module === "assets") ? ({} as Record<string, never>) : null,
  };
}

async function render(dashboard: DashboardKey, u: ScopedUser, filter: DashFilter): Promise<Map<string, Found[]>> {
  const ctx: ModuleCtx = { dashboard, filter, clock: await dashboardClock(now), ...scopesOf(u) };
  const out = new Map<string, Found[]>();
  for (const w of DASHBOARDS[dashboard].widgets) {
    const found: Found[] = [];
    await walk(ModuleWidget({ k: w.key as WidgetKey, ctx }), found);
    out.set(w.key, found);
  }
  return out;
}

/** The total of the list an address opens, as that list (page) counts it for this person. */
async function listTotal(href: string, u: ScopedUser): Promise<number> {
  const url = new URL(href, "http://x");
  const sp = Object.fromEntries(url.searchParams);
  const scopes = scopesOf(u);
  switch (url.pathname) {
    case "/contracts": {
      // As the contract list page: the view, then the site, type and vendor.
      const view = contractViewOf(sp.view);
      expect(view, href).not.toBe("trash");
      return db.contract.count({ where: { AND: [scopes.contracts!, contractViewWhere(view as Exclude<typeof view, "trash">, now), ...contractFilterWhere(contractFilterOf(sp))] } });
    }
    case "/cmdb":
      return db.ci.count({ where: { AND: [scopes.cmdb!, ...ciFilterWhere({ type: sp.type ?? "", state: sp.state ?? "", site: ciSiteOf(sp.site) })] } });
    case "/assets/software": {
      // The page lists the titles by compliance and category, and the licences (expiring ones when asked).
      const f = softwareFilterOf(sp);
      if (!f.compliance && !f.category) return db.softwareLicense.count({ where: f.licences ? { expiresAt: expiringWindow(now) } : {} });
      const inCategory = f.category ? new Set((await db.software.findMany({ where: { categoryId: f.category === "none" ? null : f.category }, select: { id: true } })).map((s) => s.id)) : null;
      return (await complianceReport(now)).filter((r) => (!f.compliance || r.status === f.compliance) && (!inCategory || inCategory.has(r.id))).length;
    }
  }
  const mod = url.pathname.slice(1) as "releases" | "purchases";
  expect(["releases", "purchases"], href).toContain(mod);
  const cvs = await customViewState(mod, u.id, sp, now);
  // Every dashboard link opens a custom view; a plain list would show its default view instead.
  expect(cvs.active, href).toBe(true);
  expect(cvs.dropped, href).toBe(0);
  const where = { AND: [scopes[mod]!, cvs.where!] };
  if (mod === "releases") return db.release.count({ where: where as Prisma.ReleaseWhereInput });
  return db.purchaseOrder.count({ where: where as Prisma.PurchaseOrderWhereInput });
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
  await db.release.deleteMany({ where: { title: { startsWith: MARK } } });
  await db.purchaseOrder.deleteMany({ where: { title: { startsWith: MARK } } });
  await db.contract.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.ci.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.softwareLicense.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.software.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.softwareCategory.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.ciType.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.contractType.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.site.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@p373.int.test" } } });
}

let all: ScopedUser;
let grouped: ScopedUser;

beforeAll(async () => {
  await cleanUp();
  user = await db.user.create({ data: { name: `${MARK} tech`, email: "tech@p373.int.test", userType: "TECHNICIAN" } });
  siteA = await db.site.create({ data: { name: `${MARK} site A` } });
  siteB = await db.site.create({ data: { name: `${MARK} site B` } });
  group = await db.technicianGroup.create({ data: { name: `${MARK} group` } });
  otherGroup = await db.technicianGroup.create({ data: { name: `${MARK} other group` } });
  vendor = await db.vendor.create({ data: { name: `${MARK} vendor` } });
  contractType = await db.contractType.create({ data: { name: `${MARK} type` } });
  ciType = await db.ciType.create({ data: { name: `${MARK} CI type` } });
  category = await db.softwareCategory.create({ data: { name: `${MARK} category` } });
  all = { id: user.id, grants: grantsAll("ALL"), groupIds: [], siteIds: [] };
  grouped = { id: `${user.id}-grouped`, grants: grantsAll("ALL").map((g) => (g.module === "releases" ? { ...g, scope: "GROUP" as Scope } : g)), groupIds: [group.id], siteIds: [] };

  const open = await db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", stage: "planning" }, select: { id: true } });
  const done = await db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", stage: "closure", name: "Completed" }, select: { id: true } });
  await db.release.createMany({
    data: [
      { number: BASE + 1, title: `${MARK} starting`, stage: "planning", statusId: open.id, siteId: siteA.id, groupId: group.id, scheduledStart: days(2) },
      { number: BASE + 2, title: `${MARK} late`, stage: "testing", statusId: open.id, siteId: siteB.id, groupId: otherGroup.id, managerId: user.id, scheduledEnd: days(-2) },
      { number: BASE + 3, title: `${MARK} done`, stage: "closure", statusId: done.id, siteId: siteA.id, groupId: group.id, completedAt: days(-5) },
      { number: BASE + 4, title: `${MARK} deleted`, stage: "planning", statusId: open.id, siteId: siteA.id, groupId: group.id, isDeleted: true },
    ],
  });
  await db.purchaseOrder.createMany({
    data: [
      { number: BASE + 1, title: `${MARK} waiting`, requestedById: user.id, status: "PENDING_APPROVAL", vendorId: vendor.id, siteId: siteA.id },
      { number: BASE + 2, title: `${MARK} ordered`, requestedById: user.id, status: "ORDERED", vendorId: vendor.id, siteId: siteA.id, requiredBy: days(-1), expectedAt: days(3) },
      { number: BASE + 3, title: `${MARK} closed`, requestedById: user.id, status: "CLOSED", siteId: siteB.id },
      { number: BASE + 4, title: `${MARK} trashed`, requestedById: user.id, status: "ORDERED", vendorId: vendor.id, siteId: siteA.id, deletedAt: now },
    ],
  });
  const c1 = await db.contract.create({ data: { number: BASE + 1, name: `${MARK} ending soon`, contractTypeId: contractType.id, vendorId: vendor.id, startDate: days(-100), endDate: days(5) } });
  await db.contractSite.create({ data: { contractId: c1.id, siteId: siteA.id } });
  await db.contract.create({ data: { number: BASE + 2, name: `${MARK} open-ended`, startDate: days(-10) } });
  const c3 = await db.contract.create({ data: { number: BASE + 3, name: `${MARK} draft`, startDate: days(-1), isDraft: true } });
  await db.contractSite.create({ data: { contractId: c3.id, siteId: siteA.id } });
  const c4 = await db.contract.create({ data: { number: BASE + 4, name: `${MARK} upcoming`, startDate: days(10) } });
  await db.contractSite.create({ data: { contractId: c4.id, siteId: siteB.id } });
  const c5 = await db.contract.create({ data: { number: BASE + 5, name: `${MARK} deleted`, startDate: days(-100), endDate: days(5), isDeleted: true } });
  await db.contractSite.create({ data: { contractId: c5.id, siteId: siteA.id } });
  await db.ci.createMany({
    data: [
      { name: `${MARK} server`, ciTypeId: ciType.id, siteId: siteA.id },
      { name: `${MARK} retired`, ciTypeId: ciType.id, stateId: "cistate_decommissioned", siteId: siteB.id },
      { name: `${MARK} floating`, ciTypeId: ciType.id },
      { name: `${MARK} deleted`, ciTypeId: ciType.id, siteId: siteA.id, isDeleted: true },
    ],
  });
  const sw = await db.software.create({ data: { name: `${MARK} editor`, categoryId: category.id } });
  await db.softwareLicense.createMany({
    data: [
      { softwareId: sw.id, name: `${MARK} expiring`, seats: 1, expiresAt: days(10) },
      { softwareId: sw.id, name: `${MARK} later`, seats: 1, expiresAt: days(200) },
    ],
  });
});

afterAll(cleanUp);

describe("Phase 373: the Releases, Purchases, Contracts, CMDB and Software dashboards", () => {
  it("every number on each dashboard opens a list with exactly that many records", async () => {
    for (const d of ["releases", "purchases", "contracts", "cmdb", "software"] as const) {
      const checked = await expectParity(await render(d, all, { site: "", group: "" }), all);
      expect(checked, d).toBeGreaterThan(0);
    }
  });

  it("keeps the site (and the group for releases) in every link", async () => {
    for (const d of ["releases", "purchases", "contracts", "cmdb"] as const) {
      for (const site of [siteA.id, "none"]) await expectParity(await render(d, all, { site, group: "" }), all);
    }
    await expectParity(await render("releases", all, { site: siteA.id, group: group.id }), all);
    await expectParity(await render("releases", all, { site: "", group: "none" }), all);
  });

  it("counts the fixture exactly on the test's own sites: deleted records out, site and group narrow", async () => {
    const rel = await render("releases", all, { site: siteA.id, group: group.id });
    // R1 is open at site A in the group, without a manager, starting in 2 days; R3 completed 5 days ago; R4 deleted.
    expect(valueOf(rel, "rel-overview", "Open")).toBe(1);
    expect(valueOf(rel, "rel-overview", "Without a release manager")).toBe(1);
    expect(valueOf(rel, "rel-overview", "Starting in the next 7 days")).toBe(1);
    expect(valueOf(rel, "rel-overview", "Completed in the last 30 days")).toBe(1);
    const relB = await render("releases", all, { site: siteB.id, group: otherGroup.id });
    expect(valueOf(relB, "rel-overview", "Past the scheduled end")).toBe(1);
    const pur = await render("purchases", all, { site: siteA.id, group: "" });
    // The trashed order stays out.
    expect(valueOf(pur, "pur-overview", "Waiting for approval")).toBe(1);
    expect(valueOf(pur, "pur-overview", "Ordered")).toBe(1);
    expect(valueOf(pur, "pur-overview", "Past the required date")).toBe(1);
    expect(pur.get("pur-expected")!.find((f) => f.label.startsWith("All "))?.value).toBe(1);
    const ctr = await render("contracts", all, { site: siteA.id, group: "" });
    // C1 open and ending in 5 days; C3 a draft; C5 deleted.
    expect(valueOf(ctr, "ctr-overview", "Open")).toBe(1);
    expect(valueOf(ctr, "ctr-overview", "Expiring in 7 days")).toBe(1);
    expect(valueOf(ctr, "ctr-overview", "Expiring in 30 days")).toBe(1);
    expect(valueOf(ctr, "ctr-overview", "Drafts")).toBe(1);
    expect(ctr.get("ctr-by-type")!.find((f) => f.label === `${MARK} type`)?.value).toBe(1);
    expect(valueOf(await render("contracts", all, { site: siteB.id, group: "" }), "ctr-overview", "Yet to be active")).toBe(1);
    const cmdbA = await render("cmdb", all, { site: siteA.id, group: "" });
    expect(valueOf(cmdbA, "cmdb-overview", "Configuration items")).toBe(1);
    const cmdbB = await render("cmdb", all, { site: siteB.id, group: "" });
    expect(valueOf(cmdbB, "cmdb-overview", "End of life")).toBe(1);
    expect(valueOf(cmdbB, "cmdb-overview", "In service")).toBe(0);
    const sw = await render("software", all, { site: "", group: "" });
    expect(valueOf(sw, "sw-overview", "Licences expiring in 30 days")).toBeGreaterThanOrEqual(1);
    expect(sw.get("sw-by-category")!.find((f) => f.label === `${MARK} category`)?.value).toBe(1);
  });

  it("a group-scoped technician counts only the releases their group may see, and the lists agree", async () => {
    await expectParity(await render("releases", grouped, { site: "", group: "" }), grouped);
    // Their group's release at site A counts; the other group's late release at site B does not.
    expect(valueOf(await render("releases", grouped, { site: siteA.id, group: "" }), "rel-overview", "Open")).toBe(1);
    const late = await render("releases", grouped, { site: siteB.id, group: "" });
    await expectParity(late, grouped);
    expect(valueOf(late, "rel-overview", "Open")).toBe(0);
    expect(valueOf(await render("releases", all, { site: siteB.id, group: "" }), "rel-overview", "Open")).toBe(1);
  });

  it("a person without the module's view right sees no counts", async () => {
    const none: ScopedUser = { id: user.id, grants: [], groupIds: [], siteIds: [] };
    for (const d of ["releases", "purchases", "contracts", "cmdb", "software"] as const) {
      const w = await render(d, none, { site: "", group: "" });
      expect([...w.values()].flat(), d).toHaveLength(0);
    }
  });
});
