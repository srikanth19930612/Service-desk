// Purchase orders: draft -> pending approval -> approved -> ordered -> received.
// Approvers need purchases.approve and can never approve their own order. Receiving creates
// in-store assets for lines with a product, once, inside the same transaction.
// Purchase orders have no group; SITE uses the order's site; GROUP is treated like OWN.
import { DateTime } from "luxon";
import { orderTotals, type LineAmounts, type OrderAmounts } from "./totals";
import { formatMoney } from "@/lib/money";
import { applyRecordFields } from "@/lib/record-fields";
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { createAsset } from "@/lib/assets/service";
import { toCurrentUser, USER_CONTEXT_INCLUDE } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { daysBefore, trashDays } from "@/lib/retention";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { notifyOrderParties, notifyPurchaseRequester, notifyRequestTechnician } from "./notices";
import { scopeFor } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { isUsableCurrency, toBase } from "@/lib/currencies";
import { collidingLines, collisionMessage, type SeenOptions } from "@/lib/edit-collisions";
import { diffFields } from "@/lib/requests/history";
import { linesChange, sameDay } from "./line-history";
import { MAX_LINES_MESSAGE, PURCHASE_MAX_LINES } from "./line-rows";

type Tx = Prisma.TransactionClient;
export type Actor = { id: string; name: string; type: "user" };

export class PurchaseError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** The orders a person may act on (`action`), as their scope reaches; for the trash, as their delete scope reaches. */
function scoped(user: ScopedUser, action: string): Prisma.PurchaseOrderWhereInput | null {
  const scope = scopeFor(user.grants, "purchases", action);
  switch (scope) {
    case "ALL":
      return {};
    case "SITE":
      return { OR: [{ requestedById: user.id }, { siteId: { in: user.siteIds } }] };
    case "GROUP":
    case "OWN":
      return { requestedById: user.id };
    default:
      return null;
  }
}

/** Orders in use the person may act on (`action`). Phase 192: orders in the trash are left out everywhere. */
export function purchaseWhereFor(user: ScopedUser, action: string): Prisma.PurchaseOrderWhereInput | null {
  const scope = scoped(user, action);
  return scope ? { ...scope, deletedAt: null } : null;
}

/** Phase 192: trashed orders the person may restore or delete for good: as their delete scope, in the trash. */
export function purchaseTrashWhereFor(user: ScopedUser): Prisma.PurchaseOrderWhereInput | null {
  const scope = scoped(user, "delete");
  return scope ? { ...scope, deletedAt: { not: null } } : null;
}

// The labels live in labels.ts (pure), for the list and its custom view columns.
export { PURCHASE_STATUS_LABEL } from "./labels";

const LineSchema = z.object({
  productId: z.string().min(1).nullish(),
  /** A service line (Setup > Services) instead of a product. */
  serviceId: z.string().min(1).nullish(),
  description: z.string().trim().min(1, { error: "Describe each line." }).max(300),
  quantity: z.coerce.number().int().min(1, { error: "At least 1." }).max(10_000),
  unitPrice: z.coerce.number().min(0, { error: "Not negative." }).max(100_000_000),
  partNumber: z.string().trim().max(80).nullish(),
  taxRate: z.coerce.number().min(0, { error: "Not negative." }).max(100, { error: "At most 100%." }).default(0),
  /** Per line, as the reference books each item to its own cost center and GL code. */
  costCenterId: z.string().min(1).nullish(),
  glCodeId: z.string().min(1).nullish(),
});
const percent = z.coerce.number().min(0, { error: "Not negative." }).max(100, { error: "At most 100%." }).default(0);
const money = z.coerce.number().min(-100_000_000).max(100_000_000).default(0);
export const PurchaseSchema = z.object({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(200),
  vendorId: z.string().min(1).nullish(),
  /** The person who sees the order through (the requester is whoever raised it). */
  ownerId: z.string().min(1).nullish(),
  /** ISO code; empty means the organisation's currency. */
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, { error: "Use a three-letter currency code." })
    .nullish(),
  costCenterId: z.string().min(1).nullish(),
  glCodeId: z.string().min(1).nullish(),
  siteId: z.string().min(1).nullish(),
  expectedAt: z.coerce.date().nullish(),
  /** When the goods or services are needed. */
  requiredBy: z.coerce.date().nullish(),
  notes: z.string().trim().max(5000).nullish(),
  lines: z.array(LineSchema).max(PURCHASE_MAX_LINES, { error: MAX_LINES_MESSAGE }),
  discountPercent: percent,
  shippingCost: money,
  salesTaxPercent: percent,
  additionalTaxPercent: percent,
  costAdjustment: money,
  shippingAddress: z.string().trim().max(1000).nullish(),
  billingAddress: z.string().trim().max(1000).nullish(),
  terms: z.string().trim().max(5000).nullish(),
  place: z.string().trim().max(200).nullish(),
  signingAuthority: z.string().trim().max(200).nullish(),
});
export type PurchaseInput = z.input<typeof PurchaseSchema>;

