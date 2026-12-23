// CMDB service: configuration items, relationships, neighbourhoods and impact.
// CIs use the "assets" permission module; GROUP grants are treated like SITE, as for assets.
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { assetWhereFor } from "@/lib/assets/scope";
import { scopeFor } from "@/lib/permissions";
import { db } from "@/lib/db";
import { collidingLines, collisionMessage, type SeenOptions } from "@/lib/edit-collisions";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { applyRecordFields, ciFieldDefs } from "@/lib/record-fields";
import { diffFields } from "@/lib/requests/history";
import type { ScopedUser } from "@/lib/requests/scope";
import { bulkIds, MAX_CI_BULK, ownerNotice, type CiBulkInput, type CiBulkResult, type CiChange, type MarkResult } from "./bulk";
import { impactOf, type Edge } from "./impact";

type Tx = Prisma.TransactionClient;
export type CmdbActor = { id: string | null; name: string; type: "user" | "system" };

export class CmdbError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/**
 * The CIs `user` may `action`. `includeDeleted` keeps deleted CIs in (baselines show the CIs
 * they captured even after they were deleted; a deleted CI keeps its owner and site).
 */
export function ciWhereFor(user: ScopedUser, action: string, options: { includeDeleted?: boolean } = {}): Prisma.CiWhereInput | null {
  const scope = scopeFor(user.grants, "assets", action);
  const base: Prisma.CiWhereInput = options.includeDeleted ? {} : { isDeleted: false };
  switch (scope) {
    case "ALL":
      return base;
    case "SITE":
    case "GROUP":
      return { ...base, OR: [{ ownerId: user.id }, { siteId: { in: user.siteIds } }] };
    case "OWN":
      return { ...base, ownerId: user.id };
    default:
      return null;
  }
}

export function oneCiWhere(user: ScopedUser, action: string, id: string): Prisma.CiWhereInput | null {
  const where = ciWhereFor(user, action);
  return where ? { AND: [where, { id }] } : null;
}

export const CiSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(200),
  ciTypeId: z.string({ error: "Choose a CI type." }).min(1, { error: "Choose a CI type." }),
  /** A CI state (Setup > CMDB > CI states); left out: the default on create, unchanged on edit. */
  stateId: z.string().min(1).nullish(),
  description: z.string().trim().max(10_000).nullish(),
  ownerId: z.string().min(1).nullish(),
  managedById: z.string().min(1).nullish(),
  siteId: z.string().min(1).nullish(),
});
export type CiInput = z.input<typeof CiSchema>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  name: { label: "Name" },
  ciTypeId: { label: "CI type", ref: "ciType" },
  stateId: { label: "State", ref: "ciState" },
  description: { label: "Description" },
  ownerId: { label: "Owner", ref: "user" },
  managedById: { label: "Managed by", ref: "user" },
  siteId: { label: "Site", ref: "site" },
};

/** The state new CIs get: Operational while it is active, else the first active in-service state. */
export async function defaultCiStateId(tx: Tx | typeof db = db) {
  const operational = await tx.ciState.findFirst({ where: { systemKey: "operational", isActive: true }, select: { id: true } });
  if (operational) return operational.id;
  const first = await tx.ciState.findFirst({ where: { isActive: true, type: "ACTIVE" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true } });
  if (!first) throw new CmdbError("Set up an active CI state first (Setup > CMDB > CI states).");
  return first.id;
}

/** A state picked on the form: it must exist and be active, unless the CI already has it. */
async function checkState(tx: Tx, stateId: string, currentId?: string) {
  if (stateId === currentId) return;
  const state = await tx.ciState.findUnique({ where: { id: stateId }, select: { isActive: true } });
  if (!state?.isActive) throw new CmdbError("Check the highlighted fields.", { stateId: ["Choose an active state."] });
}

