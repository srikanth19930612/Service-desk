// Consumables: stock kept by count (toner, cables, mice). Every change to the count is a movement
// row written in the same transaction, with the consumable's row locked, so the count always
// equals the sum of its movements and never goes below zero (a database check backs this up).
// Access follows the assets permission: ALL sees everything; SITE (and GROUP) sees the person's
// sites, consumables without a site, and their own; OWN sees what they created.
import * as z from "zod";
import type { ConsumableMovementKind, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { pickedTechnicianEmails } from "@/lib/requests/notify";
import { scopeFor } from "@/lib/permissions";
import { recordHistory } from "@/lib/requests/history";
import type { ScopedUser } from "@/lib/requests/scope";

type Tx = Prisma.TransactionClient;
export type ConsumableActor = { id: string | null; name: string; type: "user" | "system" };

export const MAX_QUANTITY = 100_000;

export class ConsumableError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export function consumableWhereFor(user: ScopedUser, action: string): Prisma.ConsumableWhereInput | null {
  switch (scopeFor(user.grants, "assets", action)) {
    case "ALL":
      return {};
    case "SITE":
    case "GROUP":
      return { OR: [{ siteId: { in: user.siteIds } }, { siteId: null }, { createdById: user.id }] };
    case "OWN":
      return { createdById: user.id };
    default:
      return null;
  }
}

const optId = z.string().min(1).nullish();
const count = (label: string) => z.coerce.number({ error: `${label} must be a whole number.` }).int({ error: `${label} must be a whole number.` });

export const ConsumableSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(200),
  description: z.string().trim().max(2000).nullish(),
  category: z.string().trim().max(100).nullish(),
  /** Stock received and issued per batch or lot (the reference's "with batch/lot details"). */
  trackBatches: z.boolean().default(false),
  barcode: z.string().trim().max(120).nullish(),
  location: z.string().trim().max(200).nullish(),
  unit: z.string().trim().min(1).max(30).default("each"),
  siteId: optId,
  vendorId: optId,
  unitCost: z.coerce.number().min(0).max(1_000_000_000).nullish(),
  reorderLevel: count("Reorder level").min(0).max(MAX_QUANTITY).default(0),
  reorderQuantity: count("Reorder quantity").min(1).max(MAX_QUANTITY).nullish(),
  isActive: z.boolean().default(true),
});
export type ConsumableInput = z.input<typeof ConsumableSchema>;

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new ConsumableError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

const audit = (tx: Tx | typeof db, id: string, actor: ConsumableActor, action: string, changes?: Prisma.InputJsonValue) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Consumable", entityId: id, changes } });

/** New consumables start at zero; stock arrives through Receive, so it is always on the ledger. */
export async function createConsumable(input: ConsumableInput, actor: ConsumableActor) {
  const data = parse(ConsumableSchema, input);
  return db.$transaction(async (tx) => {
    const c = await tx.consumable.create({ data: { ...data, quantity: 0, createdById: actor.id } });
    await audit(tx, c.id, actor, "consumable.created", { name: c.name });
    return c;
  });
}

export async function updateConsumable(id: string, input: ConsumableInput, actor: ConsumableActor) {
  const data = parse(ConsumableSchema, input);
  return db.$transaction(async (tx) => {
    const c = await tx.consumable.update({ where: { id }, data });
    await audit(tx, id, actor, "consumable.updated", { name: c.name });
    await settleAlert(tx, c);
    return c;
  });
}

export const MovementSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("RECEIVE"),
    quantity: count("Quantity").min(1, { error: "At least 1." }).max(MAX_QUANTITY),
    /** Batch or lot number; required when the consumable tracks batches. */
    lot: z.string().trim().max(80).nullish(),
    expiresAt: z.coerce.date().nullish(),
    note: z.string().trim().max(500).nullish(),
  }),
  z.object({
    kind: z.literal("ISSUE"),
    quantity: count("Quantity").min(1, { error: "At least 1." }).max(MAX_QUANTITY),
    /** A person or a department receives it, never both. */
    userId: optId,
    departmentId: optId,
    requestId: z.string().min(1).nullish(),
    /** The lot to issue from; without one, the earliest-expiring lots go first. */
    lot: z.string().trim().max(80).nullish(),
    note: z.string().trim().max(500).nullish(),
  }),
  z.object({ kind: z.literal("ADJUST"), quantity: count("Counted stock").min(0).max(MAX_QUANTITY), note: z.string().trim().min(1, { error: "Say why the count changed." }).max(500) }),
]);
export type MovementInput = z.input<typeof MovementSchema>;

