// Contracts: create, edit, renew, link assets, and renewal reminders.
// Contracts have no site or group, so SITE and GROUP grants are treated like OWN (the owner).
import { applyRecordFields } from "@/lib/record-fields";
import { DateTime } from "luxon";
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { scopeFor } from "@/lib/permissions";
import { diffFields } from "@/lib/requests/history";
import type { ScopedUser } from "@/lib/requests/scope";
import { createRequest } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";

type Tx = Prisma.TransactionClient | typeof db;

export type Actor = { id: string | null; name: string; type: "user" | "system" };

export class ContractError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export function contractWhereFor(user: ScopedUser, action: string): Prisma.ContractWhereInput | null {
  const scope = scopeFor(user.grants, "contracts", action);
  if (!scope) return null;
  return scope === "ALL" ? { isDeleted: false } : { isDeleted: false, OR: [{ ownerId: user.id }, { createdById: user.id }] };
}

export type ContractState = "UPCOMING" | "ACTIVE" | "EXPIRING" | "EXPIRED" | "CANCELED";

/**
 * Status from the dates, unless the contract was canceled. "Expiring" means inside the
 * reminder period. No end date: an indefinite term. Pure.
 */
export function contractState(c: { startDate: Date; endDate: Date | null; notifyDaysBefore: number; canceledAt: Date | null }, now = new Date()): ContractState {
  if (c.canceledAt) return "CANCELED";
  if (now < c.startDate) return "UPCOMING";
  if (!c.endDate) return "ACTIVE";
  const endOfDay = new Date(c.endDate.getTime() + 86_400_000 - 1);
  if (now > endOfDay) return "EXPIRED";
  if (c.endDate.getTime() - now.getTime() <= c.notifyDaysBefore * 86_400_000) return "EXPIRING";
  return "ACTIVE";
}

export const CONTRACT_STATE_LABEL: Record<ContractState, { label: string; color: string }> = {
  UPCOMING: { label: "Not started", color: "#2563eb" },
  ACTIVE: { label: "Active", color: "#16a34a" },
  EXPIRING: { label: "Ending soon", color: "#d97706" },
  EXPIRED: { label: "Ended", color: "#94a3b8" },
  CANCELED: { label: "Canceled", color: "#dc2626" },
};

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

export const ContractSchema = z
  .object({
    name: z.string().trim().min(1, { error: "Enter a name." }).max(200),
    description: z.string().trim().max(10_000).nullish(),
    contractTypeId: z.string().min(1).nullish(),
    vendorId: z.string().min(1).nullish(),
    ownerId: z.string().min(1).nullish(),
    startDate: z.coerce.date({ error: "Pick a start date." }),
    /** Null: an indefinite term. */
    endDate: z.coerce.date({ error: "Pick an end date." }).nullish(),
    value: money,
    notifyDaysBefore: z.coerce.number().int().min(0).max(365).default(30),
    notifyUserIds: z.array(z.string().min(1)).max(20).default([]),
    /** Addresses outside the desk that get the reminder too. */
    emailsToNotify: z.array(z.email()).max(20).default([]),
    /** Raise a request this many days before the end date (null: never). */
    requestBeforeDays: z.coerce.number().int().min(0).max(365).nullish(),
    autoRenew: z.boolean().default(false),
    /** How long each automatic renewal lasts. */
    prolongationMonths: z.coerce.number().int().min(1).max(120).nullish(),
    supportDetails: z.string().trim().max(10_000).nullish(),
    parentId: z.string().min(1).nullish(),
  })
  .refine((c) => !c.endDate || c.endDate >= c.startDate, { path: ["endDate"], error: "The end date is before the start date." })
  .refine((c) => !c.autoRenew || Boolean(c.endDate && c.prolongationMonths), { path: ["prolongationMonths"], error: "Auto-renewal needs an end date and a prolongation period." });
export type ContractInput = z.input<typeof ContractSchema>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  name: { label: "Name" },
  description: { label: "Description" },
  contractTypeId: { label: "Type", ref: "contractType" },
  vendorId: { label: "Vendor", ref: "vendor" },
  ownerId: { label: "Owner", ref: "user" },
  startDate: { label: "Starts" },
  endDate: { label: "Ends" },
  value: { label: "Value" },
  parentId: { label: "Parent contract" },
  notifyDaysBefore: { label: "Remind days before" },
  requestBeforeDays: { label: "Request days before" },
  autoRenew: { label: "Auto-renew" },
  prolongationMonths: { label: "Prolongation months" },
};

