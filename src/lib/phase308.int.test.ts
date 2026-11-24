// Phase 308: "Still with this person" also lists the purchase orders whose current approval step names
// them (each linked), and in its setup part the CABs they sit on and the purchase approval setup that
// names them (the default approvers, approval levels). Orders whose current step names someone else or
// nobody, orders not waiting, their own orders and trashed ones are left out.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";
import { workWithPerson } from "@/lib/users/work-with-person";

const MARK = "@p308.int.test";
const P = "INTP308 ";
let nextNumber = 9_830_000;
let techId = "";
let otherId = "";
let savedDefaults: string[] = [];

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: pos.map((p) => p.id) } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.cab.deleteMany({ where: { name: { startsWith: P } } });
  await db.purchaseApprovalLevel.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

/** An order with its approval steps (each: status, approvers), in their order. */
async function order(title: string, steps: [Prisma.PurchaseApprovalCreateWithoutOrderInput["status"], string[]][], data: Partial<Prisma.PurchaseOrderUncheckedCreateInput> = {}) {
  const po = await db.purchaseOrder.create({
    data: {
      number: nextNumber++,
      title: `${P}${title}`,
      requestedById: otherId,
      status: "PENDING_APPROVAL",
      lines: { create: { description: "Laptop", quantity: 1, unitPrice: 900 } },
      approvals: { create: steps.map(([status, approverIds], i) => ({ levelName: `Step ${i + 1}`, sortOrder: i, status, approverIds })) },
      ...data,
    },
  });
  return po;
}

beforeAll(async () => {
  await cleanup();
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P308 Tech", userType: "TECHNICIAN" } })).id;
  otherId = (await db.user.create({ data: { email: `other${MARK}`, name: "P308 Other", userType: "TECHNICIAN" } })).id;
  savedDefaults = (await getSetting("operations")).poDefaultApproverIds;
});

afterAll(async () => {
  const ops = await getSetting("operations");
  await saveSetting("operations", { ...ops, poDefaultApproverIds: savedDefaults });
  await cleanup();
  await db.$disconnect();
});

describe("Still with this person: purchase approvals and CABs", () => {
  it("lists the orders whose current step names them, and the CABs and purchase setup naming them", async () => {
    const prefix = (await getSetting("operations")).purchasePrefix;
    const first = await order("Laptops", [["PENDING", [techId]]]);
    const later = await order("Monitors", [["APPROVED", [otherId]], ["PENDING", [techId, otherId]]]);
    await order("Not yet theirs", [["PENDING", [otherId]], ["PENDING", [techId]]]);
    await order("Anyone's", [["PENDING", []]]);
    await order("Decided", [["APPROVED", [techId]]], { status: "APPROVED" });
    await order("Their own", [["PENDING", [techId]]], { requestedById: techId });
    await order("Trashed", [["PENDING", [techId]]], { deletedAt: new Date() });

    const cab = await db.cab.create({ data: { name: `${P}Network CAB`, members: { create: [{ userId: techId }] } } });
    await db.cab.create({ data: { name: `${P}Other CAB`, members: { create: [{ userId: otherId }] } } });
    const level = await db.purchaseApprovalLevel.create({ data: { name: `${P}Over 5000`, minTotal: 5000, approverIds: [techId] } });
    const ops = await getSetting("operations");
    await saveSetting("operations", { ...ops, poDefaultApproverIds: [...new Set([...ops.poDefaultApproverIds, techId])] });

    const work = await workWithPerson(techId, { technician: true });
    expect(work.open).toContainEqual({
      key: "purchaseApprovals",
      label: "Purchase orders waiting on their approval",
      count: 2,
      items: [
        { name: `${prefix}${first.number} ${P}Laptops`, href: `/purchases/${first.id}` },
        { name: `${prefix}${later.number} ${P}Monitors`, href: `/purchases/${later.id}` },
      ],
    });
    expect(work.namedIn).toContainEqual({ key: "cabs", label: "Change advisory boards (member)", items: [{ name: `${P}Network CAB`, href: `/admin/cabs/${cab.id}` }] });
    expect(work.namedIn).toContainEqual({
      key: "purchaseApprovers",
      label: "Purchase approvals",
      items: [
        { name: "Default approvers", href: "/admin/operations-settings" },
        { name: `${P}Over 5000`, href: `/admin/purchase-approvals/${level.id}` },
      ],
    });
  });

  it("does not list purchase orders for a requester", async () => {
    const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P308 Requester" } });
    await order("For a requester", [["PENDING", [requester.id]]]);
    const work = await workWithPerson(requester.id, { technician: false });
    expect(work.open.find((w) => w.key === "purchaseApprovals")).toBeUndefined();
  });
});
