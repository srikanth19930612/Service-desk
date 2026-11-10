import { notifyReleaseLink } from "@/lib/releases/service";
// Releases and vendor contracts associated with a request: the "Associations" card on the
// request page. A link is a plain pair of ids; both records get a history line.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";
import { recordHistory } from "./history";
import { formatRef } from "./ref";
import { RequestError, type Actor } from "./service";

type Tx = Prisma.TransactionClient;

/** "INC-12" style reference of a request, for the other record's history. */
async function requestRef(tx: Tx, requestId: string) {
  const [req, settings] = await Promise.all([
    tx.request.findUniqueOrThrow({ where: { id: requestId }, select: { number: true, kind: true } }),
    getSetting("requests", tx),
  ]);
  return formatRef(req, settings);
}

async function contractAudit(tx: Tx, contractId: string, actor: Actor, action: string, detail: string) {
  await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Contract", entityId: contractId, changes: { detail } } });
}

/** How a request and a release relate (the reference's two request lists on a release). */
export const RELEASE_REQUEST_KINDS = { INITIATED: "Started this release", CAUSED: "Caused by this release" } as const;
export type ReleaseRequestKind = keyof typeof RELEASE_REQUEST_KINDS;

/** Associates a release, by number, with a request. Linking the same release twice only changes the relation. */
export async function linkRelease(requestId: string, releaseNumber: number, actor: Actor, kind: ReleaseRequestKind = "INITIATED") {
  return db.$transaction(async (tx) => {
    const release = await tx.release.findFirst({ where: { number: releaseNumber, isDeleted: false }, select: { id: true, number: true, title: true } });
    if (!release) throw new RequestError("No release with that number.", { release: ["No release with that number."] });
    const existing = await tx.requestRelease.findUnique({ where: { requestId_releaseId: { requestId, releaseId: release.id } } });
    if (existing) {
      if (existing.kind !== kind) await tx.requestRelease.update({ where: { requestId_releaseId: { requestId, releaseId: release.id } }, data: { kind } });
      return release;
    }
    await tx.requestRelease.create({ data: { requestId, releaseId: release.id, kind } });
    const itsm = await getSetting("itsm", tx);
    await recordHistory(tx, requestId, actor, "request.release_linked", { title: `${itsm.releasePrefix}${release.number}` });
    const ref = await requestRef(tx, requestId);
    await recordWork(tx, { kind: "release", id: release.id }, actor, "release.request_linked", { detail: ref });
    const req = await tx.request.findUnique({ where: { id: requestId }, select: { technicianId: true } });
    await notifyReleaseLink(tx, release.id, "request", true, `request ${ref}`, req?.technicianId ?? null, actor);
    return release;
  });
}

export async function unlinkRelease(requestId: string, releaseId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.requestRelease.deleteMany({ where: { requestId, releaseId } });
    if (!count) return;
    const [release, itsm] = await Promise.all([tx.release.findUnique({ where: { id: releaseId }, select: { number: true } }), getSetting("itsm", tx)]);
    await recordHistory(tx, requestId, actor, "request.release_unlinked", { title: release ? `${itsm.releasePrefix}${release.number}` : releaseId });
    const ref = await requestRef(tx, requestId);
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.request_unlinked", { detail: ref });
    const req = await tx.request.findUnique({ where: { id: requestId }, select: { technicianId: true } });
    await notifyReleaseLink(tx, releaseId, "request", false, `request ${ref}`, req?.technicianId ?? null, actor);
  });
}

/** Records that a vendor contract, by number, was invoked for a request. */
export async function linkContract(requestId: string, contractNumber: number, actor: Actor) {
  return db.$transaction(async (tx) => {
    const contract = await tx.contract.findFirst({ where: { number: contractNumber, isDeleted: false }, select: { id: true, number: true, name: true, canceledAt: true } });
    if (!contract) throw new RequestError("No contract with that number.", { contract: ["No contract with that number."] });
    if (contract.canceledAt) throw new RequestError("That contract is canceled.", { contract: ["That contract is canceled."] });
    const existing = await tx.requestContract.findUnique({ where: { requestId_contractId: { requestId, contractId: contract.id } } });
    if (existing) return contract;
    await tx.requestContract.create({ data: { requestId, contractId: contract.id } });
    const ops = await getSetting("operations", tx);
    await recordHistory(tx, requestId, actor, "request.contract_linked", { title: `${ops.contractPrefix}${contract.number}` });
    await contractAudit(tx, contract.id, actor, "contract.request_linked", await requestRef(tx, requestId));
    return contract;
  });
}

export async function unlinkContract(requestId: string, contractId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.requestContract.deleteMany({ where: { requestId, contractId } });
    if (!count) return;
    const [contract, ops] = await Promise.all([tx.contract.findUnique({ where: { id: contractId }, select: { number: true } }), getSetting("operations", tx)]);
    await recordHistory(tx, requestId, actor, "request.contract_unlinked", { title: contract ? `${ops.contractPrefix}${contract.number}` : contractId });
    await contractAudit(tx, contractId, actor, "contract.request_unlinked", await requestRef(tx, requestId));
  });
}
