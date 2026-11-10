// Software licences, seat allocations, installations and compliance.
// Licence keys are secrets: never diffed into history, never exported, masked in lists.
import * as z from "zod";
import { notifyProhibited } from "./notices";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { applyRecordFields } from "@/lib/record-fields";
import { diffFields } from "@/lib/requests/history";
import { audit as assetAudit, AssetError, type AssetActor } from "./service";

type Tx = Prisma.TransactionClient;

const money = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((v, ctx) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) {
      ctx.addIssue({ code: "custom", message: "Enter an amount such as 1250.00." });
      return z.NEVER;
    }
    return new Prisma.Decimal(n.toFixed(2));
  });

export const LicenseSchema = z.object({
  softwareId: z.string({ error: "Choose the software." }).min(1, { error: "Choose the software." }),
  name: z.string().trim().min(1, { error: "Enter a name." }).max(200),
  licenseType: z.enum(["PER_SEAT", "VOLUME", "SITE", "SUBSCRIPTION"]).default("PER_SEAT"),
  /** The licence type from Setup; when set, the kind above follows from it. */
  licenseTypeId: z.string().min(1).nullish(),
  seats: z.coerce.number().int().min(0).max(1_000_000).nullish(),
  licenseKey: z.string().trim().max(2000).nullish(),
  purchaseDate: z.coerce.date().nullish(),
  expiresAt: z.coerce.date().nullish(),
  cost: money,
  vendorId: z.string().min(1).nullish(),
  /** The contract the licence is bought under. */
  contractId: z.string().min(1).nullish(),
  notes: z.string().trim().max(5000).nullish(),
  /** An organisation licence covers the whole organisation (and has no site). */
  isOrganization: z.boolean().default(false),
  siteId: z.string().min(1).nullish(),
  /** The department it was purchased for. */
  departmentId: z.string().min(1).nullish(),
  renewalType: z.enum(["MONTHLY", "QUARTERLY", "BIANNUAL", "ANNUAL", "CUSTOM"]).nullish(),
});
export type LicenseInput = z.input<typeof LicenseSchema>;

export const RENEWAL_LABELS = { MONTHLY: "Monthly", QUARTERLY: "Quarterly", BIANNUAL: "Biannual", ANNUAL: "Annual", CUSTOM: "Custom" } as const;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  softwareId: { label: "Software", ref: "software" },
  name: { label: "Name" },
  licenseType: { label: "Counting" },
  licenseTypeId: { label: "Licence type", ref: "softwareLicenseType" },
  seats: { label: "Seats" },
  purchaseDate: { label: "Purchased" },
  expiresAt: { label: "Expires" },
  cost: { label: "Cost" },
  vendorId: { label: "Vendor", ref: "vendor" },
  contractId: { label: "Contract", ref: "contract" },
  notes: { label: "Notes" },
  isOrganization: { label: "Organisation licence" },
  siteId: { label: "Allocated to site", ref: "site" },
  departmentId: { label: "Purchased for", ref: "department" },
  renewalType: { label: "Renewal type" },
};

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new AssetError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

async function licenseAudit(tx: Tx, id: string, actor: AssetActor, action: string, changes?: object) {
  await tx.auditLog.create({
    data: { actorId: actor.id, actorType: actor.type, action, entityType: "SoftwareLicense", entityId: id, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined },
  });
}

/** How a Setup licence type counts: unlimited installations are a site licence, volume ones a volume licence, the rest per seat. */
export function kindForLicenseType(t: { installations: string; isPerpetual: boolean }): "PER_SEAT" | "VOLUME" | "SITE" | "SUBSCRIPTION" {
  if (t.installations === "UNLIMITED") return "SITE";
  if (t.installations === "VOLUME") return "VOLUME";
  return "PER_SEAT";
}

/** Licence types to offer on the licence form: active ones, plus the licence's current one. */
export async function licenseTypeOptions(currentId?: string | null) {
  const rows = await db.softwareLicenseType.findMany({
    where: { OR: [{ isActive: true }, ...(currentId ? [{ id: currentId }] : [])] },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { manufacturer: { select: { name: true } } },
  });
  return rows.map((t) => ({ value: t.id, label: t.manufacturer ? `${t.name} (${t.manufacturer.name})` : t.name }));
}

/** Shows only the last four characters. */
export const maskKey = (key: string | null) => (key ? `••••${key.slice(-4)}` : null);

