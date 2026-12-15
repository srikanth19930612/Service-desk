// Physical audits: the assets expected at a site (or in a group) are checked off as they are
// found, by tag (a barcode scanner types the tag) or by hand. Closing the audit marks whatever
// was not found as missing. Everything needs edit access to assets, re-checked per asset.
// Phase 363: an audit may also ask the people who hold its assets to confirm them in the portal.
// A holder answers only for an asset that is theirs right now; a technician's mark replaces it.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ASKING_AUDIT, AUDIT_WORDS, HOLDER_MAY_ANSWER, myAssetsWhere, SOMEBODYS_ASSET } from "@/lib/portal-assets";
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
  /** Phase 363: ask the people who hold the assets to confirm them in the portal. */
  askHolders: z.boolean().optional(),
});

const assetAudit = (tx: Prisma.TransactionClient, assetId: string, actor: AssetActor, title: string, detail?: string | null) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "asset.audited", entityType: "Asset", entityId: assetId, changes: { title, ...(detail ? { detail } : {}) } } });

/** A technician's mark is nobody's answer from the portal: it takes a holder's answer off the item. */
const NOT_HOLDERS = { holderId: null, holderAnsweredAt: null } as const;

function editScope(user: ScopedUser) {
  const scope = assetWhereFor(user, "edit");
  if (!scope) throw new AuditError("You cannot audit assets.");
  return scope;
}

/**
 * Phase 363: a notice for each person who holds something the audit still waits for, linking to
 * their Assets tab. Only the first time the audit starts asking (its log keeps that it did), so a
 * person gets at most one per audit however often the switch is turned. People who are inactive or
 * on "do not disturb" get none, as with every notice. No e-mail.
 */
async function askHolders(tx: Prisma.TransactionClient, audit: { id: string; name: string }, actor: AssetActor) {
  const asked = await tx.auditLog.findFirst({ where: { action: "audit.holders_asked", entityType: "AssetAudit", entityId: audit.id }, select: { id: true } });
  let told = 0;
  if (!asked) {
    const held = await tx.asset.findMany({
      where: { ...SOMEBODYS_ASSET, auditItems: { some: { auditId: audit.id, status: "PENDING" } } },
      distinct: ["userId"],
      select: { userId: true },
    });
    const people = await tx.user.findMany({ where: { id: { in: held.map((a) => a.userId!) }, isActive: true, notificationsPaused: false }, select: { id: true } });
    if (people.length) {
      told = (
        await tx.notification.createMany({
          data: people.map((p) => ({
            userId: p.id,
            title: `Asset audit: please confirm the assets you hold`.slice(0, 300),
            body: `"${audit.name}": mark each of your assets Audited if you have it, or Missing if you do not.`.slice(0, 300),
            link: "/portal/assets",
            entityType: "AssetAudit",
            entityId: audit.id,
          })),
        })
      ).count;
    }
  }
  await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "audit.holders_asked", entityType: "AssetAudit", entityId: audit.id, changes: { told } } });
  return told;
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
    const audit = await tx.assetAudit.create({ data: { ...r.data, askHolders: r.data.askHolders === true, createdById: actor.id } });
    await tx.assetAuditItem.createMany({ data: assets.map((a) => ({ auditId: audit.id, assetId: a.id, expectedSite: a.site?.name ?? null, expectedPlace: a.location })) });
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "audit.started", entityType: "AssetAudit", entityId: audit.id, changes: { assets: assets.length } } });
    if (audit.askHolders) await askHolders(tx, audit, actor);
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
 * Phase 363: turns asking the holders on or off for an open audit. Off, the portal stops asking at
 * once and takes no more answers; the answers already given stay on their items.
 */
export async function setAskHolders(user: ScopedUser, auditId: string, on: boolean, actor: AssetActor) {
  editScope(user);
  return db.$transaction(async (tx) => {
    const audit = await openAudit(tx, auditId);
    if (audit.askHolders === on) return { changed: false, told: 0 };
    const set = await tx.assetAudit.updateMany({ where: { id: auditId, status: "OPEN", askHolders: !on }, data: { askHolders: on } });
    if (set.count !== 1) return { changed: false, told: 0 };
    if (on) return { changed: true, told: await askHolders(tx, audit, actor) };
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "audit.holders_not_asked", entityType: "AssetAudit", entityId: auditId } });
    return { changed: true, told: 0 };
  });
}

