// Asset service: the only code that creates or changes assets. Assignment rules, loans,
// acknowledgements and history live here.
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { collidingLines, collisionMessage, type SeenOptions } from "@/lib/edit-collisions";
import { applyRecordFields, assetFieldDefs } from "@/lib/record-fields";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { notifyBorrower, notifyDepartmentHead } from "./follow-ups";
import { AssetNoticeBatch, departmentHead, notifyAcknowledgement } from "./notices";
import { diffFields } from "@/lib/requests/history";
import { getSetting } from "@/lib/settings";
import { checkAssetMove } from "./life-cycle";
import { dayIn } from "./loan-dates";
import { appTimeZone } from "@/lib/time";

type Tx = Prisma.TransactionClient;
/** `timeZone`: the zone the person picked dates in (Phase 335: a loan's History names its due day in it; else the desk's). */
export type AssetActor = { id: string | null; name: string; type: "user" | "system"; timeZone?: string };

export class AssetError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const optId = z.string().min(1).nullish();
const optText = (max: number) => z.string().trim().max(max).nullish();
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

export const AssetSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(200),
  tag: optText(60),
  serialNumber: optText(120),
  productId: z.string({ error: "Choose a product." }).min(1, { error: "Choose a product." }),
  stateId: optId,
  siteId: optId,
  location: optText(200),
  departmentId: optId,
  userId: optId,
  parentId: optId,
  vendorId: optId,
  purchaseDate: z.coerce.date().nullish(),
  purchaseCost: money,
  usefulLifeMonths: z.coerce.number().int().min(1).max(600).nullish(),
  depreciationMethod: z.enum(["STRAIGHT_LINE", "DECLINING_BALANCE", "SUM_OF_YEARS"]).optional(),
  salvageValue: money,
  warrantyExpiry: z.coerce.date().nullish(),
  hostname: optText(120),
  ipAddress: optText(64),
  macAddress: optText(64),
  notes: optText(10_000),
});
export type AssetInput = z.input<typeof AssetSchema>;
type AssetData = z.infer<typeof AssetSchema>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  name: { label: "Name" },
  tag: { label: "Tag" },
  serialNumber: { label: "Serial number" },
  productId: { label: "Product", ref: "product" },
  stateId: { label: "State", ref: "assetState" },
  siteId: { label: "Site", ref: "site" },
  location: { label: "Location" },
  departmentId: { label: "Department", ref: "department" },
  userId: { label: "Assigned to", ref: "user" },
  parentId: { label: "Part of", ref: "asset" },
  vendorId: { label: "Vendor", ref: "vendor" },
  purchaseDate: { label: "Purchase date" },
  purchaseCost: { label: "Purchase cost" },
  usefulLifeMonths: { label: "Useful life (months)" },
  depreciationMethod: { label: "Depreciation" },
  salvageValue: { label: "Salvage value" },
  warrantyExpiry: { label: "Warranty ends" },
  hostname: { label: "Host name" },
  ipAddress: { label: "IP address" },
  macAddress: { label: "MAC address" },
  notes: { label: "Notes" },
};

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new AssetError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

export async function audit(tx: Tx | typeof db, assetId: string, actor: AssetActor, action: string, changes?: object) {
  await tx.auditLog.create({
    data: { actorId: actor.id, actorType: actor.type, action, entityType: "Asset", entityId: assetId, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined },
  });
}

async function stateByKey(tx: Tx, key: string) {
  const s = await tx.assetState.findUnique({ where: { systemKey: key } });
  if (!s) throw new AssetError(`The "${key}" asset state is missing. Ask an administrator to restore it.`);
  return s;
}

