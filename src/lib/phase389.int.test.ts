// Phase 389: the drill-down pop-up for problems, changes and releases. For every number on the
// Problems, Changes and Releases dashboards (and the Helpdesk's "Problems and changes" widget) that
// opens one of those lists, the pop-up reads exactly as many records as the number shows, for a
// person who sees every record and one who sees their group's. Pick up and Assign are offered only
// where the person may assign the record, with that list's own fields; nothing else is read.
import { isValidElement } from "react";
import Link from "next/link";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { Bars, Columns, Donut, Share, Tile } from "@/app/(console)/dashboard-charts";
import { widgetNodes } from "@/app/(console)/dashboard-nodes";
import type { CurrentUser } from "@/lib/auth/session";
import { DASHBOARDS, type DashboardKey } from "@/lib/dashboard-layout";
import { DRILL_ROWS, drillRecords } from "@/lib/dashboards/drill";
import { moduleListParams } from "@/lib/dashboards/drill-modules";
import { db } from "@/lib/db";
import type { Grant, Scope } from "@/lib/permissions";

const P = "P389 int ";
const MARK = "@p389.int.test";
const BASE = 9_389_000;

type Found = { href: string; value: number; label: string };

/** Every number that is a link, as the Home page renders the widget. */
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
  if (type === Tile) return void out.push({ href: props.href as string, value: props.value as number, label: props.label as string });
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

const MODULES = ["problems", "changes", "releases"];
const grants = (actions: string[], scope: Scope): Grant[] => MODULES.flatMap((module) => actions.map((action) => ({ module, action, scope })));
const person = (id: string, name: string, g: Grant[], groupIds: string[] = []): CurrentUser => ({ id, email: `${name}${MARK}`, name, userType: "TECHNICIAN", siteId: null, grants: g, groupIds, siteIds: [] });
const people: Record<string, CurrentUser> = {};
let siteId = "";
let group = "";
let otherGroup = "";

