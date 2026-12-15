// Phase 374: custom dashboards. Who sees one (owner; every technician when public; the people and
// technician groups it is shared with; no requester), and what it shows: each widget counts with
// the viewer's own scope, exactly as the same widget on the viewer's own built-in dashboard, so a
// dashboard made by someone who sees everything shows a group-scoped viewer only their numbers. A
// widget whose records the viewer may not see shows that, without numbers; widget menus on a
// custom dashboard lead to its editing page.
import { isValidElement } from "react";
import Link from "next/link";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { customNodes, NOT_AVAILABLE } from "@/app/(console)/custom-dashboard-nodes";
import { Bars, Columns, Donut, Share, Tile } from "@/app/(console)/dashboard-charts";
import { widgetNodes } from "@/app/(console)/dashboard-nodes";
import type { CurrentUser } from "@/lib/auth/session";
import { dashboardFor, visibleDashboards } from "@/lib/dashboards/custom";
import { builtInWidgets, customKey, OWNER_OF, parseInstances, type WidgetInstance } from "@/lib/dashboards/instances";
import { db } from "@/lib/db";
import type { Grant, Scope } from "@/lib/permissions";

const MARK = "P374 int";
const BASE = 9_374_000;

type Found = { href: string; value: number; label: string };

/** Every number that is a link, and every link address (for the widget menus). */
async function walk(node: unknown, out: Found[], hrefs: string[] = []): Promise<void> {
  if (node == null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) await walk(n, out, hrefs);
    return;
  }
  if (node instanceof Promise) return walk(await node, out, hrefs);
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
    hrefs.push(String(props.href));
    const aria = String(props["aria-label"] ?? "");
    const m = /: (\d+)$/.exec(aria) ?? /^All (\d+) /.exec(aria);
    if (m) out.push({ href: props.href as string, value: Number(m[1]), label: aria });
    return walk(props.children, out, hrefs);
  }
  if (typeof type === "function") return walk(await (type as (p: unknown) => unknown)(props), out, hrefs);
  return walk(props.children, out, hrefs);
}

/** The text of a rendered tree. */
async function textOf(node: unknown): Promise<string> {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return (await Promise.all(node.map(textOf))).join(" ");
  if (node instanceof Promise) return textOf(await node);
  if (!isValidElement(node)) return "";
  const type = node.type as unknown;
  const props = node.props as Record<string, unknown>;
  if (typeof type === "function") return textOf(await (type as (p: unknown) => unknown)(props));
  return textOf(props.children);
}

const people: Record<string, CurrentUser> = {};
let siteId = "";
let group = { id: "" };
let otherGroup = { id: "" };
const dash: Record<string, string> = {};

const person = (id: string, name: string, grants: Grant[], groupIds: string[] = [], userType: CurrentUser["userType"] = "TECHNICIAN"): CurrentUser => ({
  id,
  email: `${name}@p374.int.test`,
  name,
  userType,
  siteId: null,
  grants,
  groupIds,
  siteIds: [],
});
const grants = (modules: string[], scope: Scope = "ALL"): Grant[] => modules.map((module) => ({ module, action: "view", scope }));