function parse(input: unknown) {
  const r = PurchaseSchema.safeParse(input);
  if (!r.success) throw new PurchaseError(r.error.issues[0]?.message ?? "Check the order.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

async function audit(tx: Tx | typeof db, id: string, actor: { id: string | null; type: "user" | "system" }, action: string, changes?: object) {
  await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "PurchaseOrder", entityId: id, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined } });
}

export async function purchaseRef(number: number) {
  return `${(await getSetting("operations")).purchasePrefix}${number}`;
}

// The order form's rows and the most lines an order holds (Phase 277: line-rows.ts, shared with the form).
export { PURCHASE_LINE_ROWS, PURCHASE_MAX_LINES } from "./line-rows";

/** Phase 276: the order's fields its history records, with the form's labels (the lines are one more, "Lines"). */
const TRACKED: Record<string, { label: string; ref?: string }> = {
  title: { label: "Title" },
  vendorId: { label: "Vendor", ref: "vendor" },
  ownerId: { label: "Owner", ref: "user" },
  currency: { label: "Currency" },
  siteId: { label: "Deliver to site", ref: "site" },
  costCenterId: { label: "Cost centre", ref: "costCenter" },
  glCodeId: { label: "GL code", ref: "glCode" },
  requiredBy: { label: "Required by" },
  expectedAt: { label: "Expected by" },
  discountPercent: { label: "Discount %" },
  shippingCost: { label: "Shipping cost" },
  salesTaxPercent: { label: "Sales tax %" },
  additionalTaxPercent: { label: "Additional tax %" },
  costAdjustment: { label: "Cost adjustment" },
  shippingAddress: { label: "Shipping address" },
  billingAddress: { label: "Billing address" },
  terms: { label: "Terms" },
  place: { label: "Place" },
  signingAuthority: { label: "Signing authority" },
  notes: { label: "Notes" },
};

/** The order's amounts, kept to two places. */
const AMOUNT_FIELDS = ["discountPercent", "shippingCost", "salesTaxPercent", "additionalTaxPercent", "costAdjustment"] as const;

/** The order's total cost (lines with their tax, discount, taxes, shipping, adjustment). */
export const orderTotal = (lines: LineAmounts[], order: OrderAmounts = {}) => orderTotals(lines, order).total;

/** What a save may be told about the form it came from. */
export type SaveOptions = {
  custom?: Record<string, unknown>;
  /**
   * Phase 277: the line rows the edit page posted, filled or empty. The lines are replaced as a
   * whole, so a page with fewer rows than the order has lines would delete the rest.
   */
  rowsShown?: number;
} & SeenOptions;

