// CMDB baselines (CMDB > Baseline configurations). A configuration says which CIs a baseline
// captures: CIs of some types (and the types under them), or the CIs a business view draws.
// Taking a baseline copies those CIs' fields and relationships as they are, so later
// baselines, or the CIs as they are now, can be compared with it.
//
// A baseline captures every matching CI, whoever takes it, so it does not depend on the
// person's access. Everything read back goes through the reader's access instead: the CIs
// listed and counted, and the CIs at the far end of each relationship. Deleted CIs stay in
// (a CI deleted since a baseline is the change people most need to see).
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";
import {
  compareBaselines,
  describeCondition,
  MAX_BASELINE_CIS,
  readFields,
  readRelationships,
  snapshotFields,
  snapshotRelationships,
  typeAndAbove,
  typeAndBelow,
  type BaselineCondition,
  type CapturedCi,
  type CiForSnapshot,
  type SnapFieldDef,
  type Snapshot,
} from "./baseline-diff";
import { businessViewWhereFor, canManageViews, ciDistribution, viewGraphFor, viewGraphIn } from "./business-views";
import { ciWhereFor, CmdbError, type CmdbActor } from "./service";

export const MAX_CONDITIONS = 10;
/** Relationship rows read for one capture, all CIs together. */
const MAX_RELATIONSHIP_ROWS = 100_000;
/** Captured CIs written per insert. */
const INSERT_CHUNK = 200;
export const KIND_LABELS = { CONFIGURATION: "Configuration based", BUSINESS_VIEW: "Business view based" } as const;
export type BaselineKindKey = keyof typeof KIND_LABELS;

/** Configurations a person may see: all of them, except those built on a view hidden from them. */
export function baselineConfigWhereFor(user: ScopedUser): Prisma.BaselineConfigurationWhereInput | null {
  const views = businessViewWhereFor(user);
  if (!views) return null;
  return { OR: [{ kind: "CONFIGURATION" }, { businessViewId: null }, { businessView: views }] };
}

/** Making, changing and taking baselines: anyone who may change CIs, as for business views. */
export const canManageBaselines = canManageViews;

/** Captured CIs a person may see, deleted ones included. */
export const capturedCiWhereFor = (user: ScopedUser) => ciWhereFor(user, "view", { includeDeleted: true });

// A block with no CI type passes here; saving says which block needs one.
const ConditionSchema = z.object({
  ciTypeId: z.string().trim().max(64),
  stateId: z.string().trim().max(64).nullish(),
  siteId: z.string().trim().max(64).nullish(),
  nameContains: z.string().trim().max(100).nullish(),
});

export const ConfigSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(120, { error: "Keep the name under 120 characters." }),
  description: z.string().trim().max(2000, { error: "Keep the description under 2000 characters." }).nullish(),
  kind: z.enum(["CONFIGURATION", "BUSINESS_VIEW"], { error: "Choose a baseline type." }),
  conditions: z.array(ConditionSchema).max(MAX_CONDITIONS, { error: `Use at most ${MAX_CONDITIONS} CI types.` }).default([]),
  businessViewId: z.string().trim().max(64).nullish(),
});
export type ConfigInput = z.input<typeof ConfigSchema>;

export const BaselineSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(120, { error: "Keep the name under 120 characters." }),
  description: z.string().trim().max(2000, { error: "Keep the description under 2000 characters." }).nullish(),
});

/** Stored conditions, keeping only well-formed blocks. */
export function readConditions(json: unknown): BaselineCondition[] {
  if (!Array.isArray(json)) return [];
  const out: BaselineCondition[] = [];
  for (const raw of json.slice(0, MAX_CONDITIONS)) {
    const r = ConditionSchema.safeParse(raw);
    if (!r.success || !r.data.ciTypeId) continue;
    const { ciTypeId, stateId, siteId, nameContains } = r.data;
    out.push({ ciTypeId, ...(stateId ? { stateId } : {}), ...(siteId ? { siteId } : {}), ...(nameContains ? { nameContains } : {}) });
  }
  return out;
}

function fieldErrors(error: z.ZodError) {
  return z.flattenError(error).fieldErrors as Record<string, string[]>;
}

async function audit(tx: Prisma.TransactionClient | typeof db, id: string, actor: CmdbActor, action: string, changes?: object) {
  await tx.auditLog.create({
    data: { actorId: actor.id, actorType: actor.type, action, entityType: "BaselineConfiguration", entityId: id, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined },
  });
}

