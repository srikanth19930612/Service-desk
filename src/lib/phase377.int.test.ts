// Phase 377: the dashboard's drill-down pop-up. For every number on the Helpdesk dashboard that opens
// the requests list, the pop-up reads exactly the requests behind it: its total is the number
// clicked, for a person who sees every request and for one who sees their group's. Pick up and
// Assign are offered only where the person may assign the request; the pop-up reads nothing but
// the requests list.
import { isValidElement } from "react";
import Link from "next/link";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { Bars, Columns, Donut, Share, Tile } from "@/app/(console)/dashboard-charts";
import { widgetNodes } from "@/app/(console)/dashboard-nodes";
import type { CurrentUser } from "@/lib/auth/session";
import { DASHBOARDS } from "@/lib/dashboard-layout";
import { DRILL_ROWS, drillRequests, requestListParams } from "@/lib/dashboards/drill";
import { db } from "@/lib/db";
import type { Grant, Scope } from "@/lib/permissions";

const MARK = "@p377.int.test";
const P = "INTP377 ";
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

const people: Record<string, CurrentUser> = {};
let group = "";

const grants = (actions: string[], scope: Scope): Grant[] => actions.map((action) => ({ module: "requests", action, scope }));
const person = (id: string, name: string, g: Grant[], groupIds: string[] = []): CurrentUser => ({ id, email: `${name}${MARK}`, name, userType: "TECHNICIAN", siteId: null, grants: g, groupIds, siteIds: [] });

async function cleanup() {
  await db.request.deleteMany({ where: { subject: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  group = (await db.technicianGroup.create({ data: { name: `${P}Desk` } })).id;
  const make = async (key: string) => (await db.user.create({ data: { email: `${key}${MARK}`, name: `P377 ${key}`, userType: "TECHNICIAN" } })).id;
  people.boss = person(await make("boss"), "boss", grants(["view", "assign", "edit"], "ALL"));
  people.desk = person(await make("desk"), "desk", grants(["view", "assign", "edit"], "GROUP"), [group]);
  people.reader = person(await make("reader"), "reader", grants(["view"], "ALL"));
  await db.technicianGroupMember.create({ data: { groupId: group, userId: people.desk.id } });
  const requester = people.reader.id;
  const [open, closed] = await Promise.all([db.status.findUniqueOrThrow({ where: { systemKey: "open" } }), db.status.findUniqueOrThrow({ where: { systemKey: "closed" } })]);
  const raise = async (name: string, data: { groupId?: string; technicianId?: string; due?: number; closed?: boolean }) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({
      data: {
        number: Number(nextval),
        subject: `${P}${name}`,
        requesterId: requester,
        createdById: requester,
        statusId: data.closed ? closed.id : open.id,
        groupId: data.groupId ?? null,
        technicianId: data.technicianId ?? null,
        resolutionDueAt: data.due === undefined ? null : new Date(Date.now() + data.due * HOUR),
        ...(data.closed ? { resolvedAt: new Date(), closedAt: new Date() } : {}),
      },
    });
  };
  await raise("desk, unassigned, late", { groupId: group, due: -2 });
  await raise("desk, unassigned", { groupId: group, due: 3 });
  await raise("desk, the desk tech's", { groupId: group, technicianId: people.desk.id, due: 1 });
  await raise("no group, unassigned", { due: -1 });
  await raise("boss's, no group", { technicianId: people.boss.id });
  await raise("closed", { groupId: group, closed: true });
});

afterAll(cleanup);

/** Every number on the Helpdesk dashboard that opens the requests list. */
async function numbers(u: CurrentUser) {
  const nodes = await widgetNodes(u, "helpdesk", { siteId: "", groupId: "" });
  const out: Found[] = [];
  for (const w of DASHBOARDS.helpdesk.widgets) await walk(nodes(w.key), out);
  return out.filter((f) => requestListParams(f.href) !== null);
}

describe("Phase 377: the drill-down pop-up", () => {
  it("reads only the requests list, on this site", () => {
    expect(requestListParams("/requests?view=open&tech=none")).toEqual({ view: "open", tech: "none" });
    expect(requestListParams("/requests?status=a&status=b")).toEqual({ status: ["a", "b"] });
    for (const bad of ["/problems?view=open", "/requests/12", "https://evil.example/requests?view=open", "//evil.example/requests", "javascript:alert(1)"]) expect(requestListParams(bad), bad).toBeNull();
  });

  it("totals every number exactly, for a person who sees every request and one who sees their group's", async () => {
    for (const key of ["boss", "desk"]) {
      const found = await numbers(people[key]);
      expect(found.length, key).toBeGreaterThan(5);
      for (const f of found) {
        const drill = await drillRequests(people[key], f.href);
        expect(drill?.total, `${key}: ${f.label} → ${f.href}`).toBe(f.value);
        expect(drill!.rows.length).toBe(Math.min(f.value, DRILL_ROWS));
      }
    }
  });

  it("offers Pick up and Assign only where the person may assign the request", async () => {
    const href = "/requests?view=open";
    const ours = <T extends { subject: string }>(rows: T[]) => rows.filter((r) => r.subject.startsWith(P));
    const boss = await drillRequests(people.boss, `${href}&q=${encodeURIComponent(P.trim())}`);
    const desk = await drillRequests(people.desk, `${href}&q=${encodeURIComponent(P.trim())}`);
    const reader = await drillRequests(people.reader, `${href}&q=${encodeURIComponent(P.trim())}`);
    for (const d of [boss, desk, reader]) expect(d).not.toBeNull();
    const flags = (rows: { subject: string; pickUp: boolean; assign: boolean }[]) => Object.fromEntries(ours(rows).map((r) => [r.subject.slice(P.length), [r.pickUp, r.assign]]));
    // Every open request is the boss's to assign; only unassigned ones are picked up.
    expect(flags(boss!.rows)).toMatchObject({ "desk, unassigned, late": [true, true], "desk, unassigned": [true, true], "desk, the desk tech's": [false, true], "no group, unassigned": [true, true], "boss's, no group": [false, true] });
    // The desk technician: their group's, unrouted ones, and their own; not the boss's.
    expect(flags(desk!.rows)).toMatchObject({ "desk, unassigned, late": [true, true], "desk, unassigned": [true, true], "desk, the desk tech's": [false, true], "no group, unassigned": [true, true] });
    expect(ours(desk!.rows).map((r) => r.subject)).not.toContain(`${P}boss's, no group`);
    // Reading only: nothing to pick up or assign, and no one to assign to.
    expect(ours(reader!.rows).every((r) => !r.pickUp && !r.assign)).toBe(true);
    expect(reader!.technicians).toEqual([]);
    expect(boss!.technicians.map((t) => t.id)).toContain(people.desk.id);
  });

  it("reads nothing but the requests list", async () => {
    expect(await drillRequests(people.boss, "/problems?view=open")).toBeNull();
    expect(await drillRequests(people.boss, "https://evil.example/requests")).toBeNull();
    const nobody = person(people.reader.id, "nobody", []);
    expect(await drillRequests(nobody, "/requests?view=open")).toBeNull();
  });
});
