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

export const GroupSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(120),
  description: z.string().trim().max(1000).nullish(),
});

const audit = (tx: Prisma.TransactionClient | typeof db, entityType: string, entityId: string, actor: AssetActor, action: string, changes?: Prisma.InputJsonValue) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType, entityId, changes } });

export async function saveGroup(id: string | null, input: z.input<typeof GroupSchema>, actor: AssetActor) {
  const r = GroupSchema.safeParse(input);
  if (!r.success) throw new GroupError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const clash = await db.assetGroup.findUnique({ where: { name: r.data.name }, select: { id: true } });
  if (clash && clash.id !== id) throw new GroupError("Another group has this name.", { name: ["Another group has this name."] });
  const g = id ? await db.assetGroup.update({ where: { id }, data: r.data }) : await db.assetGroup.create({ data: { ...r.data, createdById: actor.id } });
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
  const group = await db.assetGroup.findUnique({ where: { id: groupId }, select: { id: true, name: true } });
  if (!group) throw new GroupError("That group no longer exists.");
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
    db.assetGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, description: true } }),
    scope ? db.assetGroupMember.groupBy({ by: ["groupId"], where: { asset: scope }, _count: { _all: true } }) : [],
  ]);
  return groups.map((g) => ({ ...g, count: counts.find((c) => c.groupId === g.id)?._count._all ?? 0 }));
}