export async function saveLicense(id: string | null, input: LicenseInput, actor: AssetActor, options: { custom?: Record<string, unknown> } = {}) {
  const data = parse(LicenseSchema, input);
  // An organisation licence is not tied to a site.
  if (data.isOrganization) data.siteId = null;
  if (data.purchaseDate && data.expiresAt && data.expiresAt < data.purchaseDate) {
    throw new AssetError("The expiry date is before the purchase date.", { expiresAt: ["Before the purchase date."] });
  }
  if (data.contractId && !(await db.contract.findFirst({ where: { id: data.contractId, isDeleted: false }, select: { id: true } }))) {
    throw new AssetError("Choose a contract.", { contractId: ["Choose a contract."] });
  }
  if (data.licenseTypeId) {
    const [type, software, existing] = await Promise.all([
      db.softwareLicenseType.findUnique({ where: { id: data.licenseTypeId } }),
      db.software.findUnique({ where: { id: data.softwareId }, select: { manufacturerId: true } }),
      id ? db.softwareLicense.findUnique({ where: { id }, select: { licenseTypeId: true } }) : null,
    ]);
    // An inactive type stays on licences that already have it but cannot be picked anew.
    if (!type || (!type.isActive && existing?.licenseTypeId !== type.id)) throw new AssetError("Choose a licence type.", { licenseTypeId: ["Choose a licence type."] });
    if (type.manufacturerId && software && software.manufacturerId !== type.manufacturerId) {
      throw new AssetError("That licence type belongs to another manufacturer.", { licenseTypeId: ["For another manufacturer's software."] });
    }
    data.licenseType = kindForLicenseType(type);
    // A single-installation type is one seat unless a count is given.
    if (type.installations === "SINGLE" && (data.seats === null || data.seats === undefined)) data.seats = 1;
    if (type.installations === "UNLIMITED") data.seats = null;
  }
  return db.$transaction(async (tx) => {
    if (!id) {
      const cf = await applyRecordFields(tx, "LICENSE", options.custom, {});
      if (cf?.errors) throw new AssetError("Check the highlighted fields.", cf.errors);
      const created = await tx.softwareLicense.create({ data: { ...data, customFields: cf?.values ?? {} } });
      await licenseAudit(tx, created.id, actor, "license.created");
      return created;
    }
    const current = await tx.softwareLicense.findUnique({ where: { id }, include: { _count: { select: { allocations: true } } } });
    if (!current) throw new AssetError("That licence no longer exists.");
    if (data.seats !== null && data.seats !== undefined && data.seats < current._count.allocations) {
      throw new AssetError(`${current._count.allocations} seats are in use. Release some before lowering the count.`, { seats: ["Fewer than the seats in use."] });
    }
    // An empty key field means "keep the stored key"; the form never shows the real value.
    const keyChanged = Boolean(data.licenseKey) && data.licenseKey !== current.licenseKey;
    const next = { ...data, licenseKey: data.licenseKey ? data.licenseKey : current.licenseKey };
    const changes = await diffFields(tx, TRACKED, current, next);
    const cf = await applyRecordFields(tx, "LICENSE", options.custom, current.customFields);
    if (cf?.errors) throw new AssetError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    const updated = await tx.softwareLicense.update({ where: { id }, data: { ...next, ...(cf?.changes.length ? { customFields: cf.values } : {}) } });
    if (changes.length || keyChanged) await licenseAudit(tx, id, actor, "license.updated", { changes, ...(keyChanged ? { detail: "Licence key changed" } : {}) });
    return updated;
  });
}

export async function deleteLicense(id: string, actor: AssetActor) {
  await db.$transaction(async (tx) => {
    const lic = await tx.softwareLicense.findUnique({ where: { id }, select: { name: true } });
    if (!lic) throw new AssetError("That licence no longer exists.");
    await tx.softwareLicense.delete({ where: { id } });
    await licenseAudit(tx, id, actor, "license.deleted", { detail: lic.name });
  });
}

/**
 * Adds a downgrade right: installations of another software title may use this licence. The
 * key, like the licence's own, never goes into history.
 */
