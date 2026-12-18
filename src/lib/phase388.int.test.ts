// Phase 388: columns, lines, areas and tables on custom dashboards. A widget drawn another way must
// open exactly the records its own chart opens: every widget that offers the switch is rendered as
// Home renders it with each chart it offers, and the linked numbers are compared. Lines and areas
// are offered on counts per day only.
import { isValidElement } from "react";
import Link from "next/link";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { Bars, Columns, Donut, Lines, Share, Tile } from "@/app/(console)/dashboard-charts";
import { widgetNodes } from "@/app/(console)/dashboard-nodes";
import type { CurrentUser } from "@/lib/auth/session";
import type { WidgetKey } from "@/lib/dashboard-layout";
import { OWNER_OF } from "@/lib/dashboards/instances";
import { CHART_DEFAULT, chartOptions, SERIES_CHARTS, type ChartKind } from "@/lib/dashboards/look";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";

const P = "P388 int ";
const MARK = "@p388.int.test";
const BASE = 9_388_000;

type Found = { href: string; value: number };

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
  if (type === Tile) return void out.push({ href: props.href as string, value: props.value as number });
  if (type === Share) {
    out.push({ href: props.partHref as string, value: props.part as number });
    out.push({ href: props.wholeHref as string, value: props.whole as number });
    return;
  }
  if (type === Donut || type === Bars || type === Columns) {
    const href = props.href as ((k: string) => string) | undefined;
    for (const r of props.rows as { key: string; value: number }[]) if (href && r.key !== "other") out.push({ href: href(r.key), value: r.value });
    return;
  }
  if (type === Lines) {
    const href = props.href as ((s: string, d: string) => string) | undefined;
    const days = props.days as { toISODate(): string }[];
    for (const s of props.series as { key: string; values: number[] }[]) s.values.forEach((v, i) => href && out.push({ href: href(s.key, days[i].toISODate()), value: v }));
    return;
  }
  if (type === Link) {
    // A table's cell is named "<name>: <count>" or "<day>: <count> <series>".
    const m = /: (\d+)(?: [a-z ]+)?$/.exec(String(props["aria-label"] ?? ""));
    if (m) out.push({ href: props.href as string, value: Number(m[1]) });
    return;
  }
  if (typeof type === "function") return walk(await (type as (p: unknown) => unknown)(props), out);
  return walk(props.children, out);
}

const MODULES = ["requests", "problems", "changes", "assets", "projects", "releases", "purchases", "contracts", "cmdb", "software"];
let user: CurrentUser;
let siteId = "";
let groupId = "";

async function cleanup() {
  await db.request.deleteMany({ where: { subject: { startsWith: P } } });
  await db.release.deleteMany({ where: { title: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  siteId = (await db.site.create({ data: { name: `${P}site` } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}group` } })).id;
  const id = (await db.user.create({ data: { email: `boss${MARK}`, name: `${P}boss`, userType: "TECHNICIAN" } })).id;
  const grants: Grant[] = MODULES.map((module) => ({ module, action: "view", scope: "ALL" }));
  user = { id, email: `boss${MARK}`, name: `${P}boss`, userType: "TECHNICIAN", siteId: null, grants, groupIds: [], siteIds: [] };

  const [open, closed] = await Promise.all([db.status.findUniqueOrThrow({ where: { systemKey: "open" } }), db.status.findUniqueOrThrow({ where: { systemKey: "closed" } })]);
  for (const [i, done] of [false, false, true].entries()) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({
      data: {
        number: Number(nextval),
        subject: `${P}${i}`,
        requesterId: id,
        createdById: id,
        statusId: done ? closed.id : open.id,
        siteId,
        groupId,
        ...(done ? { resolvedAt: new Date(), closedAt: new Date() } : {}),
      },
    });
  }
  const planning = await db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", stage: "planning" }, select: { id: true } });
  await db.release.createMany({
    data: [
      { number: BASE + 1, title: `${P}a`, stage: "planning", statusId: planning.id, siteId, groupId },
      { number: BASE + 2, title: `${P}b`, stage: "planning", statusId: planning.id, siteId, groupId },
      { number: BASE + 3, title: `${P}c`, stage: "testing", statusId: planning.id, siteId, groupId },
    ],
  });
});

afterAll(cleanup);

/** The linked numbers of one widget drawn as `chart`, at the test's site and group. */
async function linked(key: WidgetKey, chart?: ChartKind): Promise<Found[]> {
  const nodes = await widgetNodes(user, OWNER_OF.get(key)!, { siteId, groupId, chart });
  const out: Found[] = [];
  await walk(nodes(key), out);
  return out;
}

/** The numbers above zero, as "address | count", sorted: what the widget lets you open. */
const opened = (list: Found[]) => list.filter((f) => f.value > 0).map((f) => `${f.href} | ${f.value}`).sort();

describe("Phase 388: more charts on custom dashboards", () => {
  it("offers lines and areas on counts per day only, and every partition the four category charts", () => {
    for (const k of Object.keys(CHART_DEFAULT)) expect(chartOptions(k)!.options, k).toEqual(["donut", "bars", "columns", "table"]);
    for (const [k, options] of Object.entries(SERIES_CHARTS)) {
      expect(chartOptions(k)!.own, k).toBe(options![0]);
      expect(options, k).toContain("table");
    }
    for (const k of ["tiles", "sla-violated", "unassigned-open", "chg-approval-by-type", "prb-overview"]) expect(chartOptions(k), k).toBeNull();
  });

  it("opens the same records from every chart of a count by category", async () => {
    for (const key of Object.keys(CHART_DEFAULT) as WidgetKey[]) {
      // Bars list every part; the donut folds parts past the seventh into "Other", which opens nothing.
      const bars = opened(await linked(key, "bars"));
      for (const chart of ["columns", "table"] as const) expect(opened(await linked(key, chart)), `${key} as ${chart}`).toEqual(bars);
      const donut = opened(await linked(key, "donut"));
      for (const d of donut) expect(bars, `${key} as donut`).toContain(d);
    }
  });

  it("opens the same records from every chart of a count per day", async () => {
    for (const [key, options] of Object.entries(SERIES_CHARTS) as [WidgetKey, ChartKind[]][]) {
      const own = opened(await linked(key));
      for (const chart of options) expect(opened(await linked(key, chart)), `${key} as ${chart}`).toEqual(own);
    }
  });

  it("counts the test's records in the new charts", async () => {
    // Two releases in planning and one in testing, at the test's site and group.
    const stages = await linked("rel-by-stage", "table");
    expect(stages.map((f) => f.value).sort()).toEqual([1, 2]);
    // Three requests raised today, one of them completed today.
    const received = (await linked("received", "table")).reduce((a, f) => a + f.value, 0);
    const completed = (await linked("completed", "area")).reduce((a, f) => a + f.value, 0);
    expect(received).toBe(3);
    expect(completed).toBe(1);
  });
});