async function cleanUp() {
  await db.dashboard.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.release.deleteMany({ where: { title: { startsWith: MARK } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.site.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@p374.int.test" } } });
}

beforeAll(async () => {
  await cleanUp();
  const make = async (name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => (await db.user.create({ data: { name: `${MARK} ${name}`, email: `${name}@p374.int.test`, userType } })).id;
  group = await db.technicianGroup.create({ data: { name: `${MARK} group` } });
  otherGroup = await db.technicianGroup.create({ data: { name: `${MARK} other group` } });
  siteId = (await db.site.create({ data: { name: `${MARK} site` } })).id;
  people.owner = person(await make("owner"), "owner", grants(["requests", "releases", "contracts"]));
  // Sees only their group's releases, and every request.
  people.viewer = person(await make("viewer"), "viewer", [...grants(["requests", "contracts"]), ...grants(["releases"], "GROUP")], [group.id]);
  // In the group, but may see releases only.
  people.member = person(await make("member"), "member", grants(["releases"]), [group.id]);
  people.stranger = person(await make("stranger"), "stranger", grants(["requests", "releases"]), [otherGroup.id]);
  people.requester = person(await make("requester", "REQUESTER"), "requester", grants(["requests"]), [], "REQUESTER");

  const open = await db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", stage: "planning" }, select: { id: true } });
  await db.release.createMany({
    data: [
      { number: BASE + 1, title: `${MARK} ours`, stage: "planning", statusId: open.id, siteId, groupId: group.id },
      { number: BASE + 2, title: `${MARK} theirs`, stage: "testing", statusId: open.id, siteId, groupId: otherGroup.id },
    ],
  });

  const widgets = parseInstances([{ key: "rel-overview", size: "full" }, { key: "rel-by-stage" }, { key: "unassigned-open" }, { key: "ctr-overview", size: "full" }, { key: "tiles" }]);
  const create = async (name: string, visibility: "PRIVATE" | "PUBLIC" | "SHARED", share: { userId?: string; groupId?: string }[] = []) =>
    (await db.dashboard.create({ data: { name: `${MARK} ${name}`, ownerId: people.owner.id, visibility, widgets, shares: { create: share } } })).id;
  dash.private = await create("private", "PRIVATE");
  dash.public = await create("public", "PUBLIC");
  dash.byName = await create("by name", "SHARED", [{ userId: people.viewer.id }]);
  dash.byGroup = await create("by group", "SHARED", [{ groupId: group.id }]);
  dash.elsewhere = await create("elsewhere", "SHARED", [{ groupId: otherGroup.id }]);
});

afterAll(cleanUp);

const mine = async (u: CurrentUser) => new Set((await visibleDashboards(u)).filter((d) => d.name.startsWith(MARK)).map((d) => d.id));

describe("Phase 374: custom dashboards", () => {
  it("shows each dashboard to its owner, to every technician when public, and to the people and groups it is shared with", async () => {
    expect(await mine(people.owner)).toEqual(new Set(Object.values(dash)));
    expect(await mine(people.viewer)).toEqual(new Set([dash.public, dash.byName, dash.byGroup]));
    expect(await mine(people.member)).toEqual(new Set([dash.public, dash.byGroup]));
    expect(await mine(people.stranger)).toEqual(new Set([dash.public, dash.elsewhere]));
    expect(await mine(people.requester)).toEqual(new Set());
    // A dashboard one may not see reads as one that does not exist.
    expect(await dashboardFor(people.viewer, dash.private)).toBeNull();
    expect(await dashboardFor(people.viewer, dash.elsewhere)).toBeNull();
    expect(await dashboardFor(people.requester, dash.public)).toBeNull();
    expect(await dashboardFor(people.viewer, "cmxxxxxxxxxxxxxxxxxxxxxxx")).toBeNull();
    const seen = await dashboardFor(people.viewer, dash.byGroup);
    expect(seen).toMatchObject({ mine: false, ownerId: people.owner.id });
    expect((await dashboardFor(people.owner, dash.byGroup))?.mine).toBe(true);
  });

  /** Every widget of the dashboard as the person sees it there, and on their own built-in dashboards. */
  async function both(u: CurrentUser, widgets: WidgetInstance[], filter: { siteId: string; groupId: string }) {
    const frame = customKey(dash.public);
    const custom = await customNodes(u, widgets, { ...filter, frame });
    const out: { key: string; custom: Found[]; own: Found[] }[] = [];
    for (const w of widgets) {
      const owner = OWNER_OF.get(w.key)!;
      const builtIn = await widgetNodes(u, owner, { siteId: owner === "helpdesk" || owner === "releases" || owner === "contracts" ? filter.siteId : "", groupId: owner === "contracts" ? "" : filter.groupId });
      const a: Found[] = [];
      const b: Found[] = [];
      await walk(custom(w), a);
      await walk(builtIn(w.key), b);
      out.push({ key: w.key, custom: a, own: b });
    }
    return out;
  }

  it("counts every widget with the viewer's scope, as on their own dashboards, not the owner's", async () => {
    const d = (await dashboardFor(people.viewer, dash.public))!;
    const list = builtInWidgets(d.widgets);
    for (const filter of [{ siteId: "", groupId: "" }, { siteId, groupId: "" }, { siteId, groupId: group.id }]) {
      for (const r of await both(people.viewer, list, filter)) {
        expect(r.custom, `${r.key} ${JSON.stringify(filter)}`).toEqual(r.own);
      }
    }
    const open = async (u: CurrentUser) => {
      const found: Found[] = [];
      const nodes = await customNodes(u, d.widgets, { siteId, groupId: "", frame: customKey(dash.public) });
      await walk(nodes(builtInWidgets(d.widgets).find((w) => w.key === "rel-overview")!), found);
      return found.find((f) => f.label === "Open")?.value;
    };
    // At the test's own site: the owner sees both open releases; the group-scoped viewer only theirs.
    expect(await open(people.owner)).toBe(2);
    expect(await open(people.viewer)).toBe(1);
  });

  it("shows a widget whose records the viewer may not see as not available, without numbers", async () => {
    const d = (await dashboardFor(people.member, dash.byGroup))!;
    const nodes = await customNodes(people.member, d.widgets, { siteId: "", groupId: "", frame: customKey(d.id) });
    for (const key of ["unassigned-open", "tiles", "ctr-overview"]) {
      const node = nodes(builtInWidgets(d.widgets).find((w) => w.key === key)!);
      const found: Found[] = [];
      await walk(node, found);
      expect(found, key).toHaveLength(0);
      expect(await textOf(node), key).toContain(NOT_AVAILABLE);
    }
    const found: Found[] = [];
    await walk(nodes(builtInWidgets(d.widgets).find((w) => w.key === "rel-overview")!), found);
    expect(found.length).toBeGreaterThan(0);
  });

  it("points the widget menus of a custom dashboard to its editing page", async () => {
    const d = (await dashboardFor(people.owner, dash.public))!;
    const nodes = await customNodes(people.owner, d.widgets, { siteId: "", groupId: "", frame: customKey(d.id) });
    for (const w of builtInWidgets(d.widgets)) {
      const hrefs: string[] = [];
      await walk(nodes(w), [], hrefs);
      if (w.key === "tiles" || w.key.endsWith("overview")) continue; // counters have no frame
      expect(hrefs, w.key).toContain(`/dashboard/custom/${d.id}`);
      expect(hrefs.some((h) => h.includes("arrange=1") || h.startsWith("/dashboard/customise")), w.key).toBe(false);
    }
  });
});