/** Creates a draft, or replaces a draft's (or rejected order's) details and lines. */
export async function savePurchase(id: string | null, input: PurchaseInput, actor: Actor, options: SaveOptions = {}) {
  const { lines, ...data } = parse(input);
  // Phase 276: the amounts at the two places the database keeps, rounded half up as it rounds them, so
  // what is written and what the history compares are the same (7.125 is 7.13 in both).
  for (const k of AMOUNT_FIELDS) if (typeof data[k] === "number") data[k] = new Prisma.Decimal(data[k]).toDecimalPlaces(2).toNumber();
  return db.$transaction(async (tx) => {
    if (data.currency && !(await isUsableCurrency(data.currency, tx))) {
      const own = id ? (await tx.purchaseOrder.findUnique({ where: { id }, select: { currency: true } }))?.currency : null;
      if (own !== data.currency) throw new PurchaseError("Choose a listed currency.", { currency: ["Add this currency under Setup > Currencies first."] });
    }
    const lineData = lines.map((l, i) => ({ ...l, unitPrice: new Prisma.Decimal(l.unitPrice.toFixed(2)), taxRate: new Prisma.Decimal(l.taxRate.toFixed(2)), sortOrder: i }));
    if (!id) {
      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('po_number_seq')`;
      const cf = await applyRecordFields(tx, "PURCHASE", options.custom, {});
      if (cf?.errors) throw new PurchaseError("Check the highlighted fields.", cf.errors);
      // Whether shipping is taxed is fixed now, so a later change of the default leaves this total alone.
      const taxShipping = (await getSetting("operations", tx)).poTaxShipping;
      const po = await tx.purchaseOrder.create({ data: { ...data, taxShipping, customFields: cf?.values ?? {}, number: Number(nextval), requestedById: actor.id, lines: { create: lineData } } });
      await audit(tx, po.id, actor, "purchase.created");
      return po;
    }
    const current = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: "asc" } } } });
    if (!current || current.deletedAt) throw new PurchaseError("That order no longer exists.");
    if (current.status !== "DRAFT" && current.status !== "REJECTED") throw new PurchaseError("Only draft or rejected orders can be changed.");
    const cf = await applyRecordFields(tx, "PURCHASE", options.custom, current.customFields);
    if (cf?.errors) throw new PurchaseError("Check the highlighted fields.", cf.errors);
    // Phase 333: the form offers the base currency as its empty choice, so an order whose code has
    // since become the base currency posts none. It is the same currency: the order keeps its code,
    // which records nothing and does not leave the order following a later change of the base.
    if (data.currency === null && current.currency && current.currency === (await getSetting("operations", tx)).currency) data.currency = current.currency;
    // Phase 276: what this save changes, for the history and the check below: the fields sent (one left
    // out is not written), the dates by the day the form shows (Duplicate and older orders can carry a
    // time of day the form drops), the lines as one field, and the additional fields.
    const compared: Record<string, unknown> = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    for (const k of ["requiredBy", "expectedAt"] as const) if (data[k] !== undefined && sameDay(current[k], data[k])) compared[k] = current[k];
    const changes = await diffFields(tx, TRACKED, current, compared);
    const lineChange = linesChange(current.lines, lineData);
    if (lineChange) changes.push(lineChange);
    if (cf) changes.push(...cf.changes);
    // Phase 276: everything here came from the page; any of it replacing a change made after the page
    // was drawn is refused, before anything is written.
    if (options.unseenSince) {
      const clash = await collidingLines(tx, "PurchaseOrder", id, options.unseenSince, changes, options.zone);
      if (clash) throw new PurchaseError(collisionMessage("purchase order"), { overwrite: clash });
    }
    // Phase 277: the lines are about to be replaced by the rows the page posted. A page that had no
    // row for some of them (one drawn before the form showed every line) would delete those unseen.
    if (options.rowsShown !== undefined && options.rowsShown < current.lines.length) {
      throw new PurchaseError(`This order has ${current.lines.length} lines and this page shows ${options.rowsShown}, so saving would delete the rest. Open the order again to change it.`);
    }
    await tx.purchaseLine.deleteMany({ where: { orderId: id } });
    // Always written, unchanged or not: saving a rejected order returns it to draft.
    const po = await tx.purchaseOrder.update({
      where: { id },
      data: { ...data, ...(cf ? { customFields: cf.values } : {}), status: "DRAFT", decidedAt: null, decisionComment: null, approvedById: null, lines: { create: lineData } },
    });
    await audit(tx, id, actor, "purchase.updated", changes.length ? { changes } : undefined);
    return po;
  });
}

/** Moves an order from one status to the next, refusing if someone else moved it first. */
async function move(tx: Tx, id: string, from: string[], data: Prisma.PurchaseOrderUncheckedUpdateManyInput) {
  // Phase 192: an order in the trash takes no step.
  const n = await tx.purchaseOrder.updateMany({ where: { id, deletedAt: null, status: { in: from as never } }, data });
  if (n.count !== 1) throw new PurchaseError("This order has changed. Reload and try again.");
}

type OrderAmount = { total: number; currency: string | null };

/**
 * With the approver limit on (Purchase default values), only approvers whose limit reaches the
 * order's total (or who have none) may approve it. Limits are amounts in the base currency: an
 * order in a listed currency converts at its exchange rate; one in an unlisted currency is not
 * limited.
 */
async function withinLimit(tx: Tx | typeof db, order: OrderAmount): Promise<Prisma.UserWhereInput> {
  const ops = await getSetting("operations", tx);
  if (!ops.poApproverLimit) return {};
  const total = await toBase(order.total, order.currency, tx);
  if (total === null) return {};
  return { OR: [{ poApprovalLimit: null }, { poApprovalLimit: { gte: total } }] };
}

/**
 * People who may decide a step: its own approvers, or anyone allowed to approve purchases, within their
 * limit. Phase 507: with the order's `id`, only those whose approval right reaches that order (its site,
 * say); the others were mailed about an order they could not open.
 */
export async function stepApprovers(tx: Tx | typeof db, approverIds: string[], exclude: string, order: OrderAmount & { id?: string }) {
  const where: Prisma.UserWhereInput = approverIds.length
    ? { id: { in: approverIds } }
    : { roles: { some: { role: { permissions: { some: { module: "purchases", action: "approve" } } } } } };
  const people = await tx.user.findMany({ where: { AND: [where, await withinLimit(tx, order)], isActive: true, userType: "TECHNICIAN", id: { not: exclude } }, include: USER_CONTEXT_INCLUDE });
  const able: { email: string }[] = [];
  for (const p of people) if (!order.id || (await reaches(tx, toCurrentUser(p), order.id))) able.push({ email: p.email });
  return able;
}

/** The person's right to approve reaches this order. */
async function reaches(tx: Tx | typeof db, user: ScopedUser, orderId: string) {
  const scope = purchaseWhereFor(user, "approve");
  return Boolean(scope && (await tx.purchaseOrder.findFirst({ where: { AND: [scope, { id: orderId }] }, select: { id: true } })));
}

async function askStep(tx: Tx, po: { id: string; number: number; title: string; requestedById: string; currency: string | null }, step: { levelName: string; approverIds: string[] }, total: number, actor: Actor) {
  const approvers = await stepApprovers(tx, step.approverIds, po.requestedById, { id: po.id, total, currency: po.currency });
  if (!approvers.length) return;
  const ref = await purchaseRef(po.number);
  const url = `${appUrl()}/purchases/${po.id}`;
  await notifyEvent(
    tx,
    "purchase.approval.approver",
    { "purchase.ref": ref, "purchase.title": po.title, "purchase.step": step.levelName, "purchase.total": formatMoney(total, po.currency ?? (await getSetting("operations")).currency), "actor.name": actor.name },
    approvers.map((a) => a.email),
    { entityType: "PurchaseOrder", entityId: po.id, link: { label: "Review it", url } },
  );
}

/**
 * The approval chain for an order of this total: first the default approvers (and the owner,
 * when "PO owner as approver" is on) as one step, then every active level whose minimum it
 * reaches, lowest first. Without either, one step that anyone allowed to approve purchases can
 * take. The requester is never asked; a first step left with nobody is skipped (an empty list
 * would open it to everyone).
 */
export async function approvalChain(tx: Tx | typeof db, total: number, po: { requestedById: string; ownerId: string | null }) {
  const ops = await getSetting("operations", tx);
  const named = [...new Set([...ops.poDefaultApproverIds, ...(ops.poOwnerApprover && po.ownerId ? [po.ownerId] : [])])].filter((id) => id !== po.requestedById);
  const first = named.length ? await tx.user.findMany({ where: { id: { in: named }, isActive: true, userType: "TECHNICIAN" }, select: { id: true } }) : [];
  const pre = first.length ? [{ levelName: "Default approvers", approverIds: first.map((u) => u.id) }] : [];
  const levels = await tx.purchaseApprovalLevel.findMany({ where: { isActive: true }, orderBy: [{ minTotal: "asc" }, { sortOrder: "asc" }] });
  const applicable = levels.filter((l) => Number(l.minTotal) <= total).map((l) => ({ levelName: l.name, approverIds: l.approverIds }));
  return [...pre, ...applicable].length ? [...pre, ...applicable] : [{ levelName: "Approval", approverIds: [] as string[] }];
}

export async function submitPurchase(id: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: true } });
    if (!po) throw new PurchaseError("That order no longer exists.");
    if (!po.lines.length) throw new PurchaseError("Add at least one line first.");
    await move(tx, id, ["DRAFT"], { status: "PENDING_APPROVAL" });
    const total = orderTotal(po.lines, po);
    const chain = await approvalChain(tx, total, po);
    // Phase 507: named approvers none of whom can open the order would leave it waiting without a word.
    for (const c of chain) {
      if (c.approverIds.length && !(await stepApprovers(tx, c.approverIds, po.requestedById, { id, total, currency: po.currency })).length && (await stepApprovers(tx, c.approverIds, po.requestedById, { total, currency: po.currency })).length) {
        throw new PurchaseError(`None of the approvers of "${c.levelName}" can open this order: their role does not let them approve orders of its site. Ask an administrator to choose others.`);
      }
    }
    // With approver limits, every step needs someone who may approve this total.
    if ((await getSetting("operations", tx)).poApproverLimit) {
      for (const c of chain) {
        if (!(await stepApprovers(tx, c.approverIds, po.requestedById, { id, total, currency: po.currency })).length) {
          throw new PurchaseError(`Nobody who may approve "${c.levelName}" has an approval limit that covers this order's total.`);
        }
      }
    }
    // A resubmitted order starts its chain again.
    await tx.purchaseApproval.deleteMany({ where: { orderId: id } });
    await tx.purchaseApproval.createMany({ data: chain.map((c, i) => ({ orderId: id, levelName: c.levelName, approverIds: c.approverIds, sortOrder: i })) });
    await audit(tx, id, actor, "purchase.submitted", { detail: chain.map((c) => c.levelName).join(" → ") });
    await askStep(tx, po, chain[0], total, actor);
  });
}

