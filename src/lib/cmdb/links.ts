// Links from requests to assets and from problems / changes to CIs. Callers check that the
// user can edit the ITSM record and see the asset or CI; history is written on both sides.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { recordHistory } from "@/lib/requests/history";
import { recordWork } from "@/lib/work/items";

type Actor = { id: string | null; name: string; type: "user" | "system" };

async function log(tx: Prisma.TransactionClient, entityType: string, entityId: string, actor: Actor, action: string, detail: string) {
  await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType, entityId, changes: { detail } } });
}

export async function linkRequestAsset(requestId: string, assetId: string, actor: Actor, link: boolean) {
  await db.$transaction(async (tx) => {
    const [request, asset] = await Promise.all([
      tx.request.findUniqueOrThrow({ where: { id: requestId }, select: { number: true } }),
      tx.asset.findUniqueOrThrow({ where: { id: assetId }, select: { tag: true, name: true } }),
    ]);
    if (link) await tx.requestAsset.upsert({ where: { requestId_assetId: { requestId, assetId } }, update: {}, create: { requestId, assetId } });
    else await tx.requestAsset.deleteMany({ where: { requestId, assetId } });
    await recordHistory(tx, requestId, actor, link ? "asset.linked" : "asset.unlinked", { title: `${asset.tag} ${asset.name}` });
    await log(tx, "Asset", assetId, actor, link ? "asset.request_linked" : "asset.request_unlinked", `#${request.number}`);
  });
}

export type CiOwnerKind = "problem" | "change" | "release";

async function setCiLink(tx: Prisma.TransactionClient, kind: CiOwnerKind, ownerId: string, ciId: string, link: boolean) {
  if (kind === "problem") {
    if (link) await tx.problemCi.upsert({ where: { problemId_ciId: { problemId: ownerId, ciId } }, update: {}, create: { problemId: ownerId, ciId } });
    else await tx.problemCi.deleteMany({ where: { problemId: ownerId, ciId } });
  } else if (kind === "change") {
    if (link) await tx.changeCi.upsert({ where: { changeId_ciId: { changeId: ownerId, ciId } }, update: {}, create: { changeId: ownerId, ciId } });
    else await tx.changeCi.deleteMany({ where: { changeId: ownerId, ciId } });
  } else {
    if (link) await tx.releaseCi.upsert({ where: { releaseId_ciId: { releaseId: ownerId, ciId } }, update: {}, create: { releaseId: ownerId, ciId } });
    else await tx.releaseCi.deleteMany({ where: { releaseId: ownerId, ciId } });
  }
}

async function ciLinkRows(tx: Prisma.TransactionClient, kind: CiOwnerKind, ownerId: string) {
  const live = { ci: { isDeleted: false } };
  if (kind === "problem") return tx.problemCi.findMany({ where: { problemId: ownerId, ...live }, select: { ciId: true } });
  if (kind === "change") return tx.changeCi.findMany({ where: { changeId: ownerId, ...live }, select: { ciId: true } });
  return tx.releaseCi.findMany({ where: { releaseId: ownerId, ...live }, select: { ciId: true } });
}

export async function linkCi(kind: CiOwnerKind, ownerId: string, ciId: string, actor: Actor, link: boolean) {
  await db.$transaction(async (tx) => {
    const ci = await tx.ci.findUniqueOrThrow({ where: { id: ciId }, select: { name: true, state: { select: { type: true } } } });
    if (link && ci.state.type === "END_OF_LIFE") throw new Error("End-of-life CIs cannot be linked.");
    await setCiLink(tx, kind, ownerId, ciId, link);
    await recordWork(tx, { kind, id: ownerId }, actor, link ? "ci.linked" : "ci.unlinked", { detail: ci.name });
    await log(tx, "Ci", ciId, actor, link ? `${kind}.linked` : `${kind}.unlinked`, kind);
  });
}

/**
 * Replaces the record's CIs with the given set (the form's "CIs involved"); ids that are not
 * live CIs are dropped, and an end-of-life CI stays only if it was linked already. Returns the
 * change for the record's history, or null. `within`: the CIs the edit form could show (Phase 278).
 */
export async function syncCis(tx: Prisma.TransactionClient, kind: CiOwnerKind, ownerId: string, ciIds: string[], within?: Prisma.CiWhereInput | null) {
  const wanted = [...new Set(ciIds)];
  const before = (await ciLinkRows(tx, kind, ownerId)).map((r) => r.ciId);
  const live = wanted.length ? await tx.ci.findMany({ where: { id: { in: wanted }, isDeleted: false }, select: { id: true, state: { select: { type: true } } } }) : [];
  const valid = live.filter((c) => c.state.type === "ACTIVE" || before.includes(c.id)).map((c) => c.id);
  // Phase 278: as for assets (syncAssets), a linked CI the form could not show the person stays linked.
  const unchosen = before.filter((id) => !valid.includes(id));
  const removable = within === undefined || !unchosen.length ? unchosen : within === null ? [] : (await tx.ci.findMany({ where: { AND: [within, { id: { in: unchosen } }] }, select: { id: true } })).map((c) => c.id);
  const add = valid.filter((id) => !before.includes(id));
  const remove = unchosen.filter((id) => removable.includes(id));
  if (!add.length && !remove.length) return null;
  for (const id of add) await setCiLink(tx, kind, ownerId, id, true);
  for (const id of remove) await setCiLink(tx, kind, ownerId, id, false);
  const names = async (ids: string[]) => (ids.length ? (await tx.ci.findMany({ where: { id: { in: ids } }, select: { name: true }, orderBy: { name: "asc" } })).map((c) => c.name).join(", ") : null);
  const after = [...before.filter((id) => !remove.includes(id)), ...add];
  return { field: "cis", label: "CIs involved", from: await names(before), to: await names(after) };
}