function parse(input: unknown) {
  const r = ContractSchema.safeParse(input);
  if (!r.success) throw new ContractError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

async function audit(tx: Prisma.TransactionClient | typeof db, id: string, actor: Actor, action: string, changes?: object) {
  await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Contract", entityId: id, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined } });
}

/** Whole days until the contract ends (negative once it has), or null when it never ends. Pure. */
export function daysToExpire(endDate: Date | null, now = new Date()) {
  return endDate ? Math.ceil((endDate.getTime() - now.getTime()) / 86_400_000) : null;
}

export async function contractRef(number: number) {
  return `${(await getSetting("operations")).contractPrefix}${number}`;
}

/**
 * Refuses a parent that would make the contract part of itself: the parent must exist, and
 * neither it nor anything above it may be the contract (checked all the way up).
 */
export async function checkParent(id: string | null, parentId: string) {
  let at: string | null = parentId;
  for (let hops = 0; at; hops++) {
    if (at === id || hops > 50) throw new ContractError("A contract cannot be part of itself.", { parentId: ["Choose another contract."] });
    const up: { parentId: string | null; isDeleted: boolean } | null = await db.contract.findUnique({ where: { id: at }, select: { parentId: true, isDeleted: true } });
    if (!up || (at === parentId && up.isDeleted)) throw new ContractError("Choose another contract.", { parentId: ["Choose another contract."] });
    at = up.parentId;
  }
}

export async function saveContract(id: string | null, input: ContractInput, actor: Actor, options: { custom?: Record<string, unknown>; siteIds?: string[] } = {}) {
  const data = parse(input);
  if (data.parentId) await checkParent(id, data.parentId);
  const siteIds = options.siteIds ? (await db.site.findMany({ where: { id: { in: options.siteIds } }, select: { id: true } })).map((s) => s.id) : null;
  return db.$transaction(async (tx) => {
    if (!id) {
      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('contract_number_seq')`;
      const cf = await applyRecordFields(tx, "CONTRACT", options.custom, {});
      if (cf?.errors) throw new ContractError("Check the highlighted fields.", cf.errors);
      const c = await tx.contract.create({ data: { ...data, customFields: cf?.values ?? {}, number: Number(nextval), createdById: actor.id, ownerId: data.ownerId ?? actor.id } });
      if (siteIds) await tx.contractSite.createMany({ data: siteIds.map((siteId) => ({ contractId: c.id, siteId })) });
      await audit(tx, c.id, actor, "contract.created");
      return c;
    }
    const current = await tx.contract.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ContractError("That contract no longer exists.");
    const changes = await diffFields(tx, TRACKED, current, data);
    const cf = await applyRecordFields(tx, "CONTRACT", options.custom, current.customFields);
    if (cf?.errors) throw new ContractError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    const c = await tx.contract.update({ where: { id }, data: { ...data, ...(cf?.changes.length ? { customFields: cf.values } : {}) } });
    if (siteIds) {
      await tx.contractSite.deleteMany({ where: { contractId: id } });
      await tx.contractSite.createMany({ data: siteIds.map((siteId) => ({ contractId: id, siteId })) });
    }
    if (changes.length) await audit(tx, id, actor, "contract.updated", { changes });
    return c;
  });
}

/** A renewal is a new contract that starts the day after the old one ends, linked to it. */
export async function renewContract(id: string, endDate: Date, actor: Actor) {
  return db.$transaction(async (tx) => {
    const old = await tx.contract.findUnique({ where: { id }, include: { renewedBy: true, assets: true } });
    if (!old || old.isDeleted) throw new ContractError("That contract no longer exists.");
    if (old.renewedBy) throw new ContractError("This contract has already been renewed.");
    if (!old.endDate) throw new ContractError("A contract with no end date does not need renewing.");
    if (old.canceledAt) throw new ContractError("A canceled contract cannot be renewed.");
    const startDate = new Date(old.endDate.getTime() + 86_400_000);
    if (endDate < startDate) throw new ContractError("The new end date must be after the current end date.", { endDate: ["After the current end date."] });
    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('contract_number_seq')`;
    const renewed = await tx.contract.create({
      data: {
        number: Number(nextval),
        name: old.name,
        description: old.description,
        contractTypeId: old.contractTypeId,
        vendorId: old.vendorId,
        ownerId: old.ownerId,
        startDate,
        endDate,
        value: old.value,
        notifyDaysBefore: old.notifyDaysBefore,
        notifyUserIds: old.notifyUserIds,
        emailsToNotify: old.emailsToNotify,
        requestBeforeDays: old.requestBeforeDays,
        autoRenew: old.autoRenew,
        prolongationMonths: old.prolongationMonths,
        supportDetails: old.supportDetails,
        parentId: old.parentId,
        renewedFromId: old.id,
        createdById: actor.id,
        assets: { create: old.assets.map((a) => ({ assetId: a.assetId })) },
      },
    });
    await audit(tx, old.id, actor, "contract.renewed", { detail: await contractRef(renewed.number) });
    await audit(tx, renewed.id, actor, "contract.created", { detail: `Renewal of ${await contractRef(old.number)}` });
    return renewed;
  });
}

export async function trashContract(id: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    await tx.contract.update({ where: { id }, data: { isDeleted: true } });
    await audit(tx, id, actor, "contract.deleted");
  });
}

