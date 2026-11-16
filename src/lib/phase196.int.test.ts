// Phase 196: the purchase order list's sorts as the reference's Table Settings offer them, on real
// orders: status in the order's life, vendor, owner, requester and cost center by name and total cost
// by amount (worked out per order, empty values last both ways, ties newest first), within the view
// and search, and the Data Export of the view and of ticked rows following the same order.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { purchaseExportCsv } from "@/lib/purchases/export-data";
import { computedSortIds, purchaseListQuery } from "@/lib/purchases/list-query";

const MARK = "@p196.int.test";
const P = "INTP196 ";
let nextNumber = 9_840_000;
type Person = { id: string; name: string; email: string };
const people = {} as Record<"admin" | "zoe" | "amir", Person>;
const ids = {} as Record<"alpha" | "bravo" | "charlie" | "delta", string>;
const g = (action: string): Grant => ({ module: "purchases", action, scope: "ALL" });
const admin = (): CurrentUser => ({ id: people.admin.id, email: people.admin.email, name: people.admin.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants: [g("view"), g("delete")] });
const opts = { zone: "Asia/Kolkata" };

async function cleanup() {
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: P } } });
  await db.costCenter.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

async function order(title: string, unitPrice: number, data: Partial<Prisma.PurchaseOrderUncheckedCreateInput> = {}) {
  const po = await db.purchaseOrder.create({
    data: { number: nextNumber++, title: `${P}${title}`, requestedById: people.admin.id, lines: { create: { description: "Item", quantity: 1, unitPrice } }, ...data },
  });
  return po.id;
}

/** The test's orders in the list's order for these address parameters. */
async function listed(params: Record<string, string>) {
  const list = (await purchaseListQuery(admin(), { view: "all", q: P.trim(), ...params }, opts))!;
  const ordered = list.computed
    ? await computedSortIds(list.where, list.computed)
    : (await db.purchaseOrder.findMany({ where: list.where, orderBy: list.orderBy, select: { id: true } })).map((r) => r.id);
  const names = new Map(Object.entries(ids).map(([k, v]) => [v, k]));
  return ordered.map((id) => names.get(id)).filter(Boolean);
}

const exported = async (params: Record<string, string>, ticked: string[] = []) =>
  (await purchaseExportCsv(admin(), { view: "all", q: P.trim(), ...params }, ticked, opts))!
    .slice(1)
    .split("\r\n")
    .slice(1)
    .map((l) => l.split(",")[1].slice(P.length));

beforeAll(async () => {
  await cleanup();
  for (const [k, name] of [["admin", "P196 Admin"], ["zoe", "Zoe Ward"], ["amir", "amir Khan"]] as const) {
    const u = await db.user.create({ data: { email: `${k}${MARK}`, name, userType: "TECHNICIAN" } });
    people[k] = { id: u.id, name: u.name, email: u.email };
  }
  const acme = (await db.vendor.create({ data: { name: `${P}Acme` } })).id;
  const zenith = (await db.vendor.create({ data: { name: `${P}zenith` } })).id;
  const ops = (await db.costCenter.create({ data: { name: `${P}Operations` } })).id;
  const base = Date.now();
  // alpha: Acme, 500, owned by Zoe, ordered. bravo: zenith, 50, owned by amir, draft.
  // charlie: no vendor, no owner, 5000, received. delta: Acme, 500 (ties alpha), no owner, approved.
  ids.alpha = await order("Alpha", 500, { vendorId: acme, ownerId: people.zoe.id, status: "ORDERED", costCenterId: ops, createdAt: new Date(base - 4 * 60_000) });
  ids.bravo = await order("Bravo", 50, { vendorId: zenith, ownerId: people.amir.id, requestedById: people.zoe.id, createdAt: new Date(base - 3 * 60_000) });
  ids.charlie = await order("Charlie", 5000, { status: "RECEIVED", createdAt: new Date(base - 2 * 60_000) });
  ids.delta = await order("Delta", 500, { vendorId: acme, status: "APPROVED", createdAt: new Date(base - 60_000) });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("sorting the list", () => {
  it("by status goes by the order's life, draft first", async () => {
    expect(await listed({ sort: "status", dir: "asc" })).toEqual(["bravo", "delta", "alpha", "charlie"]);
    expect(await listed({ sort: "status", dir: "desc" })).toEqual(["charlie", "alpha", "delta", "bravo"]);
  });

  it("by vendor goes by name, case aside, ties newest first, no vendor last both ways", async () => {
    // The two Acme orders tie: the newer PO number (delta) first.
    expect(await listed({ sort: "vendor", dir: "asc" })).toEqual(["delta", "alpha", "bravo", "charlie"]);
    expect(await listed({ sort: "vendor", dir: "desc" })).toEqual(["bravo", "delta", "alpha", "charlie"]);
  });

  it("by owner, requester and cost center goes by their names, nobody last", async () => {
    expect(await listed({ sort: "owner", dir: "asc" })).toEqual(["bravo", "alpha", "delta", "charlie"]);
    expect(await listed({ sort: "owner", dir: "desc" })).toEqual(["alpha", "bravo", "delta", "charlie"]);
    expect(await listed({ sort: "requestedBy", dir: "asc" })).toEqual(["delta", "charlie", "alpha", "bravo"]);
    expect(await listed({ sort: "costCenter", dir: "asc" })).toEqual(["alpha", "delta", "charlie", "bravo"]);
  });

  it("by total cost goes by the amount, ties newest first", async () => {
    expect(await listed({ sort: "total", dir: "desc" })).toEqual(["charlie", "delta", "alpha", "bravo"]);
    expect(await listed({ sort: "total", dir: "asc" })).toEqual(["bravo", "delta", "alpha", "charlie"]);
  });

  it("keeps to the view and the search", async () => {
    // The open view leaves the received order out.
    expect(await listed({ view: "open", sort: "total", dir: "desc" })).toEqual(["delta", "alpha", "bravo"]);
    expect(await listed({ q: `${P}Alpha`, sort: "total", dir: "desc" })).toEqual(["alpha"]);
  });

  it("is the view's own order when the column is unknown", async () => {
    expect(await listed({ sort: "template", dir: "asc" })).toEqual(["delta", "charlie", "bravo", "alpha"]);
  });
});

describe("the Data Export", () => {
  it("writes the view in the list's sort, and ticked rows in it too", async () => {
    expect(await exported({ data: "view", sort: "total", dir: "desc" })).toEqual(["Charlie", "Delta", "Alpha", "Bravo"]);
    expect(await exported({ data: "view", sort: "vendor", dir: "asc" })).toEqual(["Delta", "Alpha", "Bravo", "Charlie"]);
    expect(await exported({ data: "selected", sort: "total", dir: "asc" }, [ids.charlie, ids.bravo])).toEqual(["Bravo", "Charlie"]);
    // All data is always newest first, whatever the list's sort.
    const all = (await purchaseExportCsv(admin(), { data: "all", sort: "total", dir: "asc" }, [], opts))!;
    const ours = all
      .split("\r\n")
      .map((l) => l.split(",")[1] ?? "")
      .filter((t) => t.startsWith(P))
      .map((t) => t.slice(P.length));
    expect(ours).toEqual(["Delta", "Charlie", "Bravo", "Alpha"]);
  });
});