/** The State choices on the CI form: the active states, plus the CI's own when it was switched off. */
export async function ciStateOptions(currentId?: string | null) {
  const rows = await db.ciState.findMany({
    where: { OR: [{ isActive: true }, ...(currentId ? [{ id: currentId }] : [])] },
    orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, type: true },
  });
  return rows.map((r) => ({ value: r.id, label: r.type === "END_OF_LIFE" ? `${r.name} (end of life)` : r.name }));
}

/** End-of-life CIs keep their links but get no new ones. */
export const LINKABLE_CI: Prisma.CiWhereInput = { isDeleted: false, state: { type: "ACTIVE" } };
const END_OF_LIFE_MESSAGE = "End-of-life CIs cannot get new relationships or links.";

async function audit(tx: Tx | typeof db, ciId: string, actor: CmdbActor, action: string, changes?: object) {
  await tx.auditLog.create({
    data: { actorId: actor.id, actorType: actor.type, action, entityType: "Ci", entityId: ciId, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined },
  });
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new CmdbError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

/**
 * `custom` holds the form's additional-field values; they apply only when the form showed the
 * fields for the type being saved (`customType`), so changing the type never wipes or blocks.
 */
export async function saveCi(id: string | null, input: CiInput, actor: CmdbActor, options: { custom?: Record<string, unknown>; customType?: string | null } & SeenOptions = {}) {
  const data = parse(CiSchema, input);
  const custom = options.custom && options.customType === data.ciTypeId ? options.custom : undefined;
  return db.$transaction(async (tx) => {
    const defs = custom ? await ciFieldDefs(data.ciTypeId, tx) : undefined;
    if (!id) {
      const cf = await applyRecordFields(tx, "CI", custom, {}, defs);
      if (cf?.errors) throw new CmdbError("Check the highlighted fields.", cf.errors);
      const stateId = data.stateId ?? (await defaultCiStateId(tx));
      await checkState(tx, stateId);
      const ci = await tx.ci.create({ data: { ...data, stateId, customFields: cf?.values ?? {} } });
      await audit(tx, ci.id, actor, "ci.created");
      return ci;
    }
    const current = await tx.ci.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new CmdbError("That CI no longer exists.");
    const stateId = data.stateId ?? current.stateId;
    await checkState(tx, stateId, current.stateId);
    const changes = await diffFields(tx, TRACKED, current, { ...data, stateId });
    const cf = await applyRecordFields(tx, "CI", custom, current.customFields, defs);
    if (cf?.errors) throw new CmdbError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    // Phase 275: everything here came from the page; any of it replacing a change made after the
    // page was drawn is refused.
    if (options.unseenSince) {
      const lines = await collidingLines(tx, "Ci", id, options.unseenSince, changes, options.zone);
      if (lines) throw new CmdbError(collisionMessage("CI"), { overwrite: lines });
    }
    if (!changes.length) return current;
    const ci = await tx.ci.update({ where: { id }, data: { ...data, stateId, ...(cf?.changes.length ? { customFields: cf.values } : {}) } });
    await audit(tx, id, actor, "ci.updated", { changes });
    // The owner hears about changes other people make.
    if (current.ownerId && current.ownerId !== actor.id) {
      const [owner, type] = await Promise.all([
        tx.user.findUnique({ where: { id: current.ownerId }, select: { email: true, isActive: true } }),
        tx.ciType.findUnique({ where: { id: ci.ciTypeId }, select: { name: true } }),
      ]);
      if (owner?.isActive) {
        await notifyEvent(
          tx,
          "ci.updated.owner",
          { "ci.name": ci.name, "ci.type": type?.name ?? "CI", "ci.changes": changes.map((c) => `${c.label}: ${c.from ?? "—"} → ${c.to ?? "—"}`).join("\n"), "actor.name": actor.name },
          [owner.email],
          { entityType: "Ci", entityId: id, link: { label: "Open the CI", url: `${appUrl()}/cmdb/${id}` } },
        );
      }
    }
    return ci;
  });
}

const ALREADY_IN_CMDB = "This asset is already in the CMDB.";
const NO_SUCH_TYPE = "Choose an active CI type.";

/**
 * Phase 407: the list's "Modify CI type" and "Modify state" for the ticked CIs. The ids come from
 * the browser, so each is read again inside the person's edit scope; the others are counted as
 * skipped. Only the one field changes (a CI's additional fields stay as they are when its type
 * changes, as on the form), with the same history line a save writes. Each owner gets one mail for
 * all their CIs the batch changed, not one per CI.
 */
export async function bulkUpdateCis(user: ScopedUser, rawIds: unknown[], input: CiBulkInput, actor: CmdbActor): Promise<CiBulkResult & { to: string }> {
  const ids = bulkIds(rawIds);
  if (!ids.length) throw new CmdbError("Select at least one CI.");
  if (ids.length > MAX_CI_BULK) throw new CmdbError(`Select at most ${MAX_CI_BULK} CIs at a time.`);
  const scope = ciWhereFor(user, "edit");
  if (!scope) throw new CmdbError("You cannot change CIs.");
  // saveCi checks the state it is given but not the type, so both are checked here.
  let to: string;
  let patch: { ciTypeId: string } | { stateId: string };
  if (input.op === "type") {
    const type = await db.ciType.findUnique({ where: { id: input.ciTypeId }, select: { name: true, isActive: true } });
    if (!type?.isActive) throw new CmdbError(NO_SUCH_TYPE);
    to = type.name;
    patch = { ciTypeId: input.ciTypeId };
  } else {
    const state = await db.ciState.findUnique({ where: { id: input.stateId }, select: { name: true, isActive: true } });
    if (!state?.isActive) throw new CmdbError("Choose an active state.");
    to = state.name;
    patch = { stateId: input.stateId };
  }
  const field = input.op === "type" ? "ciTypeId" : "stateId";
  const allowed = await db.ci.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  let done = 0;
  let unchanged = 0;
  const perOwner = new Map<string, CiChange[]>();
  for (const { id } of allowed) {
    const result = await db.$transaction(async (tx) => {
      // Read again in the transaction, still inside the edit scope: the CI may have gone or moved since.
      const current = await tx.ci.findFirst({ where: { AND: [scope, { id }] } });
      if (!current) return null;
      const changes = await diffFields(tx, { [field]: TRACKED[field] }, current, patch);
      if (!changes.length) return { changed: false as const };
      const ci = await tx.ci.update({ where: { id }, data: patch, select: { name: true, ownerId: true, ciType: { select: { name: true } } } });
      await audit(tx, id, actor, "ci.updated", { changes });
      return { changed: true as const, ownerId: ci.ownerId, change: { id, name: ci.name, type: ci.ciType.name, line: changes.map((c) => `${c.label}: ${c.from ?? "—"} → ${c.to ?? "—"}`).join("\n") } };
    });
    if (!result) continue;
    if (!result.changed) {
      unchanged += 1;
      continue;
    }
    done += 1;
    // The owner hears about changes other people make.
    if (result.ownerId && result.ownerId !== actor.id) perOwner.set(result.ownerId, [...(perOwner.get(result.ownerId) ?? []), result.change]);
  }
  for (const [ownerId, changes] of perOwner) {
    const owner = await db.user.findUnique({ where: { id: ownerId }, select: { email: true, isActive: true } });
    if (!owner?.isActive) continue;
    const notice = ownerNotice(changes, actor.name, appUrl());
    await notifyEvent(db, "ci.updated.owner", notice.values, [owner.email], { entityType: "Ci", entityId: notice.entityId, link: notice.link });
  }
  return { done, unchanged, skipped: ids.length - done - unchanged, to };
}

/**
 * Phase 407: "Mark as CIs" (the CMDB list) and "Add to the CMDB" (the asset list's bulk menu): a CI
 * of the chosen type for each ticked asset. It takes the right to add CIs and an edit scope on
 * assets; each id is read again inside that scope and the others are counted as skipped. An asset
 * has one CI at most: one that already has it is counted, not changed. Each asset is its own
 * transaction (createCiForAsset), so one that fails leaves the others added.
 */
export async function addAssetsToCmdb(user: ScopedUser, rawIds: unknown[], ciTypeId: string, actor: CmdbActor): Promise<MarkResult> {
  const ids = bulkIds(rawIds);
  if (!ids.length) throw new CmdbError("Select at least one asset.");
  if (ids.length > MAX_CI_BULK) throw new CmdbError(`Select at most ${MAX_CI_BULK} assets at a time.`);
  const scope = assetWhereFor(user, "edit");
  if (!scope || scopeFor(user.grants, "assets", "create") === null) throw new CmdbError("You cannot add assets to the CMDB.");
  const type = ciTypeId ? await db.ciType.findUnique({ where: { id: ciTypeId }, select: { isActive: true } }) : null;
  if (!type?.isActive) throw new CmdbError("Check the highlighted fields.", { ciTypeId: [NO_SUCH_TYPE] });
  const allowed = await db.asset.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true, tag: true, ci: { select: { id: true } } }, orderBy: { tag: "asc" } });
  const result: MarkResult = { added: 0, already: 0, skipped: ids.length - allowed.length, failed: [] };
  for (const asset of allowed) {
    if (asset.ci) {
      result.already += 1;
      continue;
    }
    try {
      await createCiForAsset(asset.id, ciTypeId, actor);
      result.added += 1;
    } catch (err) {
      // Someone added it meanwhile: found by the check, or by the one-CI-per-asset rule of the table.
      if ((err instanceof CmdbError && err.message === ALREADY_IN_CMDB) || (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) result.already += 1;
      else if (err instanceof CmdbError) result.failed.push({ tag: asset.tag, reason: err.message });
      else throw err;
    }
  }
  return result;
}