export async function linkAsset(contractId: string, assetId: string, actor: Actor, link: boolean) {
  await db.$transaction(async (tx) => {
    const asset = await tx.asset.findUniqueOrThrow({ where: { id: assetId }, select: { tag: true } });
    if (link) await tx.contractAsset.upsert({ where: { contractId_assetId: { contractId, assetId } }, update: {}, create: { contractId, assetId } });
    else await tx.contractAsset.deleteMany({ where: { contractId, assetId } });
    await audit(tx, contractId, actor, link ? "contract.asset_linked" : "contract.asset_unlinked", { detail: asset.tag });
  });
}

/**
 * Emails the owner and the chosen people once per end date, when a contract enters its
 * reminder period. Changing the end date re-arms the reminder.
 */
export async function sendContractReminders(now = new Date()) {
  const candidates = await db.contract.findMany({
    // Contracts with no end date never need a reminder.
    where: { isDeleted: false, canceledAt: null, endDate: { not: null, gte: new Date(now.getTime() - 86_400_000) }, renewedBy: null },
    include: { owner: { select: { id: true } }, vendor: { select: { name: true } } },
  });
  let sent = 0;
  for (const c of candidates) {
    if (!c.endDate || contractState(c, now) !== "EXPIRING") continue;
    if (c.remindedForEnd && c.remindedForEnd.getTime() === c.endDate.getTime()) continue;
    // Claim it so two workers do not both send.
    const end = c.endDate;
    const claim = await db.contract.updateMany({ where: { id: c.id, OR: [{ remindedForEnd: null }, { remindedForEnd: { not: end } }] }, data: { remindedForEnd: end } });
    if (claim.count !== 1) continue;
    const days = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86_400_000));
    const told = await notifyContract(
      db,
      "contract.ending.owner",
      { "contract.ref": await contractRef(c.number), "contract.name": c.name, "contract.vendor": c.vendor ? ` (${c.vendor.name})` : "", "contract.days": `${days} day${days === 1 ? "" : "s"}`, "contract.endDate": end.toISOString().slice(0, 10) },
      c,
      { entityId: c.id, link: { label: "Open the contract", url: `${appUrl()}/contracts/${c.id}` } },
    );
    if (told) sent++;
  }
  return { reminders: sent };
}

const SYSTEM: Actor = { id: null, name: "System", type: "system" };
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Raises a service request for the owner N days before a contract ends (the reference's
 * "create a request before expiry"), once per end date; changing the end date re-arms it.
 */
