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

export async function linkCi(kind: "problem" | "change", ownerId: string, ciId: string, actor: Actor, link: boolean) {
  await db.$transaction(async (tx) => {
    const ci = await tx.ci.findUniqueOrThrow({ where: { id: ciId }, select: { name: true } });
    if (kind === "problem") {
      if (link) await tx.problemCi.upsert({ where: { problemId_ciId: { problemId: ownerId, ciId } }, update: {}, create: { problemId: ownerId, ciId } });
      else await tx.problemCi.deleteMany({ where: { problemId: ownerId, ciId } });
    } else {
      if (link) await tx.changeCi.upsert({ where: { changeId_ciId: { changeId: ownerId, ciId } }, update: {}, create: { changeId: ownerId, ciId } });
      else await tx.changeCi.deleteMany({ where: { changeId: ownerId, ciId } });
    }
    await recordWork(tx, { kind, id: ownerId }, actor, link ? "ci.linked" : "ci.unlinked", { detail: ci.name });
    await log(tx, "Ci", ciId, actor, link ? `${kind}.linked` : `${kind}.unlinked`, kind);
  });
}