/** "Add to CMDB": one CI per asset, created on request rather than kept in sync. */
export async function createCiForAsset(assetId: string, ciTypeId: string, actor: CmdbActor) {
  return db.$transaction(async (tx) => {
    const asset = await tx.asset.findUnique({ where: { id: assetId }, include: { ci: true } });
    if (!asset || asset.isDeleted) throw new CmdbError("That asset no longer exists.");
    if (asset.ci) throw new CmdbError(ALREADY_IN_CMDB);
    // Phase 407: the type comes from a form, so it must exist and be active.
    const type = ciTypeId ? await tx.ciType.findUnique({ where: { id: ciTypeId }, select: { isActive: true } }) : null;
    if (!type?.isActive) throw new CmdbError(NO_SUCH_TYPE);
    const ci = await tx.ci.create({
      data: { name: asset.hostname || asset.name, ciTypeId, assetId, ownerId: asset.userId, siteId: asset.siteId, stateId: await defaultCiStateId(tx) },
    });
    await audit(tx, ci.id, actor, "ci.created", { detail: `From asset ${asset.tag}` });
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "asset.ci_created", entityType: "Asset", entityId: assetId } });
    return ci;
  });
}

/**
 * Soft-deletes a CI and frees its asset, so the asset can be added to the CMDB again later.
 * Business views built on the CI go with it: they cannot be opened without their base CI.
 */