/** Phase 443: the steps still to decide, of orders waiting for approval, that name this person. */
export async function purchaseStepsNaming(tx: Tx | typeof db, userId: string) {
  return tx.purchaseApproval.findMany({
    where: { status: "PENDING", approverIds: { has: userId }, order: { status: "PENDING_APPROVAL", deletedAt: null } },
    orderBy: [{ order: { number: "asc" } }, { sortOrder: "asc" }],
    select: { id: true, orderId: true },
  });
}

/**
 * Phase 443: puts `to` in the place of someone who has left on every step that names them. Left as
 * it is when `to` raised the order, may not approve purchases, or has a limit below its total. The
 * new approver is told of a step that waits now, as when it was sent.
 */
export async function movePurchaseSteps(from: { id: string; name: string }, to: { id: string; name: string; email: string }, actor: { id: string; name: string }) {
  const out: ("moved" | "gone" | { name: string; why: string })[] = [];
  for (const { id, orderId } of await purchaseStepsNaming(db, from.id)) {
    out.push(
      await db.$transaction(async (tx) => {
        const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
        const step = await tx.purchaseApproval.findUnique({ where: { id } });
        if (!step || step.status !== "PENDING" || !step.approverIds.includes(from.id) || po.status !== "PENDING_APPROVAL") return "gone" as const;
        const name = await purchaseRef(po.number);
        const total = orderTotal(po.lines, po);
        if (po.requestedById === to.id) return { name, why: `${to.name} raised it` };
        const mayApprove = await tx.user.count({ where: { id: to.id, userType: "TECHNICIAN", roles: { some: { role: { permissions: { some: { module: "purchases", action: "approve" } } } } } } });
        if (!mayApprove) return { name, why: `${to.name} may not approve purchases` };
        const person = await tx.user.findUnique({ where: { id: to.id }, include: USER_CONTEXT_INCLUDE });
        if (!person || !(await reaches(tx, toCurrentUser(person), orderId))) return { name, why: `${to.name}'s role does not reach it` };
        if (!(await mayApproveAmount(tx, to.id, { total, currency: po.currency }))) return { name, why: `its total is above ${to.name}'s approval limit` };
        const already = step.approverIds.includes(to.id);
        const approverIds = [...new Set(step.approverIds.map((x) => (x === from.id ? to.id : x)))];
        // Guarded on the list read above, so a step decided or changed meanwhile is left alone.
        const claimed = await tx.purchaseApproval.updateMany({ where: { id, status: "PENDING", approverIds: { equals: step.approverIds } }, data: { approverIds } });
        if (!claimed.count) return "gone" as const;
        await audit(tx, orderId, { id: actor.id, type: "user" }, "purchase.approval_moved", { detail: `${step.levelName}: moved from ${from.name} to ${to.name}` });
        const current = await tx.purchaseApproval.findFirst({ where: { orderId, status: "PENDING" }, orderBy: { sortOrder: "asc" }, select: { id: true } });
        if (current?.id === id && !already) await askStep(tx, po, { levelName: step.levelName, approverIds: [to.id] }, total, { ...actor, type: "user" });
        return "moved" as const;
      }),
    );
  }
  return out;
}
/** May this person decide the order's current step? (They also need purchases.approve.) */
export async function canDecideStep(orderId: string, userId: string) {
  const po = await db.purchaseOrder.findUnique({ where: { id: orderId }, include: { lines: true } });
  if (!po || po.deletedAt || po.status !== "PENDING_APPROVAL" || po.requestedById === userId) return false;
  const step = await db.purchaseApproval.findFirst({ where: { orderId, status: "PENDING" }, orderBy: { sortOrder: "asc" } });
  if (!step || (step.approverIds.length && !step.approverIds.includes(userId))) return false;
  return mayApproveAmount(db, userId, { total: orderTotal(po.lines, po), currency: po.currency });
}

