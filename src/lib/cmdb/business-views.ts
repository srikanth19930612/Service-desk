// Business views (CMDB > Business views): saved diagrams of the CIs around a base CI.
// Everything here goes through the person's CMDB access: a view is listed only to people
// who can see its base CI, and only CIs they can see are drawn or counted.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { changeWhereFor } from "@/lib/changes/scope";
import { contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { problemWhereFor } from "@/lib/problems/scope";
import { releaseWhereFor } from "@/lib/releases/scope";
import { requestWhereFor } from "@/lib/requests/scope";
import type { ScopedUser } from "@/lib/requests/scope";
import { MAX_CI_EDGES, mergeLayout, readPositions, visibleGraph, type Point, type ViewEdge, type ViewLayout } from "./business-view-graph";
import { ciWhereFor, CmdbError, type CmdbActor } from "./service";

/**
 * A CI as a view draws it; `relationships` counts those to CIs the viewer can see, and
 * `editable` says whether the viewer may add relationships to it.
 */
export type ViewCi = { id: string; name: string; type: string; state: string; stateColor: string | null; endOfLife: boolean; relationships: number; editable: boolean };

/** Views of base CIs the person can see. */
export function businessViewWhereFor(user: ScopedUser): Prisma.BusinessViewWhereInput | null {
  const scope = ciWhereFor(user, "view");
  return scope ? { baseCi: scope } : null;
}

/** Making, arranging and deleting views: anyone who may change CIs. */
export function canManageViews(user: ScopedUser) {
  return scopeFor(user.grants, "assets", "edit") !== null;
}

export const BusinessViewSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(120, { error: "Keep the name under 120 characters." }),
  description: z.string().trim().max(2000, { error: "Keep the description under 2000 characters." }).nullish(),
});
export type BusinessViewInput = z.input<typeof BusinessViewSchema>;

function parse(input: unknown) {
  const r = BusinessViewSchema.safeParse(input);
  if (!r.success) throw new CmdbError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return { name: r.data.name, description: r.data.description || null };
}

async function nameTaken(tx: Prisma.TransactionClient, name: string, exceptId?: string) {
  const other = await tx.businessView.findFirst({ where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, select: { id: true } });
  if (other) throw new CmdbError("Check the highlighted fields.", { name: ["Another business view has this name."] });
}

async function audit(tx: Prisma.TransactionClient, id: string, actor: CmdbActor, action: string, changes?: object) {
  await tx.auditLog.create({
    data: { actorId: actor.id, actorType: actor.type, action, entityType: "BusinessView", entityId: id, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined },
  });
}

/** A new view of `baseCiId`, which `user` must be able to see; it starts with the base CI's relationships shown. */
export async function createBusinessView(user: ScopedUser, baseCiId: string, input: BusinessViewInput, actor: CmdbActor) {
  const data = parse(input);
  const scope = ciWhereFor(user, "view");
  if (!baseCiId) throw new CmdbError("Check the highlighted fields.", { baseCiId: ["Choose the base CI."] });
  return db.$transaction(async (tx) => {
    const base = scope ? await tx.ci.findFirst({ where: { AND: [scope, { id: baseCiId }] }, select: { id: true, name: true } }) : null;
    if (!base) throw new CmdbError("Check the highlighted fields.", { baseCiId: ["Choose a CI you can see."] });
    await nameTaken(tx, data.name);
    const view = await tx.businessView.create({ data: { ...data, baseCiId, expanded: [baseCiId], createdById: actor.id, updatedById: actor.id } });
    await audit(tx, view.id, actor, "businessView.created", { detail: `Base CI ${base.name}` });
    return view;
  });
}

/** Renames a view or changes its description. */
export async function updateBusinessView(id: string, input: BusinessViewInput, actor: CmdbActor) {
  const data = parse(input);
  return db.$transaction(async (tx) => {
    const current = await tx.businessView.findUnique({ where: { id } });
    if (!current) throw new CmdbError("That business view no longer exists.");
    await nameTaken(tx, data.name, id);
    const changes = [
      ...(current.name !== data.name ? [{ field: "name", label: "Name", from: current.name, to: data.name }] : []),
      ...((current.description ?? null) !== data.description ? [{ field: "description", label: "Description", from: current.description, to: data.description }] : []),
    ];
    if (!changes.length) return current;
    const view = await tx.businessView.update({ where: { id }, data: { ...data, updatedById: actor.id } });
    await audit(tx, id, actor, "businessView.updated", { changes });
    return view;
  });
}

