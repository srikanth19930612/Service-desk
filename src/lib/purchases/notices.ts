// The purchase rules of Setup > Notification rules > Purchase, besides the approval mails in
// ./service: the technician of the order's service request when the order is rejected,
// received, partly received or canceled; the person who raised it when it is received or
// closed; and (from the worker) the owner when an order is overdue. Nobody hears of their
// own action.
//
// An order can be raised for a service request (the reference's "associated service
// request"): linked from the order's page, by people who can see the request.
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";

type Tx = Prisma.TransactionClient | typeof db;
type Actor = { id: string | null; name: string };
type Order = { id: string; number: number; title: string; requestId: string | null; requestedById: string };

const ref = async (tx: Tx, number: number) => `${(await getSetting("operations", tx)).purchasePrefix}${number}`;
const link = (id: string) => ({ label: "Open the order", url: `${appUrl()}/purchases/${id}` });

/** The technician of the order's service request hears what happened to the order. */
export async function notifyRequestTechnician(tx: Tx, po: Order, event: "purchase.request.rejected" | "purchase.request.received" | "purchase.request.partly" | "purchase.request.canceled", actor: Actor, comment: string | null = null) {
  if (!po.requestId) return;
  const r = await tx.request.findUnique({ where: { id: po.requestId }, select: { number: true, kind: true, subject: true, technician: { select: { id: true, name: true, email: true, isActive: true } } } });
  const tech = r?.technician;
  if (!r || !tech?.isActive || tech.id === actor.id) return;
  await notifyEvent(
    tx,
    event,
    {
      "purchase.ref": await ref(tx, po.number),
      "purchase.title": po.title,
      "purchase.comment": comment ? `Comment: ${comment}` : "",
      "request.ref": formatRef(r, await getSetting("requests", tx)),
      "request.subject": r.subject,
      "user.name": tech.name,
      "actor.name": actor.name,
    },
    [tech.email],
    { entityType: "PurchaseOrder", entityId: po.id, link: link(po.id) },
  );
}

/** The person who raised the order hears it was received or closed. */
/** Returns the address told, or null. */
export async function notifyPurchaseRequester(tx: Tx, po: Order, event: "purchase.received.requester" | "purchase.closed.requester", actor: Actor) {
  if (po.requestedById === actor.id) return null;
  const u = await tx.user.findUnique({ where: { id: po.requestedById }, select: { name: true, email: true, isActive: true } });
  if (!u?.isActive) return null;
  const told = await notifyEvent(tx, event, { "purchase.ref": await ref(tx, po.number), "purchase.title": po.title, "user.name": u.name, "actor.name": actor.name }, [u.email], {
    entityType: "PurchaseOrder",
    entityId: po.id,
    link: link(po.id),
  });
  return told ? u.email : null;
}

export type PartiesEvent =
  | "purchase.approved.parties"
  | "purchase.rejected.parties"
  | "purchase.closed.parties"
  | "purchase.canceled.parties"
  | "purchase.ordered.parties"
  | "purchase.invoice.parties"
  | "purchase.payment.parties"
  | "purchase.note.parties";

/**
 * The reference's "PO owner and approvers": the owner (who raised it, when it has no owner)
 * and everyone on its approval steps (the named approvers, else whoever decided the step),
 * active technicians only, never `except`.
 */
export async function ownerAndApprovers(tx: Tx, orderId: string, except: string | null) {
  const po = await tx.purchaseOrder.findUnique({ where: { id: orderId }, select: { ownerId: true, requestedById: true, approvals: { select: { approverIds: true, decidedById: true } } } });
  if (!po) return [];
  const ids = new Set<string>([po.ownerId ?? po.requestedById]);
  for (const a of po.approvals) {
    for (const id of a.approverIds.length ? a.approverIds : [a.decidedById]) if (id) ids.add(id);
  }
  if (except) ids.delete(except);
  const users = await tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true, userType: "TECHNICIAN" }, select: { email: true } });
  return users.map((u) => u.email);
}

/**
 * One of the "to PO owner and approvers" templates. `values` adds to the order's own;
 * `told` are addresses another rule already mailed about the same thing.
 */