/** Within the person's approval limit (always, when limits are off). */
export async function mayApproveAmount(tx: Tx | typeof db, userId: string, order: OrderAmount) {
  return (await tx.user.count({ where: { AND: [{ id: userId }, await withinLimit(tx, order)] } })) === 1;
}

/**
 * Decides the order's current approval step. Callers check purchases.approve; this refuses the
 * requester, people who are not approvers for the step, and orders not waiting. The last
 * approval approves the order; a rejection at any step rejects it.
 */
export async function decidePurchase(id: string, approve: boolean, comment: string | null, actor: Actor) {
  if (!approve && !comment?.trim()) throw new PurchaseError("Say why you reject it.", { comment: ["Say why you reject it."] });
  await db.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: true, requestedBy: { select: { email: true, isActive: true } } } });
    if (!po || po.deletedAt) throw new PurchaseError("That order no longer exists.");
    if (po.requestedById === actor.id) throw new PurchaseError("You cannot approve your own order.");
    if (po.status !== "PENDING_APPROVAL") throw new PurchaseError("This order has changed. Reload and try again.");
    let step = await tx.purchaseApproval.findFirst({ where: { orderId: id, status: "PENDING" }, orderBy: { sortOrder: "asc" } });
    if (!step) {
      // Orders submitted before approval chains existed: one implicit step.
      step = await tx.purchaseApproval.create({ data: { orderId: id, levelName: "Approval", sortOrder: 0 } });
    }
    if (step.approverIds.length && !step.approverIds.includes(actor.id)) throw new PurchaseError(`Only the approvers for "${step.levelName}" can decide this step.`);
    if (approve && !(await mayApproveAmount(tx, actor.id, { total: orderTotal(po.lines, po), currency: po.currency }))) {
      throw new PurchaseError("This order's total is above your approval limit.");
    }
    // Guarded, so two approvers deciding at once cannot both win.
    const claimed = await tx.purchaseApproval.updateMany({ where: { id: step.id, status: "PENDING" }, data: { status: approve ? "APPROVED" : "REJECTED", decidedById: actor.id, decidedAt: new Date(), comment: comment || null } });
    if (claimed.count !== 1) throw new PurchaseError("This order has changed. Reload and try again.");
    await audit(tx, id, actor, approve ? "purchase.step_approved" : "purchase.rejected", { detail: `${step.levelName}${comment ? `: ${comment}` : ""}` });

    const next = approve ? await tx.purchaseApproval.findFirst({ where: { orderId: id, status: "PENDING" }, orderBy: { sortOrder: "asc" } }) : null;
    if (next) {
      await askStep(tx, po, next, orderTotal(po.lines, po), actor);
      return;
    }
    await move(tx, id, ["PENDING_APPROVAL"], { status: approve ? "APPROVED" : "REJECTED", approvedById: actor.id, decidedAt: new Date(), decisionComment: comment || null });
    if (approve) await audit(tx, id, actor, "purchase.approved");
    else await notifyRequestTechnician(tx, po, "purchase.request.rejected", actor, comment);
    let told: string | null = null;
    if (po.requestedBy.isActive) {
      const ref = await purchaseRef(po.number);
      const url = `${appUrl()}/purchases/${id}`;
      const sent = await notifyEvent(
        tx,
        "purchase.decided.requester",
        { "purchase.ref": ref, "purchase.title": po.title, "purchase.decision": approve ? "approved" : "rejected", "purchase.comment": comment ? `Comment: ${comment}` : "", "actor.name": actor.name },
        [po.requestedBy.email],
        { entityType: "PurchaseOrder", entityId: id, link: { label: "Open the order", url } },
      );
      if (sent) told = po.requestedBy.email;
    }
    await notifyOrderParties(tx, id, approve ? "purchase.approved.parties" : "purchase.rejected.parties", actor, { "purchase.comment": comment ? `Comment: ${comment}` : "" }, [told]);
  });
}