async function nextTag(tx: Tx) {
  const { tagPrefix } = await getSetting("assets", tx);
  for (let i = 0; i < 20; i++) {
    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('asset_tag_seq')`;
    const tag = `${tagPrefix}${nextval}`;
    // Skip numbers already used by hand-entered or imported tags.
    if (!(await tx.asset.findUnique({ where: { tag }, select: { id: true } }))) return tag;
  }
  throw new AssetError("Could not find a free asset tag. Enter one by hand.");
}

/**
 * Applies the assignment rules to the merged record and returns the state to store:
 * assigning puts an asset in use, removing the user puts an in-use asset back in store,
 * and disposed or expired assets cannot be assigned.
 */
async function resolveState(tx: Tx, before: { userId: string | null; stateId: string | null }, after: { userId: string | null; stateId: string | null }) {
  const keyOf = async (id: string | null) => (id ? ((await tx.assetState.findUnique({ where: { id } }))?.systemKey ?? null) : null);
  let stateId = after.stateId;
  const assigning = after.userId && after.userId !== before.userId;
  // Only an asset in store (or a new one) moves to in use by itself; other states stay as set.
  if (assigning && (!stateId || (await keyOf(stateId)) === "in_store")) stateId = (await stateByKey(tx, "in_use")).id;
  if (!after.userId && before.userId && (await keyOf(stateId)) === "in_use") stateId = (await stateByKey(tx, "in_store")).id;
  if (!stateId) stateId = (await stateByKey(tx, after.userId ? "in_use" : "in_store")).id;
  const key = await keyOf(stateId);
  if (after.userId && (key === "disposed" || key === "expired")) {
    throw new AssetError("A disposed or expired asset cannot be assigned to anyone.", { userId: ["Not for a disposed or expired asset."] });
  }
  return stateId;
}

async function checkParent(tx: Tx, id: string | null, parentId: string | null | undefined) {
  if (!parentId) return;
  if (parentId === id) throw new AssetError("An asset cannot be part of itself.", { parentId: ["Choose another asset."] });
  // Walk up the chain to refuse loops.
  let cursor: string | null = parentId;
  for (let i = 0; cursor && i < 50; i++) {
    const p: { parentId: string | null; isDeleted: boolean } | null = await tx.asset.findUnique({ where: { id: cursor }, select: { parentId: true, isDeleted: true } });
    if (!p || p.isDeleted) throw new AssetError("That parent asset no longer exists.", { parentId: ["Choose another asset."] });
    if (p.parentId === id && id) throw new AssetError("That would make the asset part of its own component.", { parentId: ["Choose another asset."] });
    cursor = p.parentId;
  }
}

async function requestAcknowledgement(tx: Tx, asset: { id: string; name: string; tag: string }, userId: string, actor: AssetActor) {
  if (!(await getSetting("assets", tx)).askAcknowledgement) return;
  await tx.assetAcknowledgement.deleteMany({ where: { assetId: asset.id, status: "PENDING" } });
  await tx.assetAcknowledgement.create({ data: { assetId: asset.id, userId } });
  const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true, name: true, isActive: true } });
  if (!user?.isActive || userId === actor.id) return;
  const url = `${appUrl()}/portal/assets`;
  await notifyEvent(tx, "asset.assigned.user", { "asset.list": `${asset.tag} ${asset.name}`, "user.name": user.name }, [user.email], { entityType: "Asset", entityId: asset.id, link: { label: "Confirm receipt", url } });
}

/**
 * Asks one person to confirm several assets at once, with a single email (bulk assign).
 * Pending confirmations for those assets are replaced.
 */
export async function requestAcknowledgements(assets: { id: string; name: string; tag: string }[], userId: string, actor: AssetActor) {
  if (!assets.length || !(await getSetting("assets")).askAcknowledgement) return;
  await db.$transaction(async (tx) => {
    const ids = assets.map((a) => a.id);
    await tx.assetAcknowledgement.deleteMany({ where: { assetId: { in: ids }, status: "PENDING" } });
    await tx.assetAcknowledgement.createMany({ data: ids.map((assetId) => ({ assetId, userId })) });
    const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true, name: true, isActive: true } });
    if (!user?.isActive || userId === actor.id) return;
    const url = `${appUrl()}/portal/assets`;
    await notifyEvent(tx, "asset.assigned.user", { "asset.list": assets.map((a) => `${a.tag} ${a.name}`).join("\n"), "user.name": user.name }, [user.email], { entityType: "Asset", entityId: assets[0].id, link: { label: "Confirm receipt", url } });
  });
}

async function checkUnique(tx: Tx, id: string | null, data: Partial<AssetData>) {
  const errors: Record<string, string[]> = {};
  if (data.tag) {
    const other = await tx.asset.findUnique({ where: { tag: data.tag }, select: { id: true } });
    if (other && other.id !== id) errors.tag = ["Another asset has this tag."];
  }
  if (data.serialNumber) {
    const other = await tx.asset.findUnique({ where: { serialNumber: data.serialNumber }, select: { id: true } });
    if (other && other.id !== id) errors.serialNumber = ["Another asset has this serial number."];
  }
  if (Object.keys(errors).length) throw new AssetError(Object.values(errors).flat().join(" "), errors);
}

export type WriteOptions = {
  /** Ask a newly assigned person to confirm receipt (and email them). Default true. */
  acknowledge?: boolean;
  /** The caller asks for the confirmation afterwards (bulk assign), so no "assigned" mail. */
  confirmLater?: boolean;
  /** Gathers the asset rules' mails for the whole operation; sent at once when left out. */
  notices?: AssetNoticeBatch;
  /** Additional-field values from the asset form (see record-fields). */
  custom?: Record<string, unknown>;
  /**
   * The product type whose fields the form showed (none: only the fields for every asset). When
   * the asset's product is of another type, only the fields for every asset are taken.
   */
  customType?: string | null;
} & SeenOptions;

/**
 * The asset rules a save sets off: the person it went to (when no confirmation is asked, which
 * has its own mail), the person it was taken from, and the heads of the departments it left
 * and joined.
 */
async function noteChanges(t: Tx, before: { userId: string | null; departmentId: string | null } | null, after: { id: string; tag: string; name: string; userId: string | null; departmentId: string | null }, actor: AssetActor, options: WriteOptions) {
  const batch = options.notices ?? new AssetNoticeBatch(actor);
  if ((before?.userId ?? null) !== after.userId) {
    if (before?.userId) batch.add("asset.unassigned.user", before.userId, after);
    const confirms = (await getSetting("assets", t)).askAcknowledgement && (options.acknowledge !== false || options.confirmLater);
    if (after.userId && !confirms) batch.add("asset.assigned.notice", after.userId, after);
  }
  if ((before?.departmentId ?? null) !== after.departmentId) {
    const left = await departmentHead(t, before?.departmentId);
    if (left?.headId) batch.add("asset.department.removed", left.headId, after, left.name);
    const joined = await departmentHead(t, after.departmentId);
    if (joined?.headId) batch.add("asset.department.added", joined.headId, after, joined.name);
  }
  if (!options.notices) await batch.flush(t);
}

/** The fields to read from the form: the product's type's when the form showed them, else the shared ones. */
async function fieldsShown(t: Tx, productId: string, shownType: string | null | undefined) {
  const product = await t.product.findUnique({ where: { id: productId }, select: { productTypeId: true } });
  return assetFieldDefs(shownType && shownType === product?.productTypeId ? shownType : null, t);
}

export async function createAsset(input: AssetInput, actor: AssetActor, tx?: Tx, options: WriteOptions = {}) {
  const data = parse(AssetSchema, input);
  const run = async (t: Tx) => {
    await checkUnique(t, null, data);
    await checkParent(t, null, data.parentId);
    const cf = options.custom ? await applyRecordFields(t, "ASSET", options.custom, {}, await fieldsShown(t, data.productId, options.customType)) : null;
    if (cf?.errors) throw new AssetError("Check the highlighted fields.", cf.errors);
    const stateId = await resolveState(t, { userId: null, stateId: null }, { userId: data.userId ?? null, stateId: data.stateId ?? null });
    const asset = await t.asset.create({
      data: { ...data, customFields: cf?.values ?? {}, tag: data.tag || (await nextTag(t)), stateId, assignedAt: data.userId ? new Date() : null, createdById: actor.id },
    });
    await audit(t, asset.id, actor, "asset.created");
    if (asset.userId && options.acknowledge !== false) await requestAcknowledgement(t, asset, asset.userId, actor);
    await noteChanges(t, null, asset, actor, options);
    return asset;
  };
  return tx ? run(tx) : db.$transaction(run);
}

export async function updateAsset(id: string, patch: Partial<AssetInput>, actor: AssetActor, tx?: Tx, options: WriteOptions = {}) {
  const data = parse(AssetSchema.partial(), patch) as Partial<AssetData>;
  if ("tag" in data && !data.tag) delete data.tag;
  const run = async (t: Tx) => {
    const current = await t.asset.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new AssetError("That asset no longer exists.");
    await checkUnique(t, id, data);
    if ("parentId" in data) await checkParent(t, id, data.parentId);
    // Life cycle: a state a person picked must be an allowed move for the asset's product type.
    if (data.stateId && data.stateId !== current.stateId && actor.type !== "system") {
      const product = await t.product.findUnique({ where: { id: data.productId ?? current.productId }, select: { productTypeId: true } });
      const move = await checkAssetMove(t, { stateId: current.stateId, productTypeId: product?.productTypeId ?? null }, data.stateId, actor.id);
      if (!move.ok) throw new AssetError(move.message, move.errors);
    }
    const after = { userId: "userId" in data ? (data.userId ?? null) : current.userId, stateId: data.stateId ?? current.stateId };
    const stateId = await resolveState(t, current, after);
    // While on loan (to a person or a department) neither the user nor the state moves.
    if (after.userId !== current.userId || stateId !== current.stateId) {
      const openLoan = await t.assetLoan.findFirst({ where: { assetId: id, returnedAt: null } });
      if (openLoan) throw new AssetError("This asset is on loan. Return the loan first.");
    }
    const next = { ...data, stateId, ...(after.userId !== current.userId ? { assignedAt: after.userId ? new Date() : null } : {}) };
    const changes = await diffFields(t, TRACKED, current, next);
    const cf = options.custom ? await applyRecordFields(t, "ASSET", options.custom, current.customFields, await fieldsShown(t, data.productId ?? current.productId, options.customType)) : null;
    if (cf?.errors) throw new AssetError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    // Phase 275: what the page sent (not a state the asset takes on its own) replacing a change
    // made after the page was drawn is refused.
    if (options.unseenSince) {
      const sent = [...changes.filter((c) => c.field in data), ...(cf?.changes ?? [])];
      const lines = await collidingLines(t, "Asset", id, options.unseenSince, sent, options.zone);
      if (lines) throw new AssetError(collisionMessage("asset"), { overwrite: lines });
    }
    if (!changes.length) return current;
    const asset = await t.asset.update({ where: { id }, data: { ...next, ...(cf?.changes.length ? { customFields: cf.values } : {}) } as Prisma.AssetUncheckedUpdateInput });
    await audit(t, id, actor, "asset.updated", { changes });
    if (after.userId !== current.userId) {
      await t.assetAcknowledgement.deleteMany({ where: { assetId: id, status: "PENDING" } });
      if (after.userId && options.acknowledge !== false) await requestAcknowledgement(t, asset, after.userId, actor);
    }
    await noteChanges(t, current, asset, actor, options);
    return asset;
  };
  return tx ? run(tx) : db.$transaction(run);
}

export const assignAsset = (id: string, userId: string, actor: AssetActor) => updateAsset(id, { userId }, actor);
export const returnAsset = (id: string, actor: AssetActor) => updateAsset(id, { userId: null }, actor);

// Loans ------------------------------------------------------------------------
// Lending and returning set the asset's user directly, not through updateAsset: the loan
// rules tell the borrower, and the assigned / taken-back rules stay out of it.

/** Lends an asset to a person (`userId`) or, with `departmentId` instead, to a department. */
export async function lendAsset(id: string, userId: string | null, dueAt: Date, notes: string | null, actor: AssetActor, departmentId: string | null = null) {
  if (!(dueAt > new Date())) throw new AssetError("The return date must be in the future.", { dueAt: ["Pick a future date."] });
  if (Boolean(userId) === Boolean(departmentId)) throw new AssetError("Lend it to a person or to a department.", { borrower: ["Choose a person or a department."] });
  await db.$transaction(async (tx) => {
    const asset = await tx.asset.findUnique({ where: { id }, include: { state: true } });
    if (!asset || asset.isDeleted) throw new AssetError("That asset no longer exists.");
    if (asset.userId) throw new AssetError("Only unassigned assets can be lent. Return it first.");
    if (await tx.assetLoan.count({ where: { assetId: id, returnedAt: null } })) throw new AssetError("This asset is already on loan.");
    if (asset.state.systemKey !== "in_store") throw new AssetError("Only assets in store can be lent.");
    if (!asset.isLoanable && (await getSetting("assets", tx)).loanOnlyLoanable) throw new AssetError("Mark this asset as loanable before lending it.");
    await tx.assetLoan.create({ data: { assetId: id, userId, departmentId, dueAt, notes: notes?.slice(0, 2000) || null, loanedById: actor.id } });
    const inUse = await stateByKey(tx, "in_use");
    // A department loan leaves the asset's user and department as they are: only the loan
    // says who has it (so the "added to the department" rule stays out of it).
    await tx.asset.update({ where: { id }, data: { ...(userId ? { userId } : {}), stateId: inUse.id, assignedAt: new Date() } });
    const borrower = userId
      ? await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } })
      : await tx.department.findUniqueOrThrow({ where: { id: departmentId! }, select: { name: true } });
    await audit(tx, id, actor, "asset.lent", { detail: `To ${borrower.name}, due ${dayIn(dueAt, actor.timeZone ?? appTimeZone())}` });
    if (userId) await notifyBorrower(tx, "asset.loan.user", asset, userId, dueAt, actor);
    else await notifyDepartmentHead(tx, "asset.loan.department", asset, departmentId!, dueAt, actor);
  });
}

export async function returnLoan(loanId: string, actor: AssetActor) {
  await db.$transaction(async (tx) => {
    const loan = await tx.assetLoan.findUnique({ where: { id: loanId }, include: { asset: { select: { id: true, tag: true, name: true } } } });
    if (!loan || loan.returnedAt) throw new AssetError("That loan is already closed.");
    await tx.assetLoan.update({ where: { id: loanId }, data: { returnedAt: new Date() } });
    if (loan.userId) await notifyBorrower(tx, "asset.loan.returned.user", loan.asset, loan.userId, loan.dueAt, actor);
    else if (loan.departmentId) await notifyDepartmentHead(tx, "asset.loan.returned.department", loan.asset, loan.departmentId, loan.dueAt, actor);
    const inStore = await stateByKey(tx, "in_store");
    await tx.asset.update({ where: { id: loan.assetId }, data: { userId: null, stateId: inStore.id, assignedAt: null } });
    await tx.assetAcknowledgement.deleteMany({ where: { assetId: loan.assetId, status: "PENDING" } });
    await audit(tx, loan.assetId, actor, "asset.loan_returned");
  });
}

/** A later due date for an open loan; the due notices start over from it. */
export async function extendLoan(loanId: string, dueAt: Date, actor: AssetActor) {
  if (!(dueAt > new Date())) throw new AssetError("The new date must be in the future.", { dueAt: ["Pick a future date."] });
  await db.$transaction(async (tx) => {
    const loan = await tx.assetLoan.findUnique({ where: { id: loanId }, include: { asset: { select: { id: true, tag: true, name: true } } } });
    if (!loan || loan.returnedAt) throw new AssetError("That loan is already closed.");
    if (dueAt <= loan.dueAt) throw new AssetError("Pick a date after the current one.", { dueAt: ["Pick a date after the current one."] });
    await tx.assetLoan.update({ where: { id: loanId }, data: { dueAt, remindedAt: null } });
    await audit(tx, loan.assetId, actor, "asset.loan_extended", { detail: `Due ${dayIn(dueAt, actor.timeZone ?? appTimeZone())}` });
    // The reference tells people of an extension; departments have no such rule.
    if (loan.userId) await notifyBorrower(tx, "asset.loan.extended.user", loan.asset, loan.userId, dueAt, actor);
  });
}

// Acknowledgements ---------------------------------------------------------------

/** Only the person the asset is assigned to can answer. */
export async function respondToAcknowledgement(ackId: string, userId: string, accept: boolean, comment: string | null) {
  if (!accept && !comment?.trim()) throw new AssetError("Tell us what is wrong.", { comment: ["Tell us what is wrong."] });
  await db.$transaction(async (tx) => {
    const ack = await tx.assetAcknowledgement.findUnique({ where: { id: ackId }, include: { asset: true, user: { select: { name: true } } } });
    if (!ack || ack.userId !== userId || ack.asset.userId !== userId || ack.asset.isDeleted) throw new AssetError("Not found.");
    const n = await tx.assetAcknowledgement.updateMany({
      where: { id: ackId, status: "PENDING" },
      data: { status: accept ? "ACCEPTED" : "REJECTED", comment: comment?.slice(0, 2000) || null, respondedAt: new Date() },
    });
    if (n.count !== 1) throw new AssetError("You have already answered.");
    await audit(tx, ack.assetId, { id: userId, name: "", type: "user" }, accept ? "asset.acknowledged" : "asset.disputed", comment ? { detail: comment } : undefined);
    await notifyAcknowledgement(tx, ack.asset, { id: userId, name: ack.user.name }, accept, comment);
  });
}

// Trash ---------------------------------------------------------------------------

export async function trashAsset(id: string, actor: AssetActor) {
  await db.$transaction(async (tx) => {
    const open = await tx.assetLoan.count({ where: { assetId: id, returnedAt: null } });
    if (open) throw new AssetError("This asset is on loan. Return the loan first.");
    await tx.asset.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
    await audit(tx, id, actor, "asset.trashed");
  });
}

export async function restoreAsset(id: string, actor: AssetActor) {
  await db.$transaction(async (tx) => {
    await tx.asset.update({ where: { id }, data: { isDeleted: false, deletedAt: null } });
    await audit(tx, id, actor, "asset.restored");
  });
}

export const decimal = (v: Prisma.Decimal | null | undefined) => (v === null || v === undefined ? null : Number(v));
