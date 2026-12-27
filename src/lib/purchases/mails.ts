// The rest of the reference's purchase templates, besides those sent from ./service and
// ./billing: the approval reminder, notes on an order, Email the PO Owner / Email the PO
// Vendor written from the order's page, and (from the worker) payment overdue. Everything
// mailed about an order, and its notes, show in its Conversations tab.
//
// Callers check what the person may do with the order. The compose mails go only to the
// order's owner or its vendor's address: the form never chooses the recipient.
import * as z from "zod";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { todayIso } from "@/lib/time";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { formatMoney } from "@/lib/money";
import { notifyEvent } from "@/lib/notify-event";
import { NOTIFICATION_EVENTS, renderTemplate } from "@/lib/requests/notification-events";
import { getSetting } from "@/lib/settings";
import { notifyOrderParties } from "./notices";
import { orderTotal, PurchaseError, purchaseRef, stepApprovers } from "./service";

type Actor = { id: string; name: string };
const link = (id: string) => ({ label: "Open the order", url: `${appUrl()}/purchases/${id}` });
const day = (d: Date | null) => (d ? dayText(d) : "no date");
/** One reminder an hour at most, so a double click or an impatient owner cannot flood approvers. */
const REMINDER_GAP_MS = 60 * 60 * 1000;

async function load(id: string) {
  const po = await db.purchaseOrder.findUnique({
    where: { id },
    include: { vendor: { select: { name: true, email: true, contactName: true } }, owner: { select: { name: true, email: true, isActive: true } }, requestedBy: { select: { name: true, email: true, isActive: true } } },
  });
  // Phase 192: an order in the trash takes no reminders, notes or mails.
  if (!po || po.deletedAt) throw new PurchaseError("That order no longer exists.");
  return po;
}
type Loaded = Awaited<ReturnType<typeof load>>;

/** Approval Reminder: the approvers of the step the order waits on hear again. */
export async function remindApprovers(id: string, actor: Actor, now = new Date()) {
  const po = await load(id);
  if (po.status !== "PENDING_APPROVAL") throw new PurchaseError("The order is not waiting for approval.");
  const step = await db.purchaseApproval.findFirst({ where: { orderId: id, status: "PENDING" }, orderBy: { sortOrder: "asc" } });
  if (!step) throw new PurchaseError("The order is not waiting for approval.");
  const me = (await db.user.findUnique({ where: { id: actor.id }, select: { email: true } }))?.email.toLowerCase();
  const lines = await db.purchaseLine.findMany({ where: { orderId: id }, select: { quantity: true, unitPrice: true, taxRate: true } });
  const approvers = (await stepApprovers(db, step.approverIds, po.requestedById, { id, total: orderTotal(lines, po), currency: po.currency })).map((a) => a.email).filter((e) => e.toLowerCase() !== me);
  if (!approvers.length) throw new PurchaseError("Nobody else can approve this step.");
  await db.$transaction(async (tx) => {
    // Claimed, so two clicks within the hour send one reminder.
    const claim = await tx.purchaseOrder.updateMany({
      where: { id, status: "PENDING_APPROVAL", OR: [{ approvalRemindedAt: null }, { approvalRemindedAt: { lt: new Date(now.getTime() - REMINDER_GAP_MS) } }] },
      data: { approvalRemindedAt: now },
    });
    if (claim.count !== 1) throw new PurchaseError("A reminder went out less than an hour ago.");
    const sent = await notifyEvent(
      tx,
      "purchase.approval.reminder",
      { "purchase.ref": await purchaseRef(po.number), "purchase.title": po.title, "purchase.step": step.levelName, "actor.name": actor.name },
      approvers,
      { entityType: "PurchaseOrder", entityId: id, link: { label: "Review it", url: link(id).url } },
    );
    // Thrown inside the transaction, so the stamp goes too.
    if (!sent) throw new PurchaseError("The approval reminder is turned off in Setup > Notification rules.");
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: "purchase.approval_reminded", entityType: "PurchaseOrder", entityId: id, changes: { detail: step.levelName } } });
  });
}

export const NoteSchema = z.object({ body: z.string().trim().min(1, { error: "Write the note first." }).max(10_000) });

/** PO Notes Notification: the note stays on the order; the owner and approvers hear. */
export async function addPurchaseNote(id: string, body: string, actor: Actor) {
  const r = NoteSchema.safeParse({ body });
  if (!r.success) throw new PurchaseError("Write the note first.", { body: ["Write the note first."] });
  await load(id);
  await db.$transaction(async (tx) => {
    await tx.purchaseNote.create({ data: { orderId: id, authorId: actor.id, body: r.data.body } });
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: "purchase.note_added", entityType: "PurchaseOrder", entityId: id } });
    await notifyOrderParties(tx, id, "purchase.note.parties", actor, { "note.body": r.data.body });
  });
}

export type ComposeKind = "owner" | "vendor";
const COMPOSE_EVENT = { owner: "purchase.owner.compose", vendor: "purchase.vendor.compose" } as const;

/** Who an Email the PO Owner / Vendor goes to: fixed by the order, or null when there is no one. */
export function composeRecipient(po: Loaded, kind: ComposeKind) {
  if (kind === "owner") {
    const owner = po.owner ?? po.requestedBy;
    return owner.isActive ? { name: owner.name, email: owner.email } : null;
  }
  return po.vendor?.email ? { name: po.vendor.contactName ?? po.vendor.name, email: po.vendor.email } : null;
}