export async function markOrdered(id: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    await move(tx, id, ["APPROVED"], { status: "ORDERED", orderedAt: new Date() });
    await audit(tx, id, actor, "purchase.ordered");
    await notifyOrderParties(tx, id, "purchase.ordered.parties", actor);
  });
}

/**
 * Closes a received (or partly received) order: nothing more is expected. Purchase order
 * closure rules (Setup > Closure rules) list what must be filled in first.
 */
export async function closePurchase(id: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: { select: { costCenterId: true, glCodeId: true } } } });
    if (!po) throw new PurchaseError("That order no longer exists.");
    const rules = (await getSetting("closureRules", tx)).purchase.requiredFields;
    const missing = [
      rules.includes("requiredBy") && !po.requiredBy ? "a required-by date" : "",
      // Phase 266: a line "Same as the order" has the order's own, as the form says.
      rules.includes("costCenter") && po.lines.some((l) => !(l.costCenterId ?? po.costCenterId)) ? "a cost centre on every line" : "",
      rules.includes("glCode") && po.lines.some((l) => !(l.glCodeId ?? po.glCodeId)) ? "a GL code on every line" : "",
    ].filter(Boolean);
    if (missing.length) throw new PurchaseError(`Add ${missing.join(", ")} before closing the order.`);
    await move(tx, id, ["RECEIVED", "PARTLY_RECEIVED"], { status: "CLOSED", closedAt: new Date() });
    await audit(tx, id, actor, "purchase.closed");
    const told = await notifyPurchaseRequester(tx, po, "purchase.closed.requester", actor);
    await notifyOrderParties(tx, id, "purchase.closed.parties", actor, {}, [told]);
  });
}

