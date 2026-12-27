// Phase 58: the reference's purchase order templates, notes, the approval reminder and
// Email the PO Owner / Vendor.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addInvoice, addPayment } from "@/lib/purchases/billing";
import { addPurchaseNote, composeDraft, purchaseConversations, remindApprovers, sendPaymentOverdueNotices, sendPurchaseEmail } from "@/lib/purchases/mails";
import { ownerAndApprovers } from "@/lib/purchases/notices";
import { cancelPurchase, closePurchase, decidePurchase, markOrdered } from "@/lib/purchases/service";

const MARK = "@p58.int.test";
const P = "INTP58 ";
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let vendorId = "";
let nextNumber = 9_580_000;
const DAY = 86_400_000;

const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const mailsTo = (orderId: string, who: string, subject: RegExp) =>
  db.emailMessage.findMany({ where: { entityType: "PurchaseOrder", entityId: orderId, toAddresses: { has: `${who}${MARK}` } } }).then((rows) => rows.filter((m) => subject.test(m.subject)));

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = pos.map((x) => x.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: ids } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await db.role.deleteMany({ where: { name: `${P}Approver` } });
}

beforeAll(async () => {
  await cleanup();
  // Phase 507: a step asks only people whose role lets them approve the order.
  const roleId = (await db.role.create({ data: { name: `${P}Approver`, permissions: { create: [{ module: "purchases", action: "approve", scope: "ALL" }] } } })).id;
  for (const name of ["actor", "owner", "raiser", "approver", "decider", "outsider"]) {
    people[name] = { id: "", name: `P58 ${name}`, email: `${name}${MARK}` };
    people[name].id = (await db.user.create({ data: { email: people[name].email, name: people[name].name, userType: "TECHNICIAN", ...(name === "approver" || name === "decider" ? { roles: { create: { roleId } } } : {}) } })).id;
  }
  vendorId = (await db.vendor.create({ data: { name: `${P}Supplies`, contactName: "Vic Vendor", email: `vendor${MARK}` } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** An order raised by "raiser", owned by "owner", with one step named for "approver". */
async function order(title: string, status: "PENDING_APPROVAL" | "APPROVED" | "ORDERED" | "RECEIVED", extra: object = {}) {
  const po = await db.purchaseOrder.create({
    data: {
      number: nextNumber++,
      title: `${P}${title}`,
      status,
      requestedById: people.raiser.id,
      ownerId: people.owner.id,
      vendorId,
      lines: { create: { description: "Monitor", quantity: 2, unitPrice: 200, receivedQty: status === "RECEIVED" ? 2 : 0 } },
      ...extra,
    },
  });
  await db.purchaseApproval.create({
    data: { orderId: po.id, levelName: "Manager", sortOrder: 0, approverIds: [people.approver.id, people.actor.id], ...(status === "PENDING_APPROVAL" ? {} : { status: "APPROVED", decidedById: people.approver.id, decidedAt: new Date() }) },
  });
  return po;
}

describe("PO owner and approvers", () => {
  it("are the owner and the step's approvers, never the person acting", async () => {
    const po = await order("Who hears", "APPROVED");
    expect((await ownerAndApprovers(db, po.id, people.actor.id)).sort()).toEqual([people.owner.email, people.approver.email].sort());
    // A step with nobody named counts whoever decided it; no owner means who raised it.
    const open = await order("Anyone may approve", "APPROVED", { ownerId: null });
    await db.purchaseApproval.updateMany({ where: { orderId: open.id }, data: { approverIds: [], decidedById: people.decider.id } });
    expect((await ownerAndApprovers(db, open.id, null)).sort()).toEqual([people.raiser.email, people.decider.email].sort());
  });

  it("hear of approval, ordering, invoices, payments, closing and cancelling", async () => {
    const po = await order("Monitors", "PENDING_APPROVAL");
    await decidePurchase(po.id, true, "Fine", actorOf(people.approver));
    expect(await mailsTo(po.id, "owner", /Approved:/)).toHaveLength(1);
    expect(await mailsTo(po.id, "approver", /Approved:/)).toHaveLength(0);
    await markOrdered(po.id, actorOf(people.actor));
    expect(await mailsTo(po.id, "approver", /Ordered:/)).toHaveLength(1);
    await addInvoice(po.id, { number: "INV-58", invoiceDate: "2026-10-01", dueDate: "2026-10-15", amount: 400 }, people.actor);
    const [invoiceMail] = await mailsTo(po.id, "owner", /Invoice INV-58 received/);
    expect(invoiceMail.textBody).toContain("15 Oct 2026");
    await addPayment(po.id, { paidAt: "2026-10-16", amount: 150, reference: "TX-9" }, people.actor);
    expect((await mailsTo(po.id, "owner", /Payment recorded/))[0].textBody).toContain("TX-9");
    await db.purchaseLine.updateMany({ where: { orderId: po.id }, data: { receivedQty: 2 } });
    await db.purchaseOrder.update({ where: { id: po.id }, data: { status: "RECEIVED" } });
    await closePurchase(po.id, actorOf(people.actor));
    expect(await mailsTo(po.id, "owner", /Closed:/)).toHaveLength(1);
    // The actor is an approver of the step but did these things, so heard of none of them.
    expect(await mailsTo(po.id, "actor", /Ordered:|Invoice|Payment|Closed:/)).toHaveLength(0);

    const dropped = await order("Dropped", "APPROVED");
    await cancelPurchase(dropped.id, actorOf(people.actor));
    expect(await mailsTo(dropped.id, "owner", /Canceled:/)).toHaveLength(1);
    const refused = await order("Refused", "PENDING_APPROVAL");
    await decidePurchase(refused.id, false, "Too dear", actorOf(people.approver));
    expect((await mailsTo(refused.id, "owner", /Rejected:/))[0].textBody).toContain("Too dear");
  });
});

describe("no double mail", () => {
  it("the raiser of an order without an owner hears of the decision once", async () => {
    const po = await order("No owner", "PENDING_APPROVAL", { ownerId: null });
    await decidePurchase(po.id, true, null, actorOf(people.approver));
    const all = await db.emailMessage.findMany({ where: { entityType: "PurchaseOrder", entityId: po.id, toAddresses: { has: people.raiser.email } } });
    expect(all).toHaveLength(1);
  });
});

describe("approval reminder", () => {
  it("goes to the step's approvers, at most once an hour, only while the order waits", async () => {
    const po = await order("Remind", "PENDING_APPROVAL");
    const now = new Date();
    await remindApprovers(po.id, people.raiser, now);
    expect(await mailsTo(po.id, "approver", /Reminder: waiting for your approval/)).toHaveLength(1);
    await expect(remindApprovers(po.id, people.raiser, new Date(now.getTime() + 10 * 60_000))).rejects.toThrow(/less than an hour/);
    await remindApprovers(po.id, people.raiser, new Date(now.getTime() + 61 * 60_000));
    expect(await mailsTo(po.id, "approver", /Reminder/)).toHaveLength(2);
    // The person reminding is not mailed, even as an approver of the step.
    const actorHad = (await mailsTo(po.id, "actor", /Reminder/)).length;
    await remindApprovers(po.id, people.actor, new Date(now.getTime() + 125 * 60_000));
    expect(await mailsTo(po.id, "approver", /Reminder/)).toHaveLength(3);
    expect(await mailsTo(po.id, "actor", /Reminder/)).toHaveLength(actorHad);
    // With the rule off nothing is sent and nothing is stamped.
    const prior = await db.notificationTemplate.findUnique({ where: { event: "purchase.approval.reminder" } });
    await db.notificationTemplate.upsert({ where: { event: "purchase.approval.reminder" }, update: { enabled: false }, create: { event: "purchase.approval.reminder", enabled: false, subject: "x", body: "x" } });
    try {
      const later = new Date(now.getTime() + 190 * 60_000);
      await expect(remindApprovers(po.id, people.raiser, later)).rejects.toThrow(/turned off/);
      expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).approvalRemindedAt?.getTime()).toBe(now.getTime() + 125 * 60_000);
    } finally {
      await db.notificationTemplate.delete({ where: { event: "purchase.approval.reminder" } });
      if (prior) await db.notificationTemplate.create({ data: { ...prior, recipients: prior.recipients ?? undefined } });
    }
    const done = await order("Already approved", "APPROVED");
    await expect(remindApprovers(done.id, people.raiser)).rejects.toThrow(/not waiting/);
  });
});

describe("notes and Email the PO Owner / Vendor", () => {
  it("keep notes, mail the owner and approvers, and send compose mails only to the order's own people", async () => {
    const po = await order("Notes", "ORDERED");
    await expect(addPurchaseNote(po.id, " ", people.actor)).rejects.toThrow(/note/);
    await addPurchaseNote(po.id, "Vendor promised delivery on Friday.", people.actor);
    expect((await mailsTo(po.id, "owner", /Note on/))[0].textBody).toContain("delivery on Friday");

    const draft = await composeDraft(po.id, "vendor");
    expect(draft.to).toEqual({ name: "Vic Vendor", email: `vendor${MARK}` });
    expect(draft.body).toContain("Hello Vic Vendor");
    await expect(sendPurchaseEmail(po.id, "vendor", { subject: " ", body: "x" }, people.actor)).rejects.toThrow(/highlighted/);
    await sendPurchaseEmail(po.id, "vendor", { subject: "Delivery\nslot", body: "Please confirm Friday." }, people.actor);
    const [m] = await mailsTo(po.id, "vendor", /Delivery slot/);
    expect(m.toAddresses).toEqual([`vendor${MARK}`]);
    expect((await composeDraft(po.id, "owner")).to?.email).toBe(people.owner.email);

    const feed = await purchaseConversations(po.id);
    expect(feed.some((i) => i.kind === "note")).toBe(true);
    expect(feed.some((i) => i.kind === "email" && i.title === "Delivery slot")).toBe(true);

    const bare = await order("No vendor", "ORDERED", { vendorId: null });
    await expect(sendPurchaseEmail(bare.id, "vendor", { subject: "Hi", body: "Hi" }, people.actor)).rejects.toThrow(/no email address/);
  });
});

describe("payment overdue", () => {
  it("tells the owner once per due date about unpaid invoices only", async () => {
    const now = new Date();
    const past = new Date(now.getTime() - 5 * DAY).toISOString().slice(0, 10);
    const po = await order("Unpaid", "ORDERED");
    const inv = await addInvoice(po.id, { number: "INV-LATE", invoiceDate: past, dueDate: past, amount: 400 }, people.actor);
    const settled = await order("Paid", "ORDERED");
    await addInvoice(settled.id, { number: "INV-PAID", invoiceDate: past, dueDate: past, amount: 400 }, people.actor);
    await addPayment(settled.id, { paidAt: past, amount: 400 }, people.actor);

    await sendPaymentOverdueNotices(now);
    await sendPaymentOverdueNotices(now);
    expect(await mailsTo(po.id, "owner", /Payment overdue: invoice INV-LATE/)).toHaveLength(1);
    expect(await mailsTo(settled.id, "owner", /Payment overdue/)).toHaveLength(0);
    // Both invoices are marked, so neither is looked at again until its due date moves.
    expect((await db.purchaseInvoice.findUniqueOrThrow({ where: { id: inv.id } })).overdueNotifiedFor).not.toBeNull();
  });
});