export async function retireCi(id: string, actor: CmdbActor) {
  await db.$transaction(async (tx) => {
    const ci = await tx.ci.findUnique({ where: { id }, include: { asset: { select: { tag: true } }, businessViews: { select: { id: true, name: true } } } });
    if (!ci) throw new CmdbError("That CI no longer exists.");
    await tx.ci.update({ where: { id }, data: { isDeleted: true, assetId: null } });
    await audit(tx, id, actor, "ci.deleted", ci.asset ? { detail: `Was asset ${ci.asset.tag}` } : undefined);
    if (ci.businessViews.length) {
      await tx.businessView.deleteMany({ where: { baseCiId: id } });
      await tx.auditLog.createMany({
        data: ci.businessViews.map((v) => ({ actorId: actor.id, actorType: actor.type, action: "businessView.deleted", entityType: "BusinessView", entityId: v.id, changes: { detail: `${v.name} (its base CI ${ci.name} was deleted)` } })),
      });
    }
  });
}

export async function addRelationship(fromId: string, toId: string, typeId: string, actor: CmdbActor) {
  if (fromId === toId) throw new CmdbError("A CI cannot relate to itself.");
  await db.$transaction(async (tx) => {
    const [from, to, type] = await Promise.all([
      tx.ci.findUnique({ where: { id: fromId }, include: { state: { select: { type: true } } } }),
      tx.ci.findUnique({ where: { id: toId }, include: { state: { select: { type: true } } } }),
      tx.relationshipType.findUnique({ where: { id: typeId } }),
    ]);
    if (!from || !to || from.isDeleted || to.isDeleted) throw new CmdbError("That CI no longer exists.");
    if (from.state.type === "END_OF_LIFE" || to.state.type === "END_OF_LIFE") throw new CmdbError(END_OF_LIFE_MESSAGE);
    if (!type?.isActive) throw new CmdbError("Choose a relationship type.");
    const exists = await tx.ciRelationship.findUnique({ where: { fromId_toId_typeId: { fromId, toId, typeId } } });
    if (exists) throw new CmdbError("That relationship already exists.");
    await tx.ciRelationship.create({ data: { fromId, toId, typeId } });
    await audit(tx, fromId, actor, "ci.related", { detail: `${type.name} ${to.name}` });
    await audit(tx, toId, actor, "ci.related", { detail: `${type.inverseName} ${from.name}` });
  });
}