export async function cancelPurchase(id: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const received = await tx.purchaseLine.count({ where: { orderId: id, receivedQty: { gt: 0 } } });
    if (received) throw new PurchaseError("Goods have been received on this order; it cannot be cancelled.");
    await move(tx, id, ["DRAFT", "PENDING_APPROVAL", "APPROVED", "REJECTED", "ORDERED"], { status: "CANCELLED" });
    await audit(tx, id, actor, "purchase.cancelled");
    const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id } });
    await notifyRequestTechnician(tx, po, "purchase.request.canceled", actor);
    await notifyOrderParties(tx, id, "purchase.canceled.parties", actor);
  });
}

/** Phase 192: days an order stays in the trash before it is deleted for good (the reference's 30). */
export const PURCHASE_TRASH_DAYS = 30;

/**
 * Phase 192: Delete on the list and on an order's page, as in the reference: the selected orders
 * the person may delete (their delete scope), in any status, go to the trash. Returns how many went.
 */
export async function trashPurchases(user: ScopedUser, ids: string[], actor: Actor): Promise<number> {
  const scope = purchaseWhereFor(user, "delete");
  if (!scope || !ids.length) return 0;
  const allowed = await db.purchaseOrder.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } });
  let done = 0;
  for (const { id } of allowed) {
    const went = await db.$transaction(async (tx) => {
      // Only one still in use: a second Delete at the same moment does nothing.
      const n = await tx.purchaseOrder.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
      if (n.count) await audit(tx, id, actor, "purchase.deleted");
      return n.count === 1;
    });
    if (went) done++;
  }
  return done;
}

/** Phase 192: Restore on Trashed purchase orders, within the person's delete scope. Returns how many came back. */
export async function restorePurchases(user: ScopedUser, ids: string[], actor: Actor): Promise<number> {
  const scope = purchaseTrashWhereFor(user);
  if (!scope || !ids.length) return 0;
  const allowed = await db.purchaseOrder.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } });
  let done = 0;
  for (const { id } of allowed) {
    const back = await db.$transaction(async (tx) => {
      const n = await tx.purchaseOrder.updateMany({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null } });
      if (n.count) await audit(tx, id, actor, "purchase.restored");
      return n.count === 1;
    });
    if (back) done++;
  }
  return done;
}

/**
 * Phase 192: deletes one trashed order for good, with its lines, approvals, invoices, payments,
 * notes and contract links (the database takes them with it). Assets received on it stay, without
 * the link to the order line; a service request it was for stays. The row is locked first, so an
 * order restored at the same moment is left alone. A "Deleted for good" history row outlives it.
 * False when it is no longer in the trash. `actor` null: the purge.
 */
