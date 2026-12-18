// Phase 389: the drill-down pop-up for problems, changes and releases. A number on a dashboard that
// opens one of these lists now opens the pop-up too: the first of exactly the records the list
// shows, read with the list page's own rules (a custom view's conditions, or the list's view; its
// search and person filter; the person's view scope; the trash left out), so the pop-up's total is
// the list's total and the number clicked. Pick up and Assign are offered where the person may
// assign the record, and go through the list's own bulk action. Server only.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { changeViewOrder, changeViewWhere, CHANGE_SORTS, changePersonWhere, isChangeView } from "@/lib/changes/list";
import { changeWhereFor } from "@/lib/changes/scope";
import { isChangeComputedSort } from "@/lib/changes/sort";
import { maintenanceChangeIds } from "@/lib/changes/sort-ids";
import { customViewState } from "@/lib/custom-view-page";
import { db } from "@/lib/db";
import { orderFor, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { scopeFor } from "@/lib/permissions";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { isProblemView, PROBLEM_SORTS, problemPersonWhere, problemViewOrder, problemViewWhere } from "@/lib/problems/list";
import { problemWhereFor } from "@/lib/problems/scope";
import { isProblemComputedSort } from "@/lib/problems/sort";
import { trailingRecordNumber } from "@/lib/record-number";
import { isReleaseView, RELEASE_SORTS, releasePersonWhere, releaseViewOrder, releaseViewWhere } from "@/lib/releases/list";
import { releaseWhereFor } from "@/lib/releases/scope";
import { isReleaseComputedSort } from "@/lib/releases/sort";
import type { ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";

/** The lists besides requests whose numbers open the pop-up. */
export type DrillModule = "problems" | "changes" | "releases";
export const DRILL_MODULES: readonly DrillModule[] = ["problems", "changes", "releases"];

type Params = Record<string, string | string[]>;
type Person = { id: string; name: string };
type Found = {
  id: string;
  number: number;
  title: string;
  status: string;
  who: string | null;
  group: string | null;
  due: Date | null;
  /** Whether the record has the person Pick up would set (technician, change owner, release engineer). */
  taken: boolean;
};
/** One select of the pop-up's Assign: the bulk action's field, its label and its choices. */
export type AssignField = { name: string; label: string; options: Person[] };

/** The list's address split into its module and search parameters, or null when it is none of these lists. */
export function moduleListParams(href: string): { module: DrillModule; sp: Params } | null {
  let url: URL;
  try {
    url = new URL(href, "http://x.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "http://x.invalid") return null;
  const found = DRILL_MODULES.find((m) => url.pathname === `/${m}`);
  if (!found) return null;
  const sp: Params = {};
  for (const key of new Set(url.searchParams.keys())) {
    const all = url.searchParams.getAll(key);
    sp[key] = all.length === 1 ? all[0] : all;
  }
  return { module: found, sp };
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const personOf = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : null);
const technicians = () => db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
const groups = () => db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });

/** What one list contributes: its records for the address, and who may assign which of them. */
type Reading = {
  total: number;
  found: Found[];
  assignable: Set<string>;
  prefix: string;
  assign: () => Promise<AssignField[]>;
  labels: { one: string; many: string; who: string; due: string };
};

async function readProblems(user: ScopedUser & { id: string }, sp: Params, now: Date, take: number): Promise<Reading | null> {
  const scope = problemWhereFor(user, "view");
  if (!scope) return null;
  // As src/app/(console)/problems/page.tsx reads its address.
  const cvs = await customViewState("problems", user.id, sp, now);
  const view = cvs.active ? "all" : isProblemView(sp.view) ? sp.view : "open";
  if (view === "trash") return null;
  const q = text(sp.q);
  const num = trailingRecordNumber(q);
  const person = personOf(sp.person);
  const where: Prisma.ProblemWhereInput = {
    AND: [
      scope,
      cvs.active ? (cvs.where as Prisma.ProblemWhereInput) : problemViewWhere(view, { userId: user.id }),
      q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] } : {},
      ...(person ? [problemPersonWhere(person)] : []),
    ],
  };
  const own = sortKeyOf(PROBLEM_SORTS, sp.sort);
  const orderBy = (own && !isProblemComputedSort(own) ? orderFor(PROBLEM_SORTS[own], sortDirOf(sp.dir) ?? "desc") : problemViewOrder()) as Prisma.ProblemOrderByWithRelationInput[];
  const [total, rows, settings] = await Promise.all([
    db.problem.count({ where }),
    db.problem.findMany({ where, orderBy, take, select: { id: true, number: true, title: true, status: true, dueAt: true, technicianId: true, technician: { select: { name: true } }, group: { select: { name: true } } } }),
    getSetting("itsm"),
  ]);
  // Like the list's Pick up and Assign: the edit scope and the assign permission.
  const editScope = scopeFor(user.grants, "problems", "assign") !== null ? problemWhereFor(user, "edit") : null;
  const assignable = editScope && rows.length ? new Set((await db.problem.findMany({ where: { AND: [editScope, { id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)) : new Set<string>();
  return {
    total,
    found: rows.map((r) => ({ id: r.id, number: r.number, title: r.title, status: PROBLEM_STATUS_LABEL[r.status].label, who: r.technician?.name ?? null, group: r.group?.name ?? null, due: r.dueAt, taken: Boolean(r.technicianId) })),
    assignable,
    prefix: settings.problemPrefix,
    assign: async () => {
      const [t, g] = await Promise.all([technicians(), groups()]);
      return [
        { name: "technicianId", label: "Technician", options: t },
        { name: "groupId", label: "Group", options: g },
      ];
    },
    labels: { one: "problem", many: "problems", who: "Technician", due: "Due by" },
  };
}

async function readChanges(user: ScopedUser & { id: string }, sp: Params, now: Date, take: number): Promise<Reading | null> {
  const scope = changeWhereFor(user, "view");
  if (!scope) return null;
  // As src/app/(console)/changes/page.tsx reads its address.
  const cvs = await customViewState("changes", user.id, sp, now);
  const view = cvs.active ? "all" : isChangeView(sp.view) ? sp.view : "open";
  if (view === "trash") return null;
  const q = text(sp.q);
  const num = trailingRecordNumber(q);
  const person = personOf(sp.person);
  const where: Prisma.ChangeWhereInput = {
    AND: [
      scope,
      cvs.active ? (cvs.where as Prisma.ChangeWhereInput) : changeViewWhere(view, { userId: user.id, now, maintenanceIds: view === "maintenance" ? await maintenanceChangeIds() : [] }),
      q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] } : {},
      ...(person ? [changePersonWhere(person)] : []),
    ],
  };
  const own = sortKeyOf(CHANGE_SORTS, sp.sort);
  const orderBy = (own && !isChangeComputedSort(own) ? orderFor(CHANGE_SORTS[own], sortDirOf(sp.dir) ?? "desc") : changeViewOrder(view)) as Prisma.ChangeOrderByWithRelationInput[];
  const [total, rows, settings] = await Promise.all([
    db.change.count({ where }),
    db.change.findMany({ where, orderBy, take, select: { id: true, number: true, title: true, scheduledEnd: true, ownerId: true, status: { select: { name: true } }, owner: { select: { name: true } }, group: { select: { name: true } } } }),
    getSetting("itsm"),
  ]);
  const editScope = scopeFor(user.grants, "changes", "assign") !== null ? changeWhereFor(user, "edit") : null;
  const assignable = editScope && rows.length ? new Set((await db.change.findMany({ where: { AND: [editScope, { id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)) : new Set<string>();
  return {
    total,
    found: rows.map((r) => ({ id: r.id, number: r.number, title: r.title, status: r.status.name, who: r.owner?.name ?? null, group: r.group?.name ?? null, due: r.scheduledEnd, taken: Boolean(r.ownerId) })),
    assignable,
    prefix: settings.changePrefix,
    assign: async () => {
      const [t, g] = await Promise.all([technicians(), groups()]);
      return [
        { name: "ownerId", label: "Change owner", options: t },
        { name: "groupId", label: "Group", options: g },
      ];
    },
    labels: { one: "change", many: "changes", who: "Change owner", due: "Scheduled end" },
  };
}

async function readReleases(user: ScopedUser & { id: string }, sp: Params, now: Date, take: number): Promise<Reading | null> {
  const scope = releaseWhereFor(user, "view");
  if (!scope) return null;
  // As src/app/(console)/releases/page.tsx reads its address.
  const cvs = await customViewState("releases", user.id, sp, now);
  const view = cvs.active ? "all" : isReleaseView(sp.view) ? sp.view : "open";
  if (view === "trash") return null;
  const q = text(sp.q);
  const num = trailingRecordNumber(q);
  const person = personOf(sp.person);
  const where: Prisma.ReleaseWhereInput = {
    AND: [
      scope,
      cvs.active ? (cvs.where as Prisma.ReleaseWhereInput) : releaseViewWhere(view, { userId: user.id }),
      q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] } : {},
      ...(person ? [releasePersonWhere(person)] : []),
    ],
  };
  const own = sortKeyOf(RELEASE_SORTS, sp.sort);
  const orderBy = (own && !isReleaseComputedSort(own) ? orderFor(RELEASE_SORTS[own], sortDirOf(sp.dir) ?? "desc") : releaseViewOrder(view)) as Prisma.ReleaseOrderByWithRelationInput[];
  const [total, rows, settings] = await Promise.all([
    db.release.count({ where }),
    db.release.findMany({ where, orderBy, take, select: { id: true, number: true, title: true, scheduledEnd: true, engineerId: true, status: { select: { name: true } }, engineer: { select: { name: true } }, group: { select: { name: true } } } }),
    getSetting("itsm"),
  ]);
  const editScope = scopeFor(user.grants, "releases", "assign") !== null ? releaseWhereFor(user, "edit") : null;
  const assignable = editScope && rows.length ? new Set((await db.release.findMany({ where: { AND: [editScope, { id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)) : new Set<string>();
  return {
    total,
    found: rows.map((r) => ({ id: r.id, number: r.number, title: r.title, status: r.status.name, who: r.engineer?.name ?? null, group: r.group?.name ?? null, due: r.scheduledEnd, taken: Boolean(r.engineerId) })),
    assignable,
    prefix: settings.releasePrefix,
    // The list's Assign sets the release manager and the release engineer.
    assign: async () => {
      const t = await technicians();
      return [
        { name: "managerId", label: "Release manager", options: t },
        { name: "engineerId", label: "Release engineer", options: t },
      ];
    },
    labels: { one: "release", many: "releases", who: "Release engineer", due: "Scheduled end" },
  };
}

export const MODULE_READERS: Record<DrillModule, (user: ScopedUser & { id: string }, sp: Params, now: Date, take: number) => Promise<Reading | null>> = {
  problems: readProblems,
  changes: readChanges,
  releases: readReleases,
};
