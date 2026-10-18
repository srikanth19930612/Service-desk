// Contracts: create, edit, renew, link assets, and renewal reminders.
// Contracts have no site or group, so SITE and GROUP grants are treated like OWN (the owner).
import { applyRecordFields } from "@/lib/record-fields";
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { scopeFor } from "@/lib/permissions";
import { diffFields } from "@/lib/requests/history";
import type { ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";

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

export type ContractState = "UPCOMING" | "ACTIVE" | "EXPIRING" | "EXPIRED";

/** Status from the dates. "Expiring" means inside the reminder period. Pure. */
export function contractState(c: { startDate: Date; endDate: Date; notifyDaysBefore: number }, now = new Date()): ContractState {
  const endOfDay = new Date(c.endDate.getTime() + 86_400_000 - 1);
  if (now < c.startDate) return "UPCOMING";
  if (now > endOfDay) return "EXPIRED";
  if (c.endDate.getTime() - now.getTime() <= c.notifyDaysBefore * 86_400_000) return "EXPIRING";
  return "ACTIVE";
}

export const CONTRACT_STATE_LABEL: Record<ContractState, { label: string; color: string }> = {
  UPCOMING: { label: "Not started", color: "#2563eb" },
  ACTIVE: { label: "Active", color: "#16a34a" },
  EXPIRING: { label: "Ending soon", color: "#d97706" },
  EXPIRED: { label: "Ended", color: "#94a3b8" },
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
    endDate: z.coerce.date({ error: "Pick an end date." }),
    value: money,
    notifyDaysBefore: z.coerce.number().int().min(0).max(365).default(30),
    notifyUserIds: z.array(z.string().min(1)).max(20).default([]),
  })
  .refine((c) => c.endDate >= c.startDate, { path: ["endDate"], error: "The end date is before the start date." });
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
  notifyDaysBefore: { label: "Remind days before" },
};

function parse(input: unknown) {
  const r = ContractSchema.safeParse(input);
  if (!r.success) throw new ContractError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

async function audit(tx: Prisma.TransactionClient | typeof db, id: string, actor: Actor, action: string, changes?: object) {
  await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Contract", entityId: id, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined } });
}

export async function contractRef(number: number) {
  return `${(await getSetting("operations")).contractPrefix}${number}`;
}

export async function saveContract(id: string | null, input: ContractInput, actor: Actor, options: { custom?: Record<string, unknown> } = {}) {
  const data = parse(input);
  return db.$transaction(async (tx) => {
    if (!id) {
      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('contract_number_seq')`;
      const cf = await applyRecordFields(tx, "CONTRACT", options.custom, {});
      if (cf?.errors) throw new ContractError("Check the highlighted fields.", cf.errors);
      const c = await tx.contract.create({ data: { ...data, customFields: cf?.values ?? {}, number: Number(nextval), createdById: actor.id, ownerId: data.ownerId ?? actor.id } });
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
    where: { isDeleted: false, endDate: { gte: new Date(now.getTime() - 86_400_000) }, renewedBy: null },
    include: { owner: { select: { id: true } }, vendor: { select: { name: true } } },
  });
  let sent = 0;
  for (const c of candidates) {
    if (contractState(c, now) !== "EXPIRING") continue;
    if (c.remindedForEnd && c.remindedForEnd.getTime() === c.endDate.getTime()) continue;
    // Claim it so two workers do not both send.
    const claim = await db.contract.updateMany({ where: { id: c.id, OR: [{ remindedForEnd: null }, { remindedForEnd: { not: c.endDate } }] }, data: { remindedForEnd: c.endDate } });
    if (claim.count !== 1) continue;
    const ids = [...new Set([c.ownerId, ...c.notifyUserIds].filter((x): x is string => Boolean(x)))];
    const users = await db.user.findMany({ where: { id: { in: ids }, isActive: true, userType: "TECHNICIAN" }, select: { email: true } });
    if (!users.length) continue;
    const ref = await contractRef(c.number);
    const url = `${appUrl()}/contracts/${c.id}`;
    const days = Math.max(0, Math.ceil((c.endDate.getTime() - now.getTime()) / 86_400_000));
    const lines = [`${c.name}${c.vendor ? ` (${c.vendor.name})` : ""} ends in ${days} day${days === 1 ? "" : "s"}, on ${c.endDate.toISOString().slice(0, 10)}.`, "Renew it, or let it end on purpose."];
    await enqueueEmail({
      to: users.map((u) => u.email),
      subject: `[${ref}] Contract ending soon: ${c.name}`,
      text: `${lines.join("\n\n")}\n\n${url}`,
      html: renderEmailHtml("Contract ending soon", lines, { label: "Open the contract", url }),
      entityType: "Contract",
      entityId: c.id,
    });
    sent++;
  }
  return { reminders: sent };
}