export async function notifyOrderParties(tx: Tx, orderId: string, event: PartiesEvent, actor: Actor, values: Record<string, string> = {}, told: (string | null)[] = []) {
  const po = await tx.purchaseOrder.findUnique({ where: { id: orderId }, select: { id: true, number: true, title: true, vendor: { select: { name: true } } } });
  if (!po) return;
  await notifyEvent(
    tx,
    event,
    { "purchase.ref": await ref(tx, po.number), "purchase.title": po.title, "purchase.vendor": po.vendor?.name ?? "no vendor", "actor.name": actor.name, ...values },
    (await ownerAndApprovers(tx, orderId, actor.id)).filter((e) => !told.some((t) => t?.toLowerCase() === e.toLowerCase())),
    { entityType: "PurchaseOrder", entityId: po.id, link: link(po.id) },
  );
}

const STATUS_WORDS: Record<string, string> = { APPROVED: "approved but not ordered", ORDERED: "ordered and not received", PARTLY_RECEIVED: "only partly received" };

/**
 * The worker's daily pass: orders approved, ordered or partly received whose required-by date
 * has passed. The owner hears once per date (the person who raised it when there is no
 * owner); the notice is marked whether or not the rule is on, and a new date sends it again.
 */
export async function sendOverdueNotices(now = new Date()) {
  const due = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM "PurchaseOrder"
    WHERE status IN ('APPROVED', 'ORDERED', 'PARTLY_RECEIVED') AND "requiredBy" < ${now}
      AND "requiredBy" IS DISTINCT FROM "overdueNotifiedFor" AND "deletedAt" IS NULL
    ORDER BY "requiredBy"
    LIMIT 1000`;
  let sent = 0;
  for (const { id } of due) {
    const po = await db.purchaseOrder.findUnique({
      where: { id },
      select: { id: true, number: true, title: true, status: true, requiredBy: true, owner: { select: { id: true, name: true, email: true, isActive: true } }, requestedBy: { select: { name: true, email: true, isActive: true } } },
    });
    if (!po?.requiredBy) continue;
    // Claim it first, so two workers never send the same notice.
    const claim = await db.purchaseOrder.updateMany({ where: { id, OR: [{ overdueNotifiedFor: null }, { overdueNotifiedFor: { not: po.requiredBy } }] }, data: { overdueNotifiedFor: po.requiredBy } });
    if (claim.count !== 1) continue;
    const to = po.owner ?? po.requestedBy;
    if (!to.isActive) continue;
    const told = await notifyEvent(
      db,
      "purchase.overdue.owner",
      {
        "purchase.ref": await ref(db, po.number),
        "purchase.title": po.title,
        "purchase.requiredBy": dayText(po.requiredBy),
        "purchase.status": STATUS_WORDS[po.status] ?? po.status.toLowerCase(),
        "user.name": to.name,
      },
      [to.email],
      { entityType: "PurchaseOrder", entityId: po.id, link: link(po.id) },
    );
    if (told) sent++;
  }
  return { sent };
}

export class PurchaseLinkError extends Error {}

/** Links the order to a service request the person can see (`number` null detaches it). */
export async function setPurchaseRequest(poId: string, number: number | null, user: CurrentUser) {
  let requestId: string | null = null;
  if (number !== null) {
    const scope = requestWhereFor(user, "view");
    const r = scope ? await db.request.findFirst({ where: { AND: [scope, { number }] }, select: { id: true, kind: true } }) : null;
    if (!r) throw new PurchaseLinkError("No request with that number that you can see.");
    if (r.kind !== "SERVICE_REQUEST") throw new PurchaseLinkError("Purchase orders are raised for service requests, not incidents.");
    requestId = r.id;
  }
  await db.$transaction(async (tx) => {
    await tx.purchaseOrder.update({ where: { id: poId }, data: { requestId } });
    await tx.auditLog.create({
      data: { actorId: user.id, actorType: "user", action: requestId ? "purchase.request_linked" : "purchase.request_unlinked", entityType: "PurchaseOrder", entityId: poId, changes: number ? { detail: `#${number}` } : undefined },
    });
  });
}
