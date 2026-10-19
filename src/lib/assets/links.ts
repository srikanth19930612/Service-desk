// Assets involved in problems, changes and releases (the reference's "assets involved").
// Callers check that the user may edit the record and see the asset; history is written on
// the record and on the asset.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { FieldChange } from "@/lib/requests/history";
import { recordWork } from "@/lib/work/items";

type Tx = Prisma.TransactionClient;
type Actor = { id: string | null; name: string; type: "user" | "system" };
export type AssetOwnerKind = "problem" | "change" | "release";

async function linkRows(tx: Tx | typeof db, kind: AssetOwnerKind, ownerId: string) {
  const live = { asset: { isDeleted: false } };
  if (kind === "problem") return tx.problemAsset.findMany({ where: { problemId: ownerId, ...live }, select: { assetId: true } });
  if (kind === "change") return tx.changeAsset.findMany({ where: { changeId: ownerId, ...live }, select: { assetId: true } });
  return tx.releaseAsset.findMany({ where: { releaseId: ownerId, ...live }, select: { assetId: true } });
}

/** Ids of the assets linked to the record (assets in the trash are left out). */
export async function linkedAssetIds(kind: AssetOwnerKind, ownerId: string) {
  return (await linkRows(db, kind, ownerId)).map((r) => r.assetId);
}

async function setLink(tx: Tx, kind: AssetOwnerKind, ownerId: string, assetId: string, link: boolean) {
  if (kind === "problem") {
    if (link) await tx.problemAsset.upsert({ where: { problemId_assetId: { problemId: ownerId, assetId } }, update: {}, create: { problemId: ownerId, assetId } });
    else await tx.problemAsset.deleteMany({ where: { problemId: ownerId, assetId } });
  } else if (kind === "change") {
    if (link) await tx.changeAsset.upsert({ where: { changeId_assetId: { changeId: ownerId, assetId } }, update: {}, create: { changeId: ownerId, assetId } });
    else await tx.changeAsset.deleteMany({ where: { changeId: ownerId, assetId } });
  } else {
    if (link) await tx.releaseAsset.upsert({ where: { releaseId_assetId: { releaseId: ownerId, assetId } }, update: {}, create: { releaseId: ownerId, assetId } });
    else await tx.releaseAsset.deleteMany({ where: { releaseId: ownerId, assetId } });
  }
}

async function tagList(tx: Tx, ids: string[]) {
  if (!ids.length) return null;
  const assets = await tx.asset.findMany({ where: { id: { in: ids } }, select: { tag: true }, orderBy: { tag: "asc" } });
  return assets.map((a) => a.tag).join(", ");
}

/**
 * Replaces the record's assets with the given set (the form's "assets involved"); ids that are
 * not live assets are dropped. Returns the change for the record's history, or null.
 */
export async function syncAssets(tx: Tx, kind: AssetOwnerKind, ownerId: string, assetIds: string[]): Promise<FieldChange | null> {
  const wanted = [...new Set(assetIds)];
  const valid = wanted.length ? (await tx.asset.findMany({ where: { id: { in: wanted }, isDeleted: false }, select: { id: true } })).map((a) => a.id) : [];
  const before = (await linkRows(tx, kind, ownerId)).map((r) => r.assetId);
  const add = valid.filter((id) => !before.includes(id));
  const remove = before.filter((id) => !valid.includes(id));
  if (!add.length && !remove.length) return null;
  for (const id of add) await setLink(tx, kind, ownerId, id, true);
  for (const id of remove) await setLink(tx, kind, ownerId, id, false);
  return { field: "assets", label: "Assets involved", from: await tagList(tx, before), to: await tagList(tx, valid) };
}

/** Links or unlinks one asset from the record's page. */
export async function linkAsset(kind: AssetOwnerKind, ownerId: string, assetId: string, actor: Actor, link: boolean) {
  await db.$transaction(async (tx) => {
    const asset = await tx.asset.findUniqueOrThrow({ where: { id: assetId }, select: { tag: true, name: true } });
    await setLink(tx, kind, ownerId, assetId, link);
    await recordWork(tx, { kind, id: ownerId }, actor, link ? "asset.linked" : "asset.unlinked", { detail: `${asset.tag} ${asset.name}` });
    await tx.auditLog.create({
      data: { actorId: actor.id, actorType: actor.type, action: link ? `${kind}.linked` : `${kind}.unlinked`, entityType: "Asset", entityId: assetId, changes: { detail: kind } },
    });
  });
}
