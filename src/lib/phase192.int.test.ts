// Phase 192: Trashed purchase orders, as in the reference: Delete moves orders (in any status) to the
// trash within the person's delete scope; there they are out of every list, search, report and
// notice and take no step; Restore brings them back; Delete in the trash, or the daily purge after
// 30 days, removes them for good with their lines, approvals, billing and notes.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { addInvoice, addPayment } from "@/lib/purchases/billing";
import { addPurchaseNote, remindApprovers } from "@/lib/purchases/mails";
import { sendOverdueNotices } from "@/lib/purchases/notices";
import {
  deletePurchaseForGood,
  deletePurchasesForGood,
  purchaseTrashWhereFor,
  purchaseWhereFor,
  purgeTrashedPurchases,
  receiveGoods,
  restorePurchases,
  savePurchase,
  submitPurchase,
  trashPurchases,
  type Actor,
} from "@/lib/purchases/service";

const MARK = "@p192.int.test";
const P = "INTP192 ";
const DAY = 86_400_000;
let nextNumber = 9_820_000;
type Person = Actor & { email: string };
const people = {} as Record<"admin" | "own" | "reader", Person>;
const g = (action: string, scope: "ALL" | "OWN" = "ALL"): Grant => ({ module: "purchases", action, scope });
const as = (p: Person, grants: Grant[]): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const admin = () => as(people.admin, [g("view"), g("create"), g("edit"), g("delete")]);
const own = () => as(people.own, [g("view"), g("create"), g("delete", "OWN")]);
const reader = () => as(people.reader, [g("view")]);