/**
 * Receives, issues or recounts stock. For ADJUST, `quantity` is the counted stock and the
 * movement records the difference. Callers check access to the consumable (and request) first.
 */
export async function moveStock(consumableId: string, input: MovementInput, actor: ConsumableActor) {
  const m = parse(MovementSchema, input);
  if (m.kind === "ISSUE") {
    if (Boolean(m.userId) === Boolean(m.departmentId)) throw new ConsumableError("Give it to a person or to a department.", { userId: ["Choose a person or a department."] });
    if (m.userId) {
      const u = await db.user.findUnique({ where: { id: m.userId }, select: { isActive: true } });
      if (!u?.isActive) throw new ConsumableError("Choose an active person.", { userId: ["Choose an active person."] });
    } else if (!(await db.department.count({ where: { id: m.departmentId! } }))) {
      throw new ConsumableError("That department no longer exists.", { departmentId: ["Choose a department."] });
    }
  }
  return db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ quantity: number; trackBatches: boolean }[]>`SELECT quantity, "trackBatches" FROM "Consumable" WHERE id = ${consumableId} FOR UPDATE`;
    if (!locked) throw new ConsumableError("That consumable no longer exists.");
    const before = locked.quantity;
    const change = m.kind === "RECEIVE" ? m.quantity : m.kind === "ISSUE" ? -m.quantity : m.quantity - before;
    if (before + change < 0) throw new ConsumableError(`Only ${before} in stock.`, { quantity: [`Only ${before} in stock.`] });
    if (m.kind === "ADJUST" && change === 0) throw new ConsumableError("The count is unchanged.", { quantity: ["The count is unchanged."] });
    // Batches follow receipts and issues; a recount corrects the total only.
    const lots = locked.trackBatches && m.kind !== "ADJUST" ? await moveBatches(tx, consumableId, m) : null;
    const c = await tx.consumable.update({ where: { id: consumableId }, data: { quantity: before + change } });
    const movement = await tx.consumableMovement.create({
      data: {
        consumableId,
        kind: m.kind as ConsumableMovementKind,
        quantity: change,
        balance: c.quantity,
        userId: m.kind === "ISSUE" ? (m.userId ?? null) : null,
        departmentId: m.kind === "ISSUE" ? (m.departmentId ?? null) : null,
        requestId: m.kind === "ISSUE" ? (m.requestId ?? null) : null,
        note: [lots, m.note].filter(Boolean).join(" · ") || null,
        actorId: actor.id,
      },
    });
    if (m.kind === "ISSUE" && m.requestId) {
      await recordHistory(tx, m.requestId, actor, "consumable.issued", { title: `${m.quantity} ${c.unit} of ${c.name}` });
    }
    if (m.kind === "ISSUE") {
      await notifyReceiver(tx, m.userId ? "consumable.issued.user" : "consumable.issued.department", { userId: m.userId ?? null, departmentId: m.departmentId ?? null }, c, { "consumable.quantity": String(m.quantity) }, actor);
    }
    await settleAlert(tx, c);
    return { consumable: c, movement };
  });
}

/** The person given it, or the department's head, hears of an issue or a change to it. */
async function notifyReceiver(
  tx: Tx,
  event: "consumable.issued.user" | "consumable.issued.department" | "consumable.changed.user" | "consumable.changed.department",
  to: { userId: string | null; departmentId: string | null },
  c: { id: string; name: string; unit: string },
  values: Record<string, string>,
  actor: ConsumableActor,
) {
  const dept = to.departmentId ? await tx.department.findUnique({ where: { id: to.departmentId }, select: { name: true, headId: true } }) : null;
  const personId = to.userId ?? dept?.headId;
  if (!personId || personId === actor.id) return;
  const u = await tx.user.findUnique({ where: { id: personId }, select: { name: true, email: true, isActive: true } });
  if (!u?.isActive) return;
  await notifyEvent(
    tx,
    event,
    { "consumable.name": c.name, "consumable.unit": c.unit, "user.name": u.name, "actor.name": actor.name, ...(dept ? { "department.name": dept.name } : {}), ...values },
    [u.email],
    { entityType: "Consumable", entityId: c.id },
  );
}