const LayoutSchema = z.object({
  layout: z.enum(["FREE", "LEFT_RIGHT", "TOP_DOWN"]),
  expanded: z.array(z.string().min(1).max(64)).max(1000),
  positions: z.record(z.string().min(1).max(64), z.object({ x: z.number(), y: z.number() })),
  /** The CIs the saver was shown; entries for any other CI are kept as saved. */
  shown: z.array(z.string().min(1).max(64)).max(1000),
});
export type LayoutInput = z.input<typeof LayoutSchema>;

/**
 * Saves the arrangement: layout, expanded CIs and places, merged with what the saver could
 * not see. `shown` comes from the browser, so only the CIs in it that the saver can see count.
 */
export async function saveBusinessViewLayout(user: ScopedUser, id: string, input: LayoutInput, actor: CmdbActor) {
  const r = LayoutSchema.safeParse(input);
  if (!r.success || Object.keys(r.data.positions).length > 1000) throw new CmdbError("The diagram could not be saved. Reload the page and try again.");
  const posted = r.data;
  const scope = ciWhereFor(user, "view");
  if (!scope) throw new CmdbError("You cannot see the CMDB.");
  return db.$transaction(async (tx) => {
    const current = await tx.businessView.findUnique({ where: { id } });
    if (!current) throw new CmdbError("That business view no longer exists.");
    const shown = (await tx.ci.findMany({ where: { AND: [scope, { id: { in: posted.shown } }] }, select: { id: true } })).map((c) => c.id);
    const merged = mergeLayout({ expanded: current.expanded, positions: readPositions(current.positions) }, { expanded: posted.expanded, positions: readPositions(posted.positions) }, shown);
    // The base CI's relationships stay shown; collapsing it would leave an empty view.
    const expanded = merged.expanded.includes(current.baseCiId) ? merged.expanded : [current.baseCiId, ...merged.expanded];
    const view = await tx.businessView.update({
      where: { id },
      data: { layout: posted.layout as ViewLayout, expanded: expanded.slice(0, 1000), positions: merged.positions as Prisma.InputJsonValue, updatedById: actor.id },
    });
    await audit(tx, id, actor, "businessView.arranged");
    return view;
  });
}

export async function deleteBusinessView(id: string, actor: CmdbActor) {
  await db.$transaction(async (tx) => {
    const view = await tx.businessView.findUnique({ where: { id }, select: { name: true } });
    if (!view) throw new CmdbError("That business view is already gone.");
    await tx.businessView.delete({ where: { id } });
    await audit(tx, id, actor, "businessView.deleted", { detail: view.name });
  });
}

// Reading ---------------------------------------------------------------------------

/** The relationships of each CI in `ciIds` with CIs in `scope`, at most MAX_CI_EDGES each. */
export async function edgesFor(scope: Prisma.CiWhereInput, ciIds: string[]): Promise<Map<string, ViewEdge[]>> {
  const out = new Map<string, ViewEdge[]>();
  // A few at a time: one CI with thousands of relationships must not crowd out the others.
  for (let i = 0; i < ciIds.length; i += 8) {
    const chunk = ciIds.slice(i, i + 8);
    const found = await Promise.all(
      chunk.map((id) =>
        db.ciRelationship.findMany({
          where: { OR: [{ fromId: id }, { toId: id }], from: scope, to: scope },
          select: { id: true, fromId: true, toId: true, type: { select: { name: true, inverseName: true } } },
          orderBy: [{ type: { name: "asc" } }, { createdAt: "asc" }, { id: "asc" }],
          take: MAX_CI_EDGES,
        }),
      ),
    );
    chunk.forEach((id, n) => out.set(id, found[n].map((r) => ({ id: r.id, fromId: r.fromId, toId: r.toId, label: r.type.name, inverse: r.type.inverseName }))));
  }
  return out;
}

/** The CIs as the view draws them (only those in `scope`); `editScope` is what the viewer may change. */
export async function viewCis(scope: Prisma.CiWhereInput, ciIds: string[], editScope: Prisma.CiWhereInput | null = null): Promise<ViewCi[]> {
  if (!ciIds.length) return [];
  const editable = new Set(editScope ? (await db.ci.findMany({ where: { AND: [editScope, { id: { in: ciIds } }] }, select: { id: true } })).map((c) => c.id) : []);
  const rows = await db.ci.findMany({
    where: { AND: [scope, { id: { in: ciIds } }] },
    select: {
      id: true,
      name: true,
      ciType: { select: { name: true } },
      state: { select: { name: true, color: true, type: true } },
      _count: { select: { outgoing: { where: { to: scope } }, incoming: { where: { from: scope } } } },
    },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    type: c.ciType.name,
    state: c.state.name,
    stateColor: c.state.color,
    endOfLife: c.state.type === "END_OF_LIFE",
    relationships: c._count.outgoing + c._count.incoming,
    editable: editable.has(c.id) && c.state.type !== "END_OF_LIFE",
  }));
}