export async function addDowngrade(licenseId: string, softwareId: string, licenseKey: string | null, actor: AssetActor) {
  const [lic, software] = await Promise.all([
    db.softwareLicense.findUnique({ where: { id: licenseId }, select: { softwareId: true } }),
    db.software.findUnique({ where: { id: softwareId }, select: { name: true, isActive: true } }),
  ]);
  if (!lic) throw new AssetError("That licence no longer exists.");
  if (!software?.isActive) throw new AssetError("Choose the software.", { softwareId: ["Choose the software."] });
  if (lic.softwareId === softwareId) throw new AssetError("That is the licence's own software.", { softwareId: ["The licence already covers it."] });
  const key = licenseKey?.trim().slice(0, 2000) || null;
  await db.$transaction(async (tx) => {
    const exists = await tx.licenseDowngrade.findUnique({ where: { licenseId_softwareId: { licenseId, softwareId } }, select: { id: true } });
    if (exists) throw new AssetError("That software is already listed.", { softwareId: ["Already listed."] });
    await tx.licenseDowngrade.create({ data: { licenseId, softwareId, licenseKey: key } });
    await licenseAudit(tx, licenseId, actor, "license.downgrade_added", { detail: software.name });
  });
}

export async function removeDowngrade(downgradeId: string, actor: AssetActor) {
  await db.$transaction(async (tx) => {
    const d = await tx.licenseDowngrade.findUnique({ where: { id: downgradeId }, include: { software: { select: { name: true } } } });
    if (!d) return;
    await tx.licenseDowngrade.delete({ where: { id: downgradeId } });
    await licenseAudit(tx, d.licenseId, actor, "license.downgrade_removed", { detail: d.software.name });
  });
}

/** Gives one seat to an asset or a person. Refuses when every seat is taken or the licence has expired. */
export async function allocateSeat(licenseId: string, target: { assetId?: string; userId?: string }, actor: AssetActor) {
  if (Boolean(target.assetId) === Boolean(target.userId)) throw new AssetError("Choose an asset or a person.");
  await db.$transaction(async (tx) => {
    // Lock the licence row so two allocations cannot both take the last seat.
    await tx.$queryRaw`SELECT id FROM "SoftwareLicense" WHERE id = ${licenseId} FOR UPDATE`;
    const lic = await tx.softwareLicense.findUnique({ where: { id: licenseId }, include: { _count: { select: { allocations: true } } } });
    if (!lic) throw new AssetError("That licence no longer exists.");
    if (lic.expiresAt && lic.expiresAt < new Date()) throw new AssetError("This licence has expired.");
    if (lic.seats !== null && lic._count.allocations >= lic.seats) throw new AssetError("Every seat on this licence is in use.");
    const exists = await tx.licenseAllocation.findFirst({ where: { licenseId, ...(target.assetId ? { assetId: target.assetId } : { userId: target.userId }) } });
    if (exists) throw new AssetError("That one already has a seat on this licence.");
    await tx.licenseAllocation.create({ data: { licenseId, assetId: target.assetId ?? null, userId: target.userId ?? null } });
    await licenseAudit(tx, licenseId, actor, "license.seat_allocated");
    if (target.assetId) await assetAudit(tx, target.assetId, actor, "asset.license_allocated", { detail: lic.name });
  });
}

export async function releaseSeat(allocationId: string, actor: AssetActor) {
  await db.$transaction(async (tx) => {
    const a = await tx.licenseAllocation.findUnique({ where: { id: allocationId }, include: { license: { select: { name: true } } } });
    if (!a) throw new AssetError("That seat is already free.");
    await tx.licenseAllocation.delete({ where: { id: allocationId } });
    await licenseAudit(tx, a.licenseId, actor, "license.seat_released");
    if (a.assetId) await assetAudit(tx, a.assetId, actor, "asset.license_released", { detail: a.license.name });
  });
}

export async function recordInstallation(assetId: string, softwareId: string, version: string | null, actor: AssetActor) {
  await db.$transaction(async (tx) => {
    const sw = await tx.software.findUnique({ where: { id: softwareId }, select: { name: true, type: true } });
    if (!sw) throw new AssetError("Choose the software.");
    const known = await tx.softwareInstallation.findUnique({ where: { softwareId_assetId: { softwareId, assetId } }, select: { id: true } });
    await tx.softwareInstallation.upsert({
      where: { softwareId_assetId: { softwareId, assetId } },
      update: { version: version?.slice(0, 60) || null },
      create: { softwareId, assetId, version: version?.slice(0, 60) || null, installedAt: new Date() },
    });
    await assetAudit(tx, assetId, actor, "asset.software_added", { detail: `${sw.name}${version ? ` ${version}` : ""}` });
    // A new installation of prohibited software (not a version update of one already known).
    if (!known && sw.type === "PROHIBITED") {
      const asset = await tx.asset.findUniqueOrThrow({ where: { id: assetId }, select: { id: true, tag: true, name: true, userId: true } });
      await notifyProhibited(tx, asset, [sw.name], actor.id);
    }
  });
}