async function cleanup() {
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pos.map((p) => p.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: pos.map((p) => p.id) } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.auditLog.deleteMany({ where: { action: "purchase.purged", changes: { path: ["detail"], string_contains: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

async function order(title: string, data: Partial<Prisma.PurchaseOrderUncheckedCreateInput> = {}) {
  const po = await db.purchaseOrder.create({
    data: { number: nextNumber++, title: `${P}${title}`, requestedById: people.admin.id, lines: { create: { description: "Laptop", quantity: 2, unitPrice: 500 } }, ...data },
  });
  return po.id;
}
const visible = async (where: Prisma.PurchaseOrderWhereInput | null) =>
  where ? (await db.purchaseOrder.findMany({ where: { AND: [where, { title: { startsWith: P } }] }, orderBy: { title: "asc" }, select: { title: true } })).map((p) => p.title.slice(P.length)) : null;

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "own", "reader"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P192 ${n}`, userType: "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, type: "user", email: u.email };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("Delete", () => {
  it("moves orders in any status to the trash, within the delete scope, and out of every list", async () => {
    const draft = await order("Draft desks");
    const ordered = await order("Ordered laptops", { status: "ORDERED" });
    const mine = await order("Own monitors", { requestedById: people.own.id });
    expect(await trashPurchases(reader(), [draft], people.reader)).toBe(0);
    // Someone who may delete their own orders deletes theirs only.
    expect(await trashPurchases(own(), [draft, mine], people.own)).toBe(1);
    const before = Date.now();
    expect(await trashPurchases(admin(), [draft, ordered, mine], people.admin)).toBe(2);
    const row = await db.purchaseOrder.findUniqueOrThrow({ where: { id: ordered }, select: { deletedAt: true, status: true } });
    expect(row.status).toBe("ORDERED");
    expect(row.deletedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(await db.auditLog.count({ where: { entityId: ordered, action: "purchase.deleted", actorId: people.admin.id } })).toBe(1);
    // Out of what anyone sees; in the trash for those who may delete them.
    expect(await visible(purchaseWhereFor(admin(), "view"))).not.toEqual(expect.arrayContaining(["Draft desks"]));
    expect(await visible(purchaseTrashWhereFor(admin()))).toEqual(["Draft desks", "Ordered laptops", "Own monitors"]);
    expect(await visible(purchaseTrashWhereFor(own()))).toEqual(["Own monitors"]);
    expect(purchaseTrashWhereFor(reader())).toBeNull();
    // Already in the trash: a second Delete does nothing.
    expect(await trashPurchases(admin(), [draft], people.admin)).toBe(0);
  });
});

describe("in the trash", () => {
  it("an order takes no step, billing, note, reminder or edit", async () => {
    const draft = await order("Trashed draft");
    const ordered = await order("Trashed order", { status: "ORDERED" });
    const waiting = await order("Trashed waiting", { status: "PENDING_APPROVAL" });
    await trashPurchases(admin(), [draft, ordered, waiting], people.admin);
    const line = await db.purchaseLine.findFirstOrThrow({ where: { orderId: ordered } });
    const actor = { id: people.admin.id, name: people.admin.name };
    await expect(submitPurchase(draft, people.admin)).rejects.toThrow();
    await expect(receiveGoods(ordered, { [line.id]: 1 }, people.admin)).rejects.toThrow("That order no longer exists.");
    await expect(addInvoice(ordered, { number: "INV-192", invoiceDate: "2026-11-01", amount: 10 }, actor)).rejects.toThrow("That order no longer exists.");
    await expect(addPurchaseNote(draft, "Still there?", actor)).rejects.toThrow("That order no longer exists.");
    await expect(remindApprovers(waiting, actor)).rejects.toThrow("That order no longer exists.");
    await expect(savePurchase(draft, { title: `${P}Renamed`, lines: [] }, people.admin)).rejects.toThrow("That order no longer exists.");
    expect(await db.purchaseOrder.findUniqueOrThrow({ where: { id: draft }, select: { status: true, title: true } })).toEqual({ status: "DRAFT", title: `${P}Trashed draft` });
    expect(await db.purchaseLine.findUniqueOrThrow({ where: { id: line.id }, select: { receivedQty: true } })).toEqual({ receivedQty: 0 });
  });

  it("an order gets no overdue notice", async () => {
    const past = new Date(Date.now() - 2 * DAY);
    const live = await order("Late live", { status: "ORDERED", requiredBy: past });
    const gone = await order("Late trashed", { status: "ORDERED", requiredBy: past });
    await trashPurchases(admin(), [gone], people.admin);
    await sendOverdueNotices();
    const rows = await db.purchaseOrder.findMany({ where: { id: { in: [live, gone] } }, select: { id: true, overdueNotifiedFor: true } });
    expect(rows.find((r) => r.id === live)?.overdueNotifiedFor).not.toBeNull();
    expect(rows.find((r) => r.id === gone)?.overdueNotifiedFor).toBeNull();
  });
});

describe("Restore", () => {
  it("brings orders back as they were, within the delete scope", async () => {
    const id = await order("Restored chairs", { status: "APPROVED" });
    await trashPurchases(admin(), [id], people.admin);
    expect(await restorePurchases(reader(), [id], people.reader)).toBe(0);
    expect(await restorePurchases(own(), [id], people.own)).toBe(0);
    expect(await restorePurchases(admin(), [id], people.admin)).toBe(1);
    expect(await db.purchaseOrder.findUniqueOrThrow({ where: { id }, select: { deletedAt: true, status: true } })).toEqual({ deletedAt: null, status: "APPROVED" });
    expect(await db.auditLog.count({ where: { entityId: id, action: "purchase.restored" } })).toBe(1);
    // In use again: nothing to restore, nothing to delete for good.
    expect(await restorePurchases(admin(), [id], people.admin)).toBe(0);
    expect(await deletePurchaseForGood(id, people.admin)).toBe(false);
    expect(await deletePurchasesForGood(admin(), [id], people.admin)).toBe(0);
  });
});

describe("Delete for good", () => {
  it("removes the order with its lines, approvals, billing and notes, and keeps a history row", async () => {
    const id = await order("Gone phones", { status: "ORDERED" });
    const actor = { id: people.admin.id, name: people.admin.name };
    await addInvoice(id, { number: "INV-192-1", invoiceDate: "2026-11-01", amount: 1000 }, actor);
    // Paid against the invoice: the link from payment to invoice must not hold the order back.
    const invoiceId = (await db.purchaseInvoice.findFirstOrThrow({ where: { orderId: id }, select: { id: true } })).id;
    await addPayment(id, { paidAt: "2026-11-02", amount: 400, invoiceId }, actor);
    await addPurchaseNote(id, "Ship to the annex", actor);
    await db.purchaseApproval.create({ data: { orderId: id, levelName: "Approval", sortOrder: 0, status: "APPROVED" } });
    await trashPurchases(admin(), [id], people.admin);
    expect(await deletePurchasesForGood(own(), [id], people.own)).toBe(0);
    expect(await deletePurchasesForGood(admin(), [id], people.admin)).toBe(1);
    expect(await db.purchaseOrder.count({ where: { id } })).toBe(0);
    for (const n of [
      db.purchaseLine.count({ where: { orderId: id } }),
      db.purchaseInvoice.count({ where: { orderId: id } }),
      db.purchasePayment.count({ where: { orderId: id } }),
      db.purchaseNote.count({ where: { orderId: id } }),
      db.purchaseApproval.count({ where: { orderId: id } }),
    ])
      expect(await n).toBe(0);
    const row = await db.auditLog.findFirstOrThrow({ where: { entityType: "PurchaseOrder", entityId: id, action: "purchase.purged" } });
    expect([row.actorId, row.actorType]).toEqual([people.admin.id, "user"]);
    expect((row.changes as { detail: string }).detail).toMatch(new RegExp(`${P}Gone phones$`));
  });

  it("happens by itself 30 days after an order went to the trash", async () => {
    // Today: the shared database's own trash loses only what the purge would take anyway.
    const now = new Date();
    const [longAgo, recent] = [await order("Long ago"), await order("Recent")];
    await trashPurchases(admin(), [longAgo, recent], people.admin);
    await db.purchaseOrder.update({ where: { id: longAgo }, data: { deletedAt: new Date(now.getTime() - 31 * DAY) } });
    await db.purchaseOrder.update({ where: { id: recent }, data: { deletedAt: new Date(now.getTime() - 29 * DAY) } });
    expect(await purgeTrashedPurchases(now)).toBeGreaterThanOrEqual(1);
    expect(await db.purchaseOrder.count({ where: { id: longAgo } })).toBe(0);
    expect(await db.purchaseOrder.count({ where: { id: recent } })).toBe(1);
    const row = await db.auditLog.findFirstOrThrow({ where: { entityId: longAgo, action: "purchase.purged" } });
    expect([row.actorId, row.actorType]).toEqual([null, "system"]);
  });
});