async function cleanup() {
  await db.problem.deleteMany({ where: { title: { startsWith: P } } });
  await db.change.deleteMany({ where: { title: { startsWith: P } } });
  await db.release.deleteMany({ where: { title: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  siteId = (await db.site.create({ data: { name: `${P}site` } })).id;
  group = (await db.technicianGroup.create({ data: { name: `${P}desk` } })).id;
  otherGroup = (await db.technicianGroup.create({ data: { name: `${P}other` } })).id;
  const make = async (key: string) => (await db.user.create({ data: { email: `${key}${MARK}`, name: `${P}${key}`, userType: "TECHNICIAN" } })).id;
  people.boss = person(await make("boss"), "boss", grants(["view", "edit", "assign"], "ALL"));
  people.desk = person(await make("desk"), "desk", grants(["view", "edit", "assign"], "GROUP"), [group]);
  people.reader = person(await make("reader"), "reader", grants(["view"], "ALL"));
  await db.technicianGroupMember.create({ data: { groupId: group, userId: people.desk.id } });

  // Problems: in the desk's group, one taken by the desk technician; one in another group; one closed.
  const problems = [
    { name: "desk, unassigned", status: "OPEN", groupId: group },
    { name: "desk, the desk tech's", status: "IN_PROGRESS", groupId: group, technicianId: people.desk.id },
    { name: "elsewhere", status: "OPEN", groupId: otherGroup },
    { name: "closed", status: "CLOSED", groupId: group },
  ] as const;
  for (const [i, p] of problems.entries()) {
    const { name, ...data } = p;
    await db.problem.create({ data: { ...data, siteId, number: BASE + i, title: `${P}${name}` } });
  }

  // Changes: the same, by change owner.
  const workflow = (await db.changeWorkflow.findFirst())!;
  const status = (await db.stageStatus.findFirst({ where: { module: "CHANGE" } }))!;
  const changes = [
    { name: "desk, unassigned", groupId: group },
    { name: "desk, the desk tech's", groupId: group, ownerId: people.desk.id },
    { name: "elsewhere", groupId: otherGroup },
    { name: "completed", groupId: group, completedAt: new Date() },
  ];
  for (const [i, c] of changes.entries()) {
    const { name, ...data } = c;
    await db.change.create({ data: { ...data, workflowId: workflow.id, stage: status.stage, statusId: status.id, siteId, number: BASE + i, title: `${P}${name}` } });
  }

  // Releases: the same, by release engineer.
  const planning = await db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", stage: "planning" }, select: { id: true } });
  const releases = [
    { name: "desk, unassigned", groupId: group },
    { name: "desk, the desk tech's", groupId: group, engineerId: people.desk.id },
    { name: "elsewhere", groupId: otherGroup },
  ];
  for (const [i, r] of releases.entries()) {
    const { name, ...data } = r;
    await db.release.create({ data: { ...data, stage: "planning", statusId: planning.id, siteId, number: BASE + i, title: `${P}${name}` } });
  }
});

afterAll(cleanup);

/** Every number on a dashboard that opens the problems, changes or releases list. */
async function numbers(u: CurrentUser, dashboard: DashboardKey, filter: { siteId: string; groupId: string }, only?: string[]) {
  const nodes = await widgetNodes(u, dashboard, filter);
  const out: Found[] = [];
  for (const w of DASHBOARDS[dashboard].widgets) if (!only || only.includes(w.key)) await walk(nodes(w.key), out);
  return out.filter((f) => moduleListParams(f.href) !== null);
}

describe("Phase 389: the pop-up for problems, changes and releases", () => {
  it("reads only those lists, on this site", () => {
    expect(moduleListParams("/problems?view=open&q=x")).toEqual({ module: "problems", sp: { view: "open", q: "x" } });
    expect(moduleListParams("/releases")).toEqual({ module: "releases", sp: {} });
    for (const bad of ["/problems/12", "/changesx?view=open", "https://evil.example/changes?view=open", "//evil.example/releases", "/projects?view=open", "javascript:alert(1)"]) expect(moduleListParams(bad), bad).toBeNull();
  });

  it("totals every number exactly, for a person who sees every record and one who sees their group's", async () => {
    for (const key of ["boss", "desk"]) {
      const found = [
        ...(await numbers(people[key], "problems", { siteId, groupId: "" })),
        ...(await numbers(people[key], "changes", { siteId, groupId: "" })),
        ...(await numbers(people[key], "releases", { siteId, groupId: "" })),
        ...(await numbers(people[key], "helpdesk", { siteId: "", groupId: "" }, ["itsm"])),
      ];
      for (const m of MODULES) expect(found.some((f) => f.href.startsWith(`/${m}`)), `${key}: a number opens ${m}`).toBe(true);
      expect(found.length, key).toBeGreaterThan(10);
      for (const f of found) {
        const drill = await drillRecords(people[key], f.href);
        expect(drill?.total, `${key}: ${f.label} → ${f.href}`).toBe(f.value);
        expect(drill!.rows.length).toBe(Math.min(f.value, DRILL_ROWS));
      }
    }
  });

  it("offers Pick up and Assign only where the person may assign the record, with the list's own fields", async () => {
    const ours = <T extends { subject: string }>(rows: T[]) => rows.filter((r) => r.subject.startsWith(P));
    const flags = (rows: { subject: string; pickUp: boolean; assign: boolean }[]) => Object.fromEntries(ours(rows).map((r) => [r.subject.slice(P.length), [r.pickUp, r.assign]]));
    const fields = { problems: ["technicianId", "groupId"], changes: ["ownerId", "groupId"], releases: ["managerId", "engineerId"] };
    for (const m of MODULES as (keyof typeof fields)[]) {
      const href = `/${m}?view=open&q=${encodeURIComponent(P.trim())}`;
      const [boss, desk, reader] = await Promise.all([drillRecords(people.boss, href), drillRecords(people.desk, href), drillRecords(people.reader, href)]);
      for (const d of [boss, desk, reader]) expect(d?.module, m).toBe(m);
      // Open ones only: closed and completed ones are left out, as the list's Open view does.
      expect(Object.keys(flags(boss!.rows)).sort(), m).toEqual(["desk, the desk tech's", "desk, unassigned", "elsewhere"]);
      expect(boss!.total, m).toBe(ours(boss!.rows).length);
      expect(flags(boss!.rows), m).toEqual({ "desk, unassigned": [true, true], "desk, the desk tech's": [false, true], elsewhere: [true, true] });
      // The desk technician sees and assigns their group's only.
      expect(flags(desk!.rows), m).toEqual({ "desk, unassigned": [true, true], "desk, the desk tech's": [false, true] });
      // Reading only: nothing to pick up or assign, and no selects.
      expect(ours(reader!.rows).every((r) => !r.pickUp && !r.assign), m).toBe(true);
      expect(reader!.assignFields, m).toEqual([]);
      expect(boss!.assignFields.map((f) => f.name), m).toEqual(fields[m]);
      expect(boss!.assignFields[0].options.map((o) => o.id), m).toContain(people.desk.id);
      // Each row opens its record.
      expect(ours(boss!.rows).every((r) => r.href === `/${m}/${r.number}` && r.ref.endsWith(String(r.number))), m).toBe(true);
    }
  });

  it("reads nothing it should not", async () => {
    const nobody = person(people.reader.id, "nobody", []);
    for (const m of MODULES) {
      expect(await drillRecords(nobody, `/${m}?view=open`), m).toBeNull();
      // The trash is opened as a list, never read in the pop-up.
      expect(await drillRecords(people.boss, `/${m}?view=trash`), m).toBeNull();
    }
    expect(await drillRecords(people.boss, "/projects?view=open")).toBeNull();
    expect(await drillRecords(people.boss, "https://evil.example/problems")).toBeNull();
  });
});