/**
 * Records an asset as found, by its tag. An asset that was not expected in this audit but is
 * one the person may edit is added as found, noted as unexpected. Phase 363: a holder's own
 * answer is replaced, their "Audited" included (the item is then the technician's finding).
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
      if (item.status === "FOUND" && !item.holderId) return { asset, already: true, unexpected: false };
      // A holder's note goes with their answer; the place, when given, is the technician's.
      await tx.assetAuditItem.update({ where: { id: item.id }, data: { ...(item.holderId ? { note: null } : {}), ...data, ...NOT_HOLDERS } });
    } else {
      await tx.assetAuditItem.create({ data: { auditId, assetId: asset.id, ...data, note: `Not expected in this audit${place ? `; found at ${place.slice(0, 200)}` : ""}` } });
    }
    await assetAudit(tx, asset.id, actor, `Found in audit "${audit.name}"`);
    return { asset, already: false, unexpected: !item };
  });
}

/** Marks an item missing, or back to not checked yet. Phase 363: either takes a holder's answer (and note) off it. */
export async function setItemStatus(user: ScopedUser, auditId: string, itemId: string, status: "MISSING" | "PENDING", actor: AssetActor) {
  const scope = editScope(user);
  await db.$transaction(async (tx) => {
    const audit = await openAudit(tx, auditId);
    const item = await tx.assetAuditItem.findFirst({ where: { id: itemId, auditId, asset: scope }, select: { id: true, assetId: true, holderId: true } });
    if (!item) throw new AuditError("You cannot change this item.");
    await tx.assetAuditItem.update({
      where: { id: item.id },
      data: { status, ...(status === "PENDING" || item.holderId ? { foundAt: null, foundById: null } : {}), ...(item.holderId ? { note: null } : {}), ...NOT_HOLDERS },
    });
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

/**
 * Phase 363: what the holders have said in an audit: how many items stand as a holder's own
 * "Audited" or "Missing", and how many held assets nobody has checked yet.
 */
export async function holderCounts(auditId: string) {
  const [rows, waiting] = await Promise.all([
    db.assetAuditItem.groupBy({ by: ["status"], where: { auditId, holderId: { not: null } }, _count: { _all: true } }),
    db.assetAuditItem.count({ where: { auditId, status: "PENDING", asset: SOMEBODYS_ASSET } }),
  ]);
  const n = (s: string) => rows.find((r) => r.status === s)?._count._all ?? 0;
  return { audited: n("FOUND"), missing: n("MISSING"), waiting };
}

/** The two answers a holder can give, as the portal's form posts them, and the status each records. */
export const HOLDER_ANSWERS = { audited: "FOUND", missing: "MISSING" } as const;
export type HolderAnswer = keyof typeof HOLDER_ANSWERS;
export const HOLDER_NOTE_MAX = 300;
const NOT_YOURS = "This asset is not waiting for your answer.";

/**
 * Phase 363: the holder's own answer to an audit item, from the portal. One refusal for every
 * reason the item is not theirs to answer (no such item, another person's asset, an asset moved to
 * someone else since, an audit that is closed or does not ask holders, an item a technician has
 * recorded), so the answer tells a stranger nothing about audits or other people's assets.
 */
export async function answerAsHolder(holder: { id: string; name: string }, itemId: unknown, answer: unknown, rawNote: unknown) {
  if (typeof answer !== "string" || !Object.hasOwn(HOLDER_ANSWERS, answer)) throw new AuditError(`Choose ${AUDIT_WORDS.FOUND} or ${AUDIT_WORDS.MISSING}.`);
  if (rawNote !== null && rawNote !== undefined && typeof rawNote !== "string") throw new AuditError("Check the note.", { note: ["Type the note as text."] });
  const note = (rawNote ?? "").replace(/\r\n?/g, "\n").trim();
  if (note.length > HOLDER_NOTE_MAX) throw new AuditError("Check the note.", { note: [`Keep the note to ${HOLDER_NOTE_MAX} characters.`] });
  if (typeof itemId !== "string" || !itemId) throw new AuditError(NOT_YOURS);
  const status = HOLDER_ANSWERS[answer as HolderAnswer];
  const actor: AssetActor = { id: holder.id, name: holder.name, type: "user" };
  return db.$transaction(async (tx) => {
    // Theirs by the rule of "My assets", in an audit that is open and asks, and not settled by a technician.
    const where = { id: itemId, audit: ASKING_AUDIT, asset: myAssetsWhere(holder.id), ...HOLDER_MAY_ANSWER };
    const item = await tx.assetAuditItem.findFirst({ where, select: { id: true, assetId: true, audit: { select: { name: true } } } });
    if (!item) throw new AuditError(NOT_YOURS);
    const now = new Date();
    // The same conditions again on the write: a technician's mark or a closing audit in between wins.
    const done = await tx.assetAuditItem.updateMany({
      where,
      data: { status, note: note || null, holderId: holder.id, holderAnsweredAt: now, ...(status === "FOUND" ? { foundAt: now, foundById: holder.id } : { foundAt: null, foundById: null }) },
    });
    if (done.count !== 1) throw new AuditError(NOT_YOURS);
    await assetAudit(tx, item.assetId, actor, `${status === "FOUND" ? "Confirmed by the holder" : "Reported missing by the holder"} in audit "${item.audit.name}"`, note);
    return { status, word: AUDIT_WORDS[status] };
  });
}