/**
 * What `user` sees of a view: the CIs reachable from the base through expanded CIs, the
 * relationships of the expanded ones, and each CI drawn. Loaded level by level, each level
 * limited to the person's CMDB access, so a CI they cannot see never links two they can.
 */
export async function viewGraphFor(user: ScopedUser, view: { baseCiId: string; expanded: string[] }) {
  const scope = ciWhereFor(user, "view");
  if (!scope) throw new CmdbError("You cannot see the CMDB.");
  const { graph, adjacency } = await viewGraphIn(scope, view);
  const cis = await viewCis(scope, graph.nodes, ciWhereFor(user, "edit"));
  return { graph, adjacency, cis };
}

/**
 * The view's graph through the CIs in `scope`: a person's access, or every CI in the CMDB
 * (`{ isDeleted: false }`) when a baseline captures the view.
 */
export async function viewGraphIn(scope: Prisma.CiWhereInput, view: { baseCiId: string; expanded: string[] }) {
  const open = new Set(view.expanded);
  const adjacency = new Map<string, ViewEdge[]>();
  for (let round = 0; round < 100; round++) {
    const g = visibleGraph(view.baseCiId, open, (id) => adjacency.get(id));
    const missing = g.nodes.filter((id) => open.has(id) && !adjacency.has(id));
    if (!missing.length) break;
    const loaded = await edgesFor(scope, missing);
    for (const id of missing) adjacency.set(id, loaded.get(id) ?? []);
  }
  return { graph: visibleGraph(view.baseCiId, open, (id) => adjacency.get(id)), adjacency };
}

export type AssociationCount = { open: number; total: number } | null;
export type ViewAssociations = Record<"requests" | "problems" | "changes" | "releases" | "contracts", AssociationCount>;

/**
 * Records linked to the view's CIs, each counted once: open / all. Requests and contracts
 * link to assets, so they come through the CIs' assets. A module the person cannot see is null.
 */
export async function viewAssociations(user: ScopedUser, ciIds: string[], now = new Date()): Promise<ViewAssociations> {
  const ids = { in: ciIds };
  const viaAsset = { some: { asset: { ci: { id: ids } } } };
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const pair = async <W>(scope: W | null, linked: W, open: W, count: (where: { AND: W[] }) => Promise<number>): Promise<AssociationCount> => {
    if (!scope) return null;
    const [o, t] = await Promise.all([count({ AND: [scope, linked, open] }), count({ AND: [scope, linked] })]);
    return { open: o, total: t };
  };
  const [requests, problems, changes, releases, contracts] = await Promise.all([
    pair<Prisma.RequestWhereInput>(requestWhereFor(user, "view"), { isDeleted: false, assetLinks: viaAsset }, { status: { statusType: "IN_PROGRESS" } }, (where) => db.request.count({ where })),
    pair<Prisma.ProblemWhereInput>(problemWhereFor(user, "view"), { isDeleted: false, ciLinks: { some: { ciId: ids } } }, { status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } }, (where) => db.problem.count({ where })),
    pair<Prisma.ChangeWhereInput>(changeWhereFor(user, "view"), { isDeleted: false, ciLinks: { some: { ciId: ids } } }, { completedAt: null }, (where) => db.change.count({ where })),
    pair<Prisma.ReleaseWhereInput>(releaseWhereFor(user, "view"), { isDeleted: false, ciLinks: { some: { ciId: ids } } }, { completedAt: null }, (where) => db.release.count({ where })),
    pair<Prisma.ContractWhereInput>(contractWhereFor(user, "view"), { isDeleted: false, assets: viaAsset }, { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: today } }] }, (where) => db.contract.count({ where })),
  ]);
  return { requests, problems, changes, releases, contracts };
}

/** CI types in the view with how many CIs of each, most first. */
export function ciDistribution(cis: { type: string }[]) {
  const counts = new Map<string, number>();
  for (const c of cis) counts.set(c.type, (counts.get(c.type) ?? 0) + 1);
  return [...counts.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

export function savedPositions(view: { positions: unknown }): Record<string, Point> {
  return readPositions(view.positions);
}