export async function removeInstallation(installationId: string, actor: AssetActor) {
  await db.$transaction(async (tx) => {
    const i = await tx.softwareInstallation.findUnique({ where: { id: installationId }, include: { software: { select: { name: true } } } });
    if (!i) throw new AssetError("Already removed.");
    await tx.softwareInstallation.delete({ where: { id: installationId } });
    await assetAudit(tx, i.assetId, actor, "asset.software_removed", { detail: i.software.name });
  });
}

export type ComplianceRow = {
  id: string;
  name: string;
  type: "LICENSED" | "FREEWARE" | "PROHIBITED";
  /** null = unlimited (a site licence or a licence without a seat count). */
  seats: number | null;
  allocated: number;
  installed: number;
  /** Installations covered by other software's licences through downgrade rights. */
  covered: number;
  status: "OK" | "UNDER_LICENSED" | "SPARE" | "PROHIBITED_INSTALLED" | "NO_LICENCE";
};

/**
 * Seats bought (unexpired licences only) against seats given and installations found. A
 * title's installations use its own licences first; seats those leave free can cover other
 * titles the licence has downgrade rights to, in the order the rights were added, so no seat
 * counts twice.
 */
export async function complianceReport(now = new Date()): Promise<ComplianceRow[]> {
  const software = await db.software.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    include: {
      licenses: { include: { _count: { select: { allocations: true } } } },
      _count: { select: { installations: { where: { asset: { isDeleted: false } } } } },
    },
  });
  const isLive = (l: { expiresAt: Date | null }) => !l.expiresAt || l.expiresAt >= now;
  const downgrades = await db.licenseDowngrade.findMany({
    where: { license: { OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] } },
    orderBy: { createdAt: "asc" },
    select: { licenseId: true, softwareId: true },
  });

  // Seats each licence has left after its own title's installations (Infinity: unlimited).
  const left = new Map<string, number>();
  const uncovered = new Map<string, number>();
  for (const s of software) {
    let need = s._count.installations;
    const live = s.licenses.filter(isLive).sort((a, b) => (a.seats === null ? 1 : 0) - (b.seats === null ? 1 : 0));
    for (const l of live) {
      const cap = l.seats === null ? Infinity : l.seats;
      const take = Math.min(need, cap);
      need -= take;
      left.set(l.id, cap - take);
    }
    uncovered.set(s.id, need);
  }
  const licensed = new Set(software.filter((s) => s.type === "LICENSED").map((s) => s.id));
  const covered = new Map<string, number>();
  for (const d of downgrades) {
    const need = licensed.has(d.softwareId) ? (uncovered.get(d.softwareId) ?? 0) : 0;
    const cap = left.get(d.licenseId) ?? 0;
    const take = Math.min(need, cap);
    if (!take) continue;
    uncovered.set(d.softwareId, need - take);
    left.set(d.licenseId, cap - take);
    covered.set(d.softwareId, (covered.get(d.softwareId) ?? 0) + take);
  }

  return software.map((s) => {
    const live = s.licenses.filter(isLive);
    const seats = live.some((l) => l.seats === null) ? null : live.reduce((n, l) => n + (l.seats ?? 0), 0);
    const allocated = live.reduce((n, l) => n + l._count.allocations, 0);
    const installed = s._count.installations;
    const byDowngrade = covered.get(s.id) ?? 0;
    const own = installed - byDowngrade;
    let status: ComplianceRow["status"] = "OK";
    if (s.type === "PROHIBITED") status = installed ? "PROHIBITED_INSTALLED" : "OK";
    else if (s.type === "LICENSED") {
      if (!live.length) status = own ? "NO_LICENCE" : "OK";
      else if (seats !== null && own > seats) status = "UNDER_LICENSED";
      else if (seats !== null && seats > own && seats > allocated) status = "SPARE";
    }
    return { id: s.id, name: s.name, type: s.type, seats, allocated, installed, covered: byDowngrade, status };
  });
}
