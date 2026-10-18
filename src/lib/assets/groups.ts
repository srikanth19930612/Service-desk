// Asset groups: named, static sets of assets (members are added and removed by hand). Anyone who
// can edit assets manages groups; adding or removing an asset re-checks the person's edit scope
// for that asset. Counts only include assets the person can see.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";
import { assetWhereFor } from "./scope";
import type { AssetActor } from "./service";

export const MAX_GROUP_ADD = 50;

export class GroupError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const CRITERIA_KEYS = ["productKind", "productTypeId", "productId", "stateId", "siteId", "departmentId", "vendorId"] as const;
export type GroupCriteria = Partial<Record<(typeof CRITERIA_KEYS)[number], string>>;

export const GroupSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(120),
  description: z.string().trim().max(1000).nullish(),
  kind: z.enum(["STATIC", "DYNAMIC"]).default("STATIC"),
  criteria: z.record(z.string(), z.string()).default({}),
});

/** Stored criteria, keeping only known keys with values. */
export function parseCriteria(json: unknown): GroupCriteria {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  const out: GroupCriteria = {};
  for (const k of CRITERIA_KEYS) {
    const v = (json as Record<string, unknown>)[k];
    if (typeof v === "string" && v) out[k] = v.slice(0, 100);
  }
  return out;
}

/** Assets matching a dynamic group's criteria (all of them must hold). */
export function criteriaWhere(c: GroupCriteria): Prisma.AssetWhereInput {
  return {
    AND: [
      c.productKind ? { product: { productType: { kind: c.productKind as "IT" | "NON_IT" | "COMPONENT" } } } : {},
      c.productTypeId ? { product: { productTypeId: c.productTypeId } } : {},
      c.productId ? { productId: c.productId } : {},
      c.stateId ? { stateId: c.stateId } : {},
      c.siteId ? { siteId: c.siteId } : {},
      c.departmentId ? { departmentId: c.departmentId } : {},
      c.vendorId ? { vendorId: c.vendorId } : {},
    ],
  };
}

/** The assets in a group: its members, or everything matching its criteria. */
export function groupWhere(g: { id: string; kind: "STATIC" | "DYNAMIC"; criteria: unknown }): Prisma.AssetWhereInput {
  return g.kind === "DYNAMIC" ? criteriaWhere(parseCriteria(g.criteria)) : { groups: { some: { groupId: g.id } } };
}

const audit = (tx: Prisma.TransactionClient | typeof db, entityType: string, entityId: string, actor: AssetActor, action: string, changes?: Prisma.InputJsonValue) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType, entityId, changes } });

export async function saveGroup(id: string | null, input: z.input<typeof GroupSchema>, actor: AssetActor) {
  const r = GroupSchema.safeParse(input);
  if (!r.success) throw new GroupError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const clash = await db.assetGroup.findUnique({ where: { name: r.data.name }, select: { id: true } });
  if (clash && clash.id !== id) throw new GroupError("Another group has this name.", { name: ["Another group has this name."] });
  const criteria = r.data.kind === "DYNAMIC" ? parseCriteria(r.data.criteria) : {};
  if (r.data.kind === "DYNAMIC" && !Object.keys(criteria).length) throw new GroupError("A dynamic group needs at least one condition.", { criteria: ["Choose at least one condition."] });
  const data = { ...r.data, criteria };
  const g = id ? await db.assetGroup.update({ where: { id }, data }) : await db.assetGroup.create({ data: { ...data, createdById: actor.id } });
  // A group that became dynamic no longer keeps hand-picked members.
  if (data.kind === "DYNAMIC") await db.assetGroupMember.deleteMany({ where: { groupId: g.id } });
  await audit(db, "AssetGroup", g.id, actor, id ? "group.updated" : "group.created", { name: g.name });
  return g;
}

/** Deleting a group leaves its assets alone. */
export async function deleteGroup(id: string, actor: AssetActor) {
  await db.assetGroup.delete({ where: { id } });
  await audit(db, "AssetGroup", id, actor, "group.deleted");
}

/** Adds the assets the person may edit; returns how many were added and skipped. */
export async function addToGroup(user: ScopedUser, groupId: string, rawIds: string[], actor: AssetActor) {
  const scope = assetWhereFor(user, "edit");
  if (!scope) throw new GroupError("You cannot change assets.");
  const group = await db.assetGroup.findUnique({ where: { id: groupId }, select: { id: true, name: true, kind: true } });
  if (!group) throw new GroupError("That group no longer exists.");
  if (group.kind === "DYNAMIC") throw new GroupError("Assets join a dynamic group by matching its conditions, not by hand.");
  const ids = [...new Set(rawIds)].slice(0, MAX_GROUP_ADD);
  const allowed = await db.asset.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } });
  return db.$transaction(async (tx) => {
    const existing = new Set((await tx.assetGroupMember.findMany({ where: { groupId, assetId: { in: allowed.map((a) => a.id) } }, select: { assetId: true } })).map((m) => m.assetId));
    const fresh = allowed.filter((a) => !existing.has(a.id));
    // skipDuplicates covers anyone adding the same asset at the same moment.
    const { count } = await tx.assetGroupMember.createMany({ data: fresh.map((a) => ({ groupId, assetId: a.id })), skipDuplicates: true });
    for (const a of fresh) await audit(tx, "Asset", a.id, actor, "asset.grouped", { title: group.name });
    return { added: count, already: allowed.length - fresh.length, skipped: ids.length - allowed.length };
  });
}

export async function removeFromGroup(user: ScopedUser, groupId: string, assetId: string, actor: AssetActor) {
  const scope = assetWhereFor(user, "edit");
  const asset = scope ? await db.asset.findFirst({ where: { AND: [scope, { id: assetId }] }, select: { id: true } }) : null;
  if (!asset) throw new GroupError("You cannot change this asset.");
  const group = await db.assetGroup.findUnique({ where: { id: groupId }, select: { name: true } });
  const { count } = await db.assetGroupMember.deleteMany({ where: { groupId, assetId } });
  if (count) await audit(db, "Asset", assetId, actor, "asset.ungrouped", { title: group?.name ?? "" });
}

/** Groups with the number of their assets the person can see. */
export async function groupsWithCounts(user: ScopedUser) {
  const scope = assetWhereFor(user, "view");
  const [groups, counts] = await Promise.all([
    db.assetGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, description: true, kind: true, criteria: true } }),
    scope ? db.assetGroupMember.groupBy({ by: ["groupId"], where: { asset: scope }, _count: { _all: true } }) : [],
  ]);
  return Promise.all(
    groups.map(async (g) => ({
      ...g,
      count:
        g.kind === "DYNAMIC"
          ? scope
            ? await db.asset.count({ where: { AND: [scope, groupWhere(g)] } })
            : 0
          : (counts.find((c) => c.groupId === g.id)?._count._all ?? 0),
    })),
  );
}