/**
 * One relationship type from `sourceId` to each CI in `otherIds` (or from each to it, for
 * `direction` "in"), in one transaction. Relationships that already exist are skipped and
 * named in the result; a CI gone or at end of life stops the whole lot.
 */
export async function addRelationships(sourceId: string, otherIds: string[], typeId: string, direction: "out" | "in", actor: CmdbActor) {
  const others = [...new Set(otherIds)].filter(Boolean);
  if (!others.length) throw new CmdbError("Check the highlighted fields.", { otherIds: ["Pick at least one CI."] });
  if (others.includes(sourceId)) throw new CmdbError("A CI cannot relate to itself.");
  return db.$transaction(async (tx) => {
    // One query at a time: a transaction runs on a single connection.
    const source = await tx.ci.findUnique({ where: { id: sourceId }, include: { state: { select: { type: true } } } });
    const type = await tx.relationshipType.findUnique({ where: { id: typeId } });
    const targets = await tx.ci.findMany({ where: { id: { in: others } }, include: { state: { select: { type: true } } } });
    if (!source || source.isDeleted || targets.length !== others.length || targets.some((t) => t.isDeleted)) throw new CmdbError("That CI no longer exists.");
    if (source.state.type === "END_OF_LIFE" || targets.some((t) => t.state.type === "END_OF_LIFE")) throw new CmdbError(END_OF_LIFE_MESSAGE);
    if (!type?.isActive) throw new CmdbError("Check the highlighted fields.", { typeId: ["Choose a relationship type."] });
    const added: string[] = [];
    const skipped: string[] = [];
    for (const other of targets.sort((a, b) => a.name.localeCompare(b.name))) {
      const [fromId, toId] = direction === "out" ? [sourceId, other.id] : [other.id, sourceId];
      const exists = await tx.ciRelationship.findUnique({ where: { fromId_toId_typeId: { fromId, toId, typeId } }, select: { id: true } });
      if (exists) {
        skipped.push(other.name);
        continue;
      }
      await tx.ciRelationship.create({ data: { fromId, toId, typeId } });
      const [from, to] = direction === "out" ? [source, other] : [other, source];
      await audit(tx, fromId, actor, "ci.related", { detail: `${type.name} ${to.name}` });
      await audit(tx, toId, actor, "ci.related", { detail: `${type.inverseName} ${from.name}` });
      added.push(other.name);
    }
    return { added, skipped };
  });
}

