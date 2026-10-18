// Physical audits: the assets expected at a site (or in a group) are checked off as they are
// found, by tag (a barcode scanner types the tag) or by hand. Closing the audit marks whatever
// was not found as missing. Everything needs edit access to assets, re-checked per asset.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";
import { groupWhere } from "./groups";
import { assetWhereFor } from "./scope";
import type { AssetActor } from "./service";

export const MAX_AUDIT_ASSETS = 5000;

export class AuditError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const AuditSchema = z.object({
  name: z.string().trim().min(1, { error: "Name the audit." }).max(120),
  siteId: z.string().min(1).nullish(),
  groupId: z.string().min(1).nullish(),
  notes: z.string().trim().max(2000).nullish(),
});

const assetAudit = (tx: Prisma.TransactionClient, assetId: string, actor: AssetActor, title: string) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "asset.audited", entityType: "Asset", entityId: assetId, changes: { title } } });

function editScope(user: ScopedUser) {
  const scope = assetWhereFor(user, "edit");
  if (!scope) throw new AuditError("You cannot audit assets.");
  return scope;
}

/** Starts an audit of the assets the person may edit at a site and/or in a group. */
export async function startAudit(user: ScopedUser, input: z.input<typeof AuditSchema>, actor: AssetActor) {
  const scope = editScope(user);
  const r = AuditSchema.safeParse(input);
  if (!r.success) throw new AuditError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const { siteId, groupId } = r.data;
  if (!siteId && !groupId) throw new AuditError("Choose a site or a group to audit.", { siteId: ["Choose a site or a group."] });
  const group = groupId ? await db.assetGroup.findUnique({ where: { id: groupId }, select: { id: true, kind: true, criteria: true } }) : null;
  if (groupId && !group) throw new AuditError("That group no longer exists.");
  const assets = await db.asset.findMany({
    where: { AND: [scope, siteId ? { siteId } : {}, group ? groupWhere(group) : {}, { state: { systemKey: { not: "disposed" } } }] },
    select: { id: true, location: true, site: { select: { name: true } } },
    take: MAX_AUDIT_ASSETS + 1,
  });
  if (!assets.length) throw new AuditError("No assets you can edit match that site or group.");
  if (assets.length > MAX_AUDIT_ASSETS) throw new AuditError(`That is more than ${MAX_AUDIT_ASSETS} assets. Audit a smaller site or group.`);
  return db.$transaction(async (tx) => {
    const audit = await tx.assetAudit.create({ data: { ...r.data, createdById: actor.id } });
    await tx.assetAuditItem.createMany({ data: assets.map((a) => ({ auditId: audit.id, assetId: a.id, expectedSite: a.site?.name ?? null, expectedPlace: a.location })) });
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "audit.started", entityType: "AssetAudit", entityId: audit.id, changes: { assets: assets.length } } });
    return audit;
  });
}

async function openAudit(tx: Prisma.TransactionClient, auditId: string) {
  const audit = await tx.assetAudit.findUnique({ where: { id: auditId } });
  if (!audit) throw new AuditError("That audit no longer exists.");
  if (audit.status !== "OPEN") throw new AuditError("This audit is closed.");
  return audit;
}

/**
 * Records an asset as found, by its tag. An asset that was not expected in this audit but is
 * one the person may edit is added as found, noted as unexpected.
 */
export async function markFound(user: ScopedUser, auditId: string, rawTag: string, actor: AssetActor, place?: string | null) {
  const scope = editScope(user);
  const tag = rawTag.trim();
  if (!tag) throw new AuditError("Scan or type a tag.", { tag: ["Scan or type a tag."] });
  return db.$transaction(async (tx) => {
    const audit = await openAudit(tx, auditId);
    const asset = await tx.asset.findFirst({ where: { AND: [scope, { tag: { equals: tag, mode: "insensitive" } }] }, select: { id: true, tag: true, name: true } });
    if (!asset) throw new AuditError(`No asset you can edit has the tag "${tag}".`, { tag: ["Not found."] });
    const item = await tx.assetAuditItem.findUnique({ where: { auditId_assetId: { auditId, assetId: asset.id } } });
    const data = { status: "FOUND" as const, foundAt: new Date(), foundById: actor.id, ...(place ? { note: `Found at ${place.slice(0, 200)}` } : {}) };
    if (item) {
      if (item.status === "FOUND") return { asset, already: true, unexpected: false };
      await tx.assetAuditItem.update({ where: { id: item.id }, data });
    } else {
      await tx.assetAuditItem.create({ data: { auditId, assetId: asset.id, ...data, note: `Not expected in this audit${place ? `; found at ${place.slice(0, 200)}` : ""}` } });
    }
    await assetAudit(tx, asset.id, actor, `Found in audit "${audit.name}"`);
    return { asset, already: false, unexpected: !item };
  });
}

/** Marks an item missing, or back to not checked yet. */
export async function setItemStatus(user: ScopedUser, auditId: string, itemId: string, status: "MISSING" | "PENDING", actor: AssetActor) {
  const scope = editScope(user);
  await db.$transaction(async (tx) => {
    const audit = await openAudit(tx, auditId);
    const item = await tx.assetAuditItem.findFirst({ where: { id: itemId, auditId, asset: scope }, select: { id: true, assetId: true } });
    if (!item) throw new AuditError("You cannot change this item.");
    await tx.assetAuditItem.update({ where: { id: item.id }, data: { status, ...(status === "PENDING" ? { foundAt: null, foundById: null } : {}) } });
    if (status === "MISSING") await assetAudit(tx, item.assetId, actor, `Missing in audit "${audit.name}"`);
  });
}

/** Closes the audit; anything not found is recorded as missing. */
export async function closeAudit(user: ScopedUser, auditId: string, actor: AssetActor) {
  editScope(user);
  return db.$transaction(async (tx) => {
    const audit = await openAudit(tx, auditId);
    const pending = await tx.assetAuditItem.findMany({ where: { auditId, status: "PENDING" }, select: { id: true, assetId: true } });
    await tx.assetAuditItem.updateMany({ where: { auditId, status: "PENDING" }, data: { status: "MISSING" } });
    for (const p of pending) await assetAudit(tx, p.assetId, actor, `Missing in audit "${audit.name}"`);
    const closed = await tx.assetAudit.updateMany({ where: { id: auditId, status: "OPEN" }, data: { status: "CLOSED", closedAt: new Date() } });
    if (closed.count !== 1) throw new AuditError("This audit is closed.");
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "audit.closed", entityType: "AssetAudit", entityId: auditId, changes: { missing: pending.length } } });
    return { missing: pending.length };
  });
}

export async function auditCounts(auditId: string) {
  const rows = await db.assetAuditItem.groupBy({ by: ["status"], where: { auditId }, _count: { _all: true } });
  const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
  return { pending: n("PENDING"), found: n("FOUND"), missing: n("MISSING"), total: rows.reduce((a, r) => a + r._count._all, 0) };
}