/** Names for describing conditions. */
export async function conditionNames() {
  const [types, states, sites] = await Promise.all([
    db.ciType.findMany({ select: { id: true, name: true } }),
    db.ciState.findMany({ select: { id: true, name: true } }),
    db.site.findMany({ select: { id: true, name: true } }),
  ]);
  return { types: new Map(types.map((t) => [t.id, t.name])), states: new Map(states.map((s) => [s.id, s.name])), sites: new Map(sites.map((s) => [s.id, s.name])) };
}

/** What a configuration covers, in words, one line per block (or the view's name). */
export async function describeConfiguration(config: { kind: BaselineKindKey; conditions: unknown; businessView: { name: string } | null }) {
  if (config.kind === "BUSINESS_VIEW") return [config.businessView ? `The CIs the business view “${config.businessView.name}” draws` : "Its business view was deleted"];
  const names = await conditionNames();
  return readConditions(config.conditions).map((c) => describeCondition(c, names));
}

/**
 * Checks and saves a configuration. Every CI type, state and site named must exist; a view
 * must be one `user` can see.
 */
export async function saveConfiguration(user: ScopedUser, id: string | null, input: ConfigInput, actor: CmdbActor) {
  const r = ConfigSchema.safeParse(input);
  if (!r.success) {
    // Name every problem at once: the blocks too, not only the field zod stopped at.
    const errors = fieldErrors(r.error);
    const blocks = Array.isArray(input.conditions) ? input.conditions : [];
    if (input.kind !== "BUSINESS_VIEW" && !errors.conditions && (!blocks.length || blocks.some((c) => !c?.ciTypeId?.trim()))) errors.conditions = ["Choose a CI type in every block."];
    throw new CmdbError("Check the highlighted fields.", errors);
  }
  const data = r.data;
  const conditions = readConditions(data.conditions);
  const errors: Record<string, string[]> = {};
  if (data.kind === "CONFIGURATION") {
    if (!conditions.length || conditions.length !== data.conditions.length) errors.conditions = ["Choose a CI type in every block."];
    else {
      const [types, states, sites] = await Promise.all([
        db.ciType.count({ where: { id: { in: [...new Set(conditions.map((c) => c.ciTypeId))] } } }),
        db.ciState.count({ where: { id: { in: [...new Set(conditions.flatMap((c) => (c.stateId ? [c.stateId] : [])))] } } }),
        db.site.count({ where: { id: { in: [...new Set(conditions.flatMap((c) => (c.siteId ? [c.siteId] : [])))] } } }),
      ]);
      const want = (key: "ciTypeId" | "stateId" | "siteId") => new Set(conditions.flatMap((c) => (c[key] ? [c[key]] : []))).size;
      if (types !== want("ciTypeId") || states !== want("stateId") || sites !== want("siteId")) errors.conditions = ["A CI type, state or site picked no longer exists. Pick again."];
    }
  }
  let viewName: string | null = null;
  if (data.kind === "BUSINESS_VIEW") {
    const where = businessViewWhereFor(user);
    const view = data.businessViewId && where ? await db.businessView.findFirst({ where: { AND: [where, { id: data.businessViewId }] }, select: { name: true } }) : null;
    if (!view) errors.businessViewId = ["Choose a business view."];
    viewName = view?.name ?? null;
  }
  const clash = await db.baselineConfiguration.findFirst({ where: { name: { equals: data.name, mode: "insensitive" }, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
  if (clash) errors.name = ["Another baseline configuration has this name."];
  if (Object.keys(errors).length) throw new CmdbError("Check the highlighted fields.", errors);

  const row = {
    name: data.name,
    description: data.description || null,
    kind: data.kind,
    conditions: (data.kind === "CONFIGURATION" ? conditions : []) as Prisma.InputJsonValue,
    businessViewId: data.kind === "BUSINESS_VIEW" ? data.businessViewId! : null,
    updatedById: actor.id,
  };
  return db.$transaction(async (tx) => {
    if (!id) {
      const config = await tx.baselineConfiguration.create({ data: { ...row, createdById: actor.id } });
      await audit(tx, config.id, actor, "baselineConfig.created", { detail: KIND_LABELS[data.kind] });
      return config;
    }
    const current = await tx.baselineConfiguration.findUnique({ where: { id }, include: { businessView: { select: { name: true } } } });
    if (!current) throw new CmdbError("That baseline configuration no longer exists.");
    const changes = [
      ...(current.name !== row.name ? [{ field: "name", label: "Name", from: current.name, to: row.name }] : []),
      ...((current.description ?? null) !== row.description ? [{ field: "description", label: "Description", from: current.description, to: row.description }] : []),
      ...(current.kind !== row.kind ? [{ field: "kind", label: "Baseline type", from: KIND_LABELS[current.kind], to: KIND_LABELS[row.kind] }] : []),
      ...(current.businessViewId !== row.businessViewId ? [{ field: "businessViewId", label: "Business view", from: current.businessView?.name ?? null, to: viewName }] : []),
      ...(JSON.stringify(readConditions(current.conditions)) !== JSON.stringify(row.conditions) ? [{ field: "conditions", label: "CI types", from: null, to: "Changed" }] : []),
    ];
    if (!changes.length) return current;
    const config = await tx.baselineConfiguration.update({ where: { id }, data: row });
    await audit(tx, id, actor, "baselineConfig.updated", { changes });
    return config;
  });
}

/** Turns baseline creation on or off. */
export async function setBaselineCreation(id: string, on: boolean, actor: CmdbActor) {
  await db.$transaction(async (tx) => {
    const current = await tx.baselineConfiguration.findUnique({ where: { id }, select: { isEnabled: true } });
    if (!current) throw new CmdbError("That baseline configuration no longer exists.");
    if (current.isEnabled === on) return;
    await tx.baselineConfiguration.update({ where: { id }, data: { isEnabled: on, updatedById: actor.id } });
    await audit(tx, id, actor, on ? "baselineConfig.enabled" : "baselineConfig.disabled");
  });
}

/** Deletes a configuration and its baselines; the CIs stay as they are. */
export async function deleteConfiguration(id: string, actor: CmdbActor) {
  await db.$transaction(async (tx) => {
    const config = await tx.baselineConfiguration.findUnique({ where: { id }, select: { name: true, _count: { select: { baselines: true } } } });
    if (!config) throw new CmdbError("That baseline configuration is already gone.");
    await tx.baselineConfiguration.delete({ where: { id } });
    await audit(tx, id, actor, "baselineConfig.deleted", { detail: `${config.name} (${config._count.baselines} ${config._count.baselines === 1 ? "baseline" : "baselines"})` });
  });
}

// Matching --------------------------------------------------------------------------

/** CIs matching any block: its type or one under it, and every limit the block sets. */
export function conditionsWhere(conditions: BaselineCondition[], types: { id: string; parentId: string | null }[]): Prisma.CiWhereInput {
  if (!conditions.length) return { id: { in: [] } };
  return {
    OR: conditions.map((c) => ({
      AND: [
        { ciTypeId: { in: typeAndBelow(types, c.ciTypeId) } },
        c.stateId ? { stateId: c.stateId } : {},
        c.siteId ? { siteId: c.siteId } : {},
        c.nameContains ? { name: { contains: c.nameContains, mode: "insensitive" as const } } : {},
      ],
    })),
  };
}

type ConfigForMatch = { kind: BaselineKindKey; conditions: unknown; businessView: { baseCiId: string; expanded: string[] } | null };

/** The CIs a baseline would capture now (every CI in the CMDB, not one person's share). */
async function matchingCiIds(config: ConfigForMatch): Promise<string[]> {
  if (config.kind === "BUSINESS_VIEW") {
    if (!config.businessView) throw new CmdbError("This configuration's business view was deleted. Edit it and pick another view.");
    return (await viewGraphIn({ isDeleted: false }, config.businessView)).graph.nodes;
  }
  const types = await db.ciType.findMany({ select: { id: true, parentId: true } });
  const rows = await db.ci.findMany({ where: { AND: [{ isDeleted: false }, conditionsWhere(readConditions(config.conditions), types)] }, select: { id: true }, take: MAX_BASELINE_CIS + 1 });
  return rows.map((r) => r.id);
}

export type PreviewRow = { type: string; count: number; typeId: string | null };

/** "Preview CIs": how many CIs of each type the configuration covers, of those `user` can see. */
export async function previewFor(user: ScopedUser, config: ConfigForMatch & { businessViewId?: string | null }): Promise<PreviewRow[]> {
  const scope = ciWhereFor(user, "view");
  if (!scope) return [];
  if (config.kind === "BUSINESS_VIEW") {
    if (!config.businessView) return [];
    const { cis } = await viewGraphFor(user, config.businessView);
    return ciDistribution(cis).map((d) => ({ type: d.type, count: d.count, typeId: null }));
  }
  const types = await db.ciType.findMany({ select: { id: true, name: true, parentId: true } });
  const groups = await db.ci.groupBy({ by: ["ciTypeId"], where: { AND: [scope, conditionsWhere(readConditions(config.conditions), types)] }, _count: { _all: true } });
  const names = new Map(types.map((t) => [t.id, t.name]));
  return groups
    .map((g) => ({ type: names.get(g.ciTypeId) ?? "CI", count: g._count._all, typeId: g.ciTypeId }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

// Capturing -------------------------------------------------------------------------

/**
 * The snapshots of `ids` as they are now, deleted CIs included: fields with the additional
 * fields of each CI's type and the types above it (the highest type's first), and the
 * relationships with CIs that are not deleted.
 */
export async function snapshotsOf(ids: string[]): Promise<Map<string, CapturedCi & { isDeleted: boolean }>> {
  if (!ids.length) return new Map();
  const [cis, types, fieldRows, rels] = await Promise.all([
    db.ci.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        name: true,
        description: true,
        isDeleted: true,
        customFields: true,
        ciType: { select: { id: true, name: true } },
        state: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true } },
        managedBy: { select: { id: true, name: true } },
        site: { select: { id: true, name: true } },
        asset: { select: { id: true, tag: true } },
      },
    }),
    db.ciType.findMany({ select: { id: true, name: true, parentId: true } }),
    db.recordField.findMany({ where: { module: "CI" }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { key: true, label: true, type: true, options: true, ciTypeId: true } }),
    db.ciRelationship.findMany({
      where: { OR: [{ fromId: { in: ids } }, { toId: { in: ids } }], from: { isDeleted: false }, to: { isDeleted: false } },
      select: { fromId: true, toId: true, typeId: true, type: { select: { name: true, inverseName: true } }, from: { select: { name: true } }, to: { select: { name: true } } },
      take: MAX_RELATIONSHIP_ROWS + 1,
    }),
  ]);
  // Cutting the list would drop arbitrary relationships, which the next comparison would
  // then report as added; refuse instead.
  if (rels.length > MAX_RELATIONSHIP_ROWS) throw new CmdbError("These CIs have too many relationships to capture at once. Narrow the configuration, or split it into several.");
  const typeMap = new Map(types.map((t) => [t.id, t]));
  const typeNames = new Map(types.map((t) => [t.id, t.name]));
  const defsFor = new Map<string, SnapFieldDef[]>();
  const defs = (typeId: string) => {
    let list = defsFor.get(typeId);
    if (!list) {
      // The highest type's fields first, as the reference shows them (CMDB, Computer, Server).
      const chain = typeAndAbove(typeMap, typeId).reverse();
      list = chain.flatMap((t) => fieldRows.filter((f) => f.ciTypeId === t)) as SnapFieldDef[];
      defsFor.set(typeId, list);
    }
    return list;
  };
  const relsOf = new Map<string, typeof rels>();
  for (const r of rels) {
    for (const id of new Set([r.fromId, r.toId])) {
      const list = relsOf.get(id);
      if (list) list.push(r);
      else relsOf.set(id, [r]);
    }
  }
  const out = new Map<string, CapturedCi & { isDeleted: boolean }>();
  for (const ci of cis) {
    out.set(ci.id, {
      ciId: ci.id,
      name: ci.name,
      typeName: ci.ciType.name,
      isDeleted: ci.isDeleted,
      fields: snapshotFields(ci as CiForSnapshot, defs(ci.ciType.id), typeNames),
      relationships: snapshotRelationships(ci.id, relsOf.get(ci.id) ?? []),
    });
  }
  return out;
}

/** Takes a baseline: the next version, with every CI the configuration covers now. */
export async function captureBaseline(configId: string, input: z.input<typeof BaselineSchema>, actor: CmdbActor) {
  const r = BaselineSchema.safeParse(input);
  if (!r.success) throw new CmdbError("Check the highlighted fields.", fieldErrors(r.error));
  const config = await db.baselineConfiguration.findUnique({ where: { id: configId }, include: { businessView: { select: { baseCiId: true, expanded: true } } } });
  if (!config) throw new CmdbError("That baseline configuration no longer exists.");
  if (!config.isEnabled) throw new CmdbError("Baseline creation is turned off for this configuration. Turn it on first.");
  const ids = await matchingCiIds(config);
  if (ids.length > MAX_BASELINE_CIS) throw new CmdbError(`This configuration covers more than ${MAX_BASELINE_CIS} CIs. Narrow its conditions, or split it into several configurations.`);
  if (!ids.length) throw new CmdbError("No CIs match this configuration now, so there is nothing to capture.");
  const snaps = [...(await snapshotsOf(ids)).values()].filter((s) => !s.isDeleted);
  try {
    return await db.$transaction(async (tx) => {
      const last = await tx.baseline.findFirst({ where: { configurationId: configId }, orderBy: { version: "desc" }, select: { version: true } });
      const baseline = await tx.baseline.create({
        data: { configurationId: configId, version: (last?.version ?? 0) + 1, name: r.data.name, description: r.data.description || null, createdById: actor.id },
      });
      for (let i = 0; i < snaps.length; i += INSERT_CHUNK) {
        await tx.baselineCi.createMany({
          data: snaps.slice(i, i + INSERT_CHUNK).map((s) => ({
            baselineId: baseline.id,
            ciId: s.ciId,
            name: s.name,
            typeName: s.typeName,
            fields: s.fields as unknown as Prisma.InputJsonValue,
            relationships: s.relationships as unknown as Prisma.InputJsonValue,
          })),
        });
      }
      await audit(tx, configId, actor, "baseline.created", { detail: `Version ${baseline.version}, ${r.data.name} (${snaps.length} ${snaps.length === 1 ? "CI" : "CIs"})` });
      return { ...baseline, ciCount: snaps.length };
      // A thousand CIs with their fields take longer to write than the default five seconds.
    }, { timeout: 60_000, maxWait: 10_000 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new CmdbError("Someone took a baseline of this configuration at the same moment. Try again.");
    }
    throw err;
  }
}

// Reading ---------------------------------------------------------------------------

/** A captured CI as stored. */
export function capturedOf(row: { ciId: string; name: string; typeName: string; fields: unknown; relationships: unknown }): CapturedCi {
  return { ciId: row.ciId, name: row.name, typeName: row.typeName, fields: readFields(row.fields), relationships: readRelationships(row.relationships) };
}

/** Of `ids`, the CIs `user` may see (deleted ones too). */
export async function visibleCiIds(user: ScopedUser, ids: string[]): Promise<Set<string>> {
  const scope = capturedCiWhereFor(user);
  if (!scope || !ids.length) return new Set();
  const rows = await db.ci.findMany({ where: { AND: [scope, { id: { in: [...new Set(ids)] } }] }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}

/** The snapshot without relationships to CIs the reader may not see. */
export function withoutHidden<T extends Snapshot>(s: T, visible: Set<string>): T {
  return { ...s, relationships: s.relationships.filter((r) => visible.has(r.otherId)) };
}

/** Relationships' far ends in `snaps`, to check in one query. */
export const otherEnds = (snaps: Snapshot[]) => snaps.flatMap((s) => s.relationships.map((r) => r.otherId));

/** How many CIs of each baseline `user` can see. */
export async function visibleCounts(user: ScopedUser, baselineIds: string[]): Promise<Map<string, number>> {
  const scope = capturedCiWhereFor(user);
  if (!scope || !baselineIds.length) return new Map();
  const rows = await db.baselineCi.groupBy({ by: ["baselineId"], where: { baselineId: { in: baselineIds }, ci: scope }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.baselineId, r._count._all]));
}

/**
 * Two baselines of one configuration compared, as `user` sees them: only CIs they may see,
 * relationships only to CIs they may see. `hidden` counts the CIs left out.
 */
export async function compareVersions(user: ScopedUser, before: { id: string }, after: { id: string }) {
  const scope = capturedCiWhereFor(user);
  if (!scope) throw new CmdbError("You cannot see the CMDB.");
  const select = { ciId: true, name: true, typeName: true, fields: true, relationships: true } as const;
  const [a, b, totalA, totalB] = await Promise.all([
    db.baselineCi.findMany({ where: { baselineId: before.id, ci: scope }, select }),
    db.baselineCi.findMany({ where: { baselineId: after.id, ci: scope }, select }),
    db.baselineCi.count({ where: { baselineId: before.id } }),
    db.baselineCi.count({ where: { baselineId: after.id } }),
  ]);
  const left = a.map(capturedOf);
  const right = b.map(capturedOf);
  const visible = await visibleCiIds(user, otherEnds([...left, ...right]));
  const result = compareBaselines(
    left.map((s) => withoutHidden(s, visible)),
    right.map((s) => withoutHidden(s, visible)),
  );
  const deleted = new Set(
    (await db.ci.findMany({ where: { id: { in: [...new Set([...left, ...right].map((c) => c.ciId))] }, isDeleted: true }, select: { id: true } })).map((c) => c.id),
  );
  const ids = new Set([...a, ...b].map((r) => r.ciId));
  return { ...result, deleted, hidden: Math.max(0, totalA - a.length, totalB - b.length), shown: ids.size };
}