/** The form's starting subject and text: the admin's saved template, else the default. */
export async function composeDraft(id: string, kind: ComposeKind) {
  const po = await load(id);
  const def = NOTIFICATION_EVENTS.find((e) => e.event === COMPOSE_EVENT[kind])!;
  const row = await db.notificationTemplate.findUnique({ where: { event: def.event }, select: { subject: true, body: true } });
  const owner = po.owner ?? po.requestedBy;
  const v = {
    "purchase.ref": await purchaseRef(po.number),
    "purchase.title": po.title,
    "purchase.requiredBy": day(po.requiredBy),
    "owner.name": owner.name,
    "vendor.contact": po.vendor?.contactName ?? po.vendor?.name ?? "",
  };
  return { to: composeRecipient(po, kind), subject: oneLine(renderTemplate(row?.subject ?? def.subject, v)), body: renderTemplate(row?.body ?? def.body, v) };
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export const ComposeSchema = z.object({
  subject: z.string().trim().min(1, { error: "Enter a subject." }).max(250),
  body: z.string().trim().min(1, { error: "Write the message." }).max(20_000),
});

/** Sends the Email the PO Owner / Vendor message to the order's own owner or vendor. */
export async function sendPurchaseEmail(id: string, kind: ComposeKind, input: z.input<typeof ComposeSchema>, actor: Actor) {
  const r = ComposeSchema.safeParse(input);
  if (!r.success) throw new PurchaseError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const po = await load(id);
  const to = composeRecipient(po, kind);
  if (!to) throw new PurchaseError(kind === "owner" ? "The order has no active owner to email." : "The vendor has no email address.");
  const subject = oneLine(r.data.subject);
  await db.$transaction(async (tx) => {
    await enqueueEmail({ to: [to.email], subject, text: r.data.body, html: renderEmailHtml(subject, r.data.body.split(/\n{2,}/)), entityType: "PurchaseOrder", entityId: id }, tx);
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: kind === "owner" ? "purchase.emailed_owner" : "purchase.emailed_vendor", entityType: "PurchaseOrder", entityId: id, changes: { detail: to.email } } });
  });
}

/** The Conversations tab: mails sent about the order and its notes, newest first. */
export async function purchaseConversations(id: string) {
  const [mails, notes] = await Promise.all([
    db.emailMessage.findMany({ where: { entityType: "PurchaseOrder", entityId: id }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, subject: true, textBody: true, toAddresses: true, createdAt: true } }),
    db.purchaseNote.findMany({ where: { orderId: id }, orderBy: { createdAt: "desc" }, take: 200, include: { author: { select: { name: true } } } }),
  ]);
  return [
    ...mails.map((m) => ({ kind: "email" as const, id: m.id, at: m.createdAt, title: m.subject, body: m.textBody ?? "", who: m.toAddresses.join(", ") })),
    ...notes.map((n) => ({ kind: "note" as const, id: n.id, at: n.createdAt, title: "Note", body: n.body, who: n.author?.name ?? "—" })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
}

/**
 * The worker's daily pass for PO Payment Overdue: invoices past their due date that are not
 * paid, on orders still open for billing. An invoice is paid when the payments recorded
 * against it cover it, or when the order's payments cover everything invoiced (payments
 * need not name an invoice). The owner hears once per due date (who raised it, when there
 * is no owner); the invoice is marked whether or not the rule is on.
 */
export async function sendPaymentOverdueNotices(now = new Date()) {
  const today = new Date(`${todayIso(undefined, now)}T00:00:00Z`);
  const due = await db.$queryRaw<{ id: string }[]>`
    SELECT i.id FROM "PurchaseInvoice" i
    JOIN "PurchaseOrder" o ON o.id = i."orderId"
    WHERE i."dueDate" < ${today} AND i."dueDate" IS DISTINCT FROM i."overdueNotifiedFor"
      AND o.status IN ('ORDERED', 'PARTLY_RECEIVED', 'RECEIVED', 'CLOSED') AND o."deletedAt" IS NULL
    ORDER BY i."dueDate"
    LIMIT 1000`;
  let sent = 0;
  for (const { id } of due) {
    const inv = await db.purchaseInvoice.findUnique({
      where: { id },
      include: {
        payments: { select: { amount: true } },
        order: { select: { id: true, number: true, title: true, currency: true, owner: { select: { name: true, email: true, isActive: true } }, requestedBy: { select: { name: true, email: true, isActive: true } }, invoices: { select: { amount: true } }, payments: { select: { amount: true } } } },
      },
    });
    if (!inv?.dueDate) continue;
    const sum = (rows: { amount: unknown }[]) => rows.reduce((s, r) => s + Number(r.amount), 0);
    const paidOnIt = sum(inv.payments);
    const paid = paidOnIt >= Number(inv.amount) || sum(inv.order.payments) >= sum(inv.order.invoices);
    const claim = await db.purchaseInvoice.updateMany({ where: { id, OR: [{ overdueNotifiedFor: null }, { overdueNotifiedFor: { not: inv.dueDate } }] }, data: { overdueNotifiedFor: inv.dueDate } });
    if (claim.count !== 1 || paid) continue;
    const to = inv.order.owner ?? inv.order.requestedBy;
    if (!to.isActive) continue;
    const currency = inv.order.currency ?? (await getSetting("operations")).currency;
    const told = await notifyEvent(
      db,
      "purchase.payment.overdue",
      {
        "purchase.ref": await purchaseRef(inv.order.number),
        "purchase.title": inv.order.title,
        "invoice.number": inv.number,
        "invoice.amount": formatMoney(Number(inv.amount), currency),
        "invoice.dueDate": day(inv.dueDate),
        "invoice.outstanding": formatMoney(Math.max(0, Number(inv.amount) - paidOnIt), currency),
        "user.name": to.name,
      },
      [to.email],
      { entityType: "PurchaseOrder", entityId: inv.order.id, link: link(inv.order.id) },
    );
    if (told) sent++;
  }
  return { sent };
}