/**
 * The amount an issue gave: the issue and every change to it since (each movement holds the
 * stock change, so an issue is negative).
 */
export function allocated(issue: { quantity: number; corrections: { quantity: number }[] }) {
  return -(issue.quantity + issue.corrections.reduce((n, c) => n + c.quantity, 0));
}

/**
 * Changes how much an issue gave (the reference's "allocation changed"). History is kept: a new
 * movement records the difference against the issue, and stock moves by it. Not for consumables
 * that track batches, whose lots would not follow.
 */
export async function changeAllocation(issueId: string, quantity: number, note: string | null, actor: ConsumableActor) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) throw new ConsumableError("Enter a whole number, 0 or more.", { quantity: ["Enter a whole number, 0 or more."] });
  return db.$transaction(async (tx) => {
    const head = await tx.consumableMovement.findUnique({ where: { id: issueId }, select: { consumableId: true } });
    if (!head) throw new ConsumableError("That issue no longer exists.");
    const [locked] = await tx.$queryRaw<{ quantity: number; trackBatches: boolean }[]>`SELECT quantity, "trackBatches" FROM "Consumable" WHERE id = ${head.consumableId} FOR UPDATE`;
    if (!locked) throw new ConsumableError("That consumable no longer exists.");
    if (locked.trackBatches) throw new ConsumableError("Consumables kept by batch cannot have an issue changed. Receive the stock back or recount instead.");
    const issue = await tx.consumableMovement.findUniqueOrThrow({ where: { id: issueId }, include: { corrections: { select: { quantity: true } } } });
    if (issue.kind !== "ISSUE" || issue.correctsId) throw new ConsumableError("Only an issue can be changed.");
    const before = allocated(issue);
    if (quantity === before) throw new ConsumableError("The amount is unchanged.", { quantity: ["The amount is unchanged."] });
    const change = before - quantity;
    if (locked.quantity + change < 0) throw new ConsumableError(`Only ${locked.quantity} in stock.`, { quantity: [`Only ${locked.quantity} in stock.`] });
    const c = await tx.consumable.update({ where: { id: issue.consumableId }, data: { quantity: locked.quantity + change } });
    const movement = await tx.consumableMovement.create({
      data: {
        consumableId: c.id,
        kind: "ISSUE",
        quantity: change,
        balance: c.quantity,
        userId: issue.userId,
        departmentId: issue.departmentId,
        requestId: issue.requestId,
        correctsId: issue.id,
        note: note?.trim().slice(0, 500) || null,
        actorId: actor.id,
      },
    });
    await audit(tx, c.id, actor, "consumable.allocation_changed", { from: before, to: quantity });
    if (issue.requestId) await recordHistory(tx, issue.requestId, actor, "consumable.allocation_changed", { title: `${c.name}: ${before} changed to ${quantity} ${c.unit}` });
    await notifyReceiver(tx, issue.userId ? "consumable.changed.user" : "consumable.changed.department", { userId: issue.userId, departmentId: issue.departmentId }, c, { "consumable.quantity": String(quantity), "consumable.previous": String(before) }, actor);
    await settleAlert(tx, c);
    return { consumable: c, movement };
  });
}