export async function removeRelationship(relId: string, actor: CmdbActor) {
  await db.$transaction(async (tx) => {
    const rel = await tx.ciRelationship.findUnique({ where: { id: relId }, include: { type: true, from: true, to: true } });
    if (!rel) throw new CmdbError("That relationship is already gone.");
    await tx.ciRelationship.delete({ where: { id: relId } });
    await audit(tx, rel.fromId, actor, "ci.unrelated", { detail: `${rel.type.name} ${rel.to.name}` });
    await audit(tx, rel.toId, actor, "ci.unrelated", { detail: `${rel.type.inverseName} ${rel.from.name}` });
  });
}

/**
 * CIs affected if `ciId` fails. Edges are loaded level by level (only those that can spread
 * impact from the current frontier), then the pure traversal orders and caps the result.
 */
export async function impactAnalysis(ciIds: string[], maxDepth = 6, maxNodes = 500) {
  const edges: Edge[] = [];
  const seen = new Set<string>();
  let frontier = [...new Set(ciIds)];
  const visited = new Set(frontier);
  for (let depth = 0; depth < maxDepth && frontier.length && visited.size < maxNodes + ciIds.length; depth++) {
    const rows = await db.ciRelationship.findMany({
      where: {
        OR: [
          { toId: { in: frontier }, type: { impactsSource: true } },
          { fromId: { in: frontier }, type: { impactsSource: false } },
        ],
        from: { isDeleted: false },
        to: { isDeleted: false },
      },
      select: { id: true, fromId: true, toId: true, type: { select: { impactsSource: true } } },
      take: 5000,
    });
    const next: string[] = [];
    for (const r of rows) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      edges.push({ fromId: r.fromId, toId: r.toId, impactsSource: r.type.impactsSource });
      const hit = r.type.impactsSource ? r.fromId : r.toId;
      if (!visited.has(hit)) {
        visited.add(hit);
        next.push(hit);
      }
    }
    frontier = next;
  }
  // Several starting CIs (a change touching many) share one result: run from a virtual root.
  const ROOT = "__root__";
  const rootEdges: Edge[] = ciIds.map((id) => ({ fromId: ROOT, toId: id, impactsSource: false }));
  const { impacted, truncated } = impactOf(ROOT, [...rootEdges, ...edges], maxDepth + 1, maxNodes + ciIds.length);
  const result = impacted.filter((i) => !ciIds.includes(i.id)).map((i) => ({ ...i, depth: i.depth - 1 }));
  const cis = await db.ci.findMany({ where: { id: { in: result.map((r) => r.id) } }, include: { ciType: { select: { name: true } } } });
  const byId = new Map(cis.map((c) => [c.id, c]));
  return { impacted: result.map((r) => ({ ...r, ci: byId.get(r.id)! })).filter((r) => r.ci), truncated };
}

/** CIs within `depth` hops (any direction), capped, with the edges between them. */
export async function neighbourhood(ciId: string, depth = 1, cap = 50) {
  const nodes = new Set([ciId]);
  let frontier = [ciId];
  type Rel = Prisma.CiRelationshipGetPayload<{ include: { type: true } }>;
  const rels = new Map<string, Rel>();
  for (let d = 0; d < depth && frontier.length && nodes.size < cap; d++) {
    const found = await db.ciRelationship.findMany({
      where: { OR: [{ fromId: { in: frontier } }, { toId: { in: frontier } }], from: { isDeleted: false }, to: { isDeleted: false } },
      include: { type: true },
      take: cap * 4,
    });
    const next: string[] = [];
    for (const r of found) {
      for (const n of [r.fromId, r.toId]) {
        if (!nodes.has(n) && nodes.size < cap) {
          nodes.add(n);
          next.push(n);
        }
      }
      if (nodes.has(r.fromId) && nodes.has(r.toId)) rels.set(r.id, r);
    }
    frontier = next;
  }
  const cis = await db.ci.findMany({ where: { id: { in: [...nodes] } }, include: { ciType: { select: { name: true } } } });
  return { cis, rels: [...rels.values()], capped: nodes.size >= cap };
}