export async function raiseContractRequests(now = new Date()) {
  const candidates = await db.contract.findMany({
    where: { isDeleted: false, canceledAt: null, requestBeforeDays: { not: null }, endDate: { not: null, gte: new Date(now.getTime() - 86_400_000) }, renewedBy: null },
    include: { vendor: { select: { name: true } }, owner: { select: { id: true, isActive: true } } },
  });
  let raised = 0;
  for (const c of candidates) {
    if (!c.endDate || c.requestBeforeDays === null) continue;
    if (c.endDate.getTime() - c.requestBeforeDays * 86_400_000 > now.getTime()) continue;
    if (c.requestedForEnd && c.requestedForEnd.getTime() === c.endDate.getTime()) continue;
    const requesterId = c.owner?.isActive ? c.owner.id : c.createdById;
    const requester = requesterId ? await db.user.findFirst({ where: { id: requesterId, isActive: true }, select: { id: true } }) : null;
    if (!requester) continue;
    // Claim the end date first so two workers never raise the request twice.
    const end = c.endDate;
    const claim = await db.contract.updateMany({ where: { id: c.id, OR: [{ requestedForEnd: null }, { requestedForEnd: { not: end } }] }, data: { requestedForEnd: end } });
    if (claim.count !== 1) continue;
    const ref = await contractRef(c.number);
    const { contractRequestTemplateId } = await getSetting("operations");
    const template = contractRequestTemplateId ? await db.requestTemplate.findFirst({ where: { id: contractRequestTemplateId, isActive: true }, select: { id: true, kind: true } }) : null;
    const created = await createRequest(
      {
        kind: template?.kind ?? "SERVICE_REQUEST",
        templateId: template?.id ?? null,
        subject: `Contract ${ref} ${c.name} ends on ${isoDay(end)}`,
        description: `${c.name}${c.vendor ? ` (${c.vendor.name})` : ""} ends on ${isoDay(end)}. Renew it or let it lapse.\n\n${appUrl()}/contracts/${c.id}`,
        requesterId: requester.id,
      },
      SYSTEM,
    );
    await audit(db, c.id, SYSTEM, "contract.request_raised", { detail: `#${created.number}` });
    raised++;
  }
  return { raised };
}

/**
 * Sends one of the contract's rules to its owner and the technicians to notify (active ones),
 * with the link to the console, and, unless `internal`, to the outside addresses to notify,
 * without it. `except` (the person acting) hears nothing.
 */
export async function notifyContract(
  tx: Tx,
  event: string,
  values: Record<string, string>,
  c: { ownerId: string | null; notifyUserIds: string[]; emailsToNotify: string[] },
  entity: { entityId: string; link: { label: string; url: string } },
  options: { internal?: boolean; except?: string | null } = {},
) {
  const ids = [...new Set([c.ownerId, ...c.notifyUserIds].filter((x): x is string => Boolean(x) && x !== options.except))];
  const users = await tx.user.findMany({ where: { id: { in: ids }, isActive: true, userType: "TECHNICIAN" }, select: { email: true } });
  const inside = users.map((u) => u.email.toLowerCase());
  const outside = options.internal ? [] : c.emailsToNotify.map((e) => e.toLowerCase()).filter((e) => !inside.includes(e));
  const a = await notifyEvent(tx, event, values, inside, { entityType: "Contract", entityId: entity.entityId, link: entity.link });
  const b = await notifyEvent(tx, event, values, outside, { entityType: "Contract", entityId: entity.entityId });
  return a || b;
}

async function notifyAutoRenewed(oldId: string, renewal: { id: string; number: number; endDate: Date | null }) {
  const c = await db.contract.findUniqueOrThrow({ where: { id: oldId }, include: { vendor: { select: { name: true } } } });
  await notifyContract(
    db,
    "contract.renewed.auto",
    {
      "contract.ref": await contractRef(c.number),
      "contract.name": c.name,
      "contract.vendor": c.vendor ? ` (${c.vendor.name})` : "",
      "contract.newRef": await contractRef(renewal.number),
      "contract.endDate": renewal.endDate ? isoDay(renewal.endDate) : "no end date",
    },
    c,
    { entityId: renewal.id, link: { label: "Open the renewal", url: `${appUrl()}/contracts/${renewal.id}` } },
  );
}

/** Renews contracts marked for auto-renewal once they have ended, by their prolongation period. */
export async function autoRenewContracts(now = new Date()) {
  const due = await db.contract.findMany({
    where: { isDeleted: false, canceledAt: null, autoRenew: true, prolongationMonths: { not: null }, endDate: { not: null, lt: now }, renewedBy: null },
    select: { id: true, endDate: true, prolongationMonths: true },
  });
  let renewed = 0;
  for (const c of due) {
    if (!c.endDate || !c.prolongationMonths) continue;
    const endDate = DateTime.fromJSDate(c.endDate, { zone: "utc" }).plus({ months: c.prolongationMonths }).toJSDate();
    try {
      const renewal = await renewContract(c.id, endDate, SYSTEM);
      // Only automatic renewals send this mail; renewing by hand does not.
      await notifyAutoRenewed(c.id, renewal);
      renewed++;
    } catch (err) {
      // Renewed by hand in the meantime: nothing to do.
      if (!(err instanceof ContractError)) throw err;
    }
  }
  return { renewed };
}