/** The consumable's batches with stock, earliest expiry first. */
export async function listBatches(consumableId: string) {
  return db.consumableBatch.findMany({ where: { consumableId }, orderBy: [{ expiresAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] });
}

/**
 * Keeps the batch quantities in step with a receipt or an issue. A receipt needs a lot
 * number; an issue takes from the named lot, or from the earliest-expiring lots in turn.
 * Returns a note naming the lots touched.
 */
async function moveBatches(tx: Tx, consumableId: string, m: Extract<z.output<typeof MovementSchema>, { kind: "RECEIVE" | "ISSUE" }>) {
  if (m.kind === "RECEIVE") {
    if (!m.lot) throw new ConsumableError("Enter the batch or lot number.", { lot: ["Enter the batch or lot number."] });
    await tx.consumableBatch.upsert({
      where: { consumableId_lot: { consumableId, lot: m.lot } },
      update: { quantity: { increment: m.quantity }, ...(m.expiresAt ? { expiresAt: m.expiresAt } : {}) },
      create: { consumableId, lot: m.lot, quantity: m.quantity, expiresAt: m.expiresAt ?? null },
    });
    return `Lot ${m.lot}`;
  }
  if (m.lot) {
    const batch = await tx.consumableBatch.findUnique({ where: { consumableId_lot: { consumableId, lot: m.lot } } });
    if (!batch || batch.quantity < m.quantity) {
      const have = batch?.quantity ?? 0;
      throw new ConsumableError(`Only ${have} in lot ${m.lot}.`, { lot: [`Only ${have} in lot ${m.lot}.`] });
    }
    await tx.consumableBatch.update({ where: { id: batch.id }, data: { quantity: { decrement: m.quantity } } });
    return `Lot ${m.lot}`;
  }
  const batches = await tx.consumableBatch.findMany({ where: { consumableId, quantity: { gt: 0 } }, orderBy: [{ expiresAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] });
  const available = batches.reduce((n, b) => n + b.quantity, 0);
  if (available < m.quantity) throw new ConsumableError(`Only ${available} in batches.`, { quantity: [`Only ${available} in batches.`] });
  let left = m.quantity;
  const used: string[] = [];
  for (const b of batches) {
    if (left <= 0) break;
    const take = Math.min(b.quantity, left);
    await tx.consumableBatch.update({ where: { id: b.id }, data: { quantity: { decrement: take } } });
    used.push(b.lot);
    left -= take;
  }
  return `Lot${used.length === 1 ? "" : "s"} ${used.join(", ")}`;
}

/** Asset administrators: told when stock runs low until the rule is saved with its own people. */
async function stockKeepers(tx: Tx) {
  const users = await tx.user.findMany({
    where: { isActive: true, userType: "TECHNICIAN", roles: { some: { role: { permissions: { some: { module: "admin.assets", scope: "ALL" } } } } } },
    select: { email: true },
  });
  return users.map((u) => u.email);
}

/**
 * Low-stock alert, once per dip: sent when stock reaches the reorder level, and armed again only
 * after stock rises above it. The flag is claimed with a guarded update, so it is sent once.
 */
async function settleAlert(tx: Tx, c: { id: string; name: string; unit: string; quantity: number; reorderLevel: number; reorderQuantity: number | null; lowStockAlertedAt: Date | null }) {
  const low = c.reorderLevel > 0 && c.quantity <= c.reorderLevel;
  if (!low) {
    if (c.lowStockAlertedAt) await tx.consumable.update({ where: { id: c.id }, data: { lowStockAlertedAt: null } });
    return;
  }
  const claim = await tx.consumable.updateMany({ where: { id: c.id, lowStockAlertedAt: null }, data: { lowStockAlertedAt: new Date() } });
  if (claim.count !== 1) return;
  // Setup > Notification rules > Asset: the technicians picked on the rule once it is saved.
  const saved = await tx.notificationTemplate.findUnique({ where: { event: "consumable.low.picked" }, select: { recipients: true } });
  const to = saved?.recipients ? await pickedTechnicianEmails(tx, "consumable.low.picked", null) : await stockKeepers(tx);
  await notifyEvent(
    tx,
    "consumable.low.picked",
    {
      "consumable.name": c.name,
      "consumable.quantity": String(c.quantity),
      "consumable.unit": c.unit,
      "consumable.level": String(c.reorderLevel),
      "consumable.reorder": c.reorderQuantity ? `The usual order is ${c.reorderQuantity} ${c.unit}.` : "Order more before it runs out.",
    },
    to,
    { entityType: "Consumable", entityId: c.id, link: { label: "Open the consumable", url: `${appUrl()}/assets/consumables/${c.id}` } },
  );
}