export async function deletePurchaseForGood(id: string, actor: Actor | null) {
  return db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "PurchaseOrder" WHERE id = ${id} AND "deletedAt" IS NOT NULL FOR UPDATE`;
    if (!locked) return false;
    const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, select: { number: true, title: true } });
    await tx.purchaseOrder.delete({ where: { id } });
    await audit(tx, id, actor ?? { id: null, type: "system" }, "purchase.purged", { detail: `${await purchaseRef(po.number)} ${po.title}` });
    return true;
  });
}

/** Phase 192: Delete on Trashed purchase orders, for the selected ones within the delete scope. Returns how many went. */
export async function deletePurchasesForGood(user: ScopedUser, ids: string[], actor: Actor): Promise<number> {
  const scope = purchaseTrashWhereFor(user);
  if (!scope || !ids.length) return 0;
  const allowed = await db.purchaseOrder.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } });
  let done = 0;
  for (const { id } of allowed) if (await deletePurchaseForGood(id, actor)) done++;
  return done;
}

/** Phase 192: deletes for good the orders trashed more than the days kept ago (the worker runs it daily; Phase 381: days from Setup > Data retention). */
export async function purgeTrashedPurchases(now = new Date(), days?: number) {
  const before = daysBefore(now, days ?? (await trashDays()));
  const old = await db.purchaseOrder.findMany({ where: { deletedAt: { lt: before } }, select: { id: true } });
  let done = 0;
  for (const { id } of old) if (await deletePurchaseForGood(id, null)) done++;
  return done;
}

/**
 * Records goods received. Quantities never exceed what was ordered; the lines are locked so a
 * double click cannot receive twice. Lines with a product become in-store assets.
 */
export async function receiveGoods(id: string, quantities: Record<string, number>, actor: Actor) {
  const wanted = Object.entries(quantities).filter(([, q]) => q > 0);
  if (!wanted.length) throw new PurchaseError("Enter how many arrived.");
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id} FOR UPDATE`;
      const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: { include: { product: true } } } });
      if (!po || po.deletedAt) throw new PurchaseError("That order no longer exists.");
      if (po.status !== "ORDERED" && po.status !== "PARTLY_RECEIVED") throw new PurchaseError("Only ordered goods can be received.");
      const inStore = await tx.assetState.findUnique({ where: { systemKey: "in_store" } });
      let created = 0;
      for (const [lineId, qty] of wanted) {
        const line = po.lines.find((l) => l.id === lineId);
        if (!line) throw new PurchaseError("That line is not on this order.");
        if (!Number.isInteger(qty) || qty < 0) throw new PurchaseError("Quantities must be whole numbers.");
        if (line.receivedQty + qty > line.quantity) throw new PurchaseError(`Only ${line.quantity - line.receivedQty} more of "${line.description}" are expected.`);
        await tx.purchaseLine.update({ where: { id: line.id }, data: { receivedQty: { increment: qty } } });
        if (line.productId) {
          // The vendor's warranty for the product (its price list) dates each asset's warranty.
          const terms = po.vendorId ? await tx.vendorItem.findFirst({ where: { vendorId: po.vendorId, productId: line.productId }, select: { periodMonths: true } }) : null;
          const warrantyExpiry = terms?.periodMonths ? DateTime.now().plus({ months: terms.periodMonths }).toJSDate() : null;
          for (let i = 0; i < qty; i++) {
            const asset = await createAsset(
              {
                name: line.product?.name ?? line.description,
                productId: line.productId,
                vendorId: po.vendorId,
                siteId: po.siteId,
                purchaseDate: new Date(),
                purchaseCost: Number(line.unitPrice),
                warrantyExpiry,
                stateId: inStore?.id ?? null,
                notes: `Received on ${await purchaseRef(po.number)}`,
              },
              { id: actor.id, name: actor.name, type: "user" },
              tx,
              { acknowledge: false },
            );
            await tx.asset.update({ where: { id: asset.id }, data: { purchaseLineId: line.id } });
            created++;
          }
        }
      }
      const lines = await tx.purchaseLine.findMany({ where: { orderId: id } });
      const complete = lines.every((l) => l.receivedQty >= l.quantity);
      await tx.purchaseOrder.update({ where: { id }, data: { status: complete ? "RECEIVED" : "PARTLY_RECEIVED" } });
      await audit(tx, id, actor, "purchase.received", { detail: `${wanted.reduce((s, [, q]) => s + q, 0)} item(s) received, ${created} asset(s) added` });
      // Every receipt that leaves goods still to come is "partly received"; the last one is "received".
      await notifyRequestTechnician(tx, po, complete ? "purchase.request.received" : "purchase.request.partly", actor);
      if (complete) await notifyPurchaseRequester(tx, po, "purchase.received.requester", actor);
      return { created, complete };
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}
