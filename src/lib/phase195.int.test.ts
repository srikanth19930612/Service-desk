// Phase 195: the purchase order list's Data Export (CSV) on real orders: all the orders the person
// may see (never the trash), the current view as the list shows it (its view, search, trash and
// sort), and the ticked rows, always within what the person may see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { PURCHASE_EXPORT_HEADER } from "@/lib/purchases/export";
import { purchaseExportCsv } from "@/lib/purchases/export-data";
import { getSetting } from "@/lib/settings";

const MARK = "@p195.int.test";
const P = "INTP195 ";
let nextNumber = 9_830_000;
type Person = { id: string; name: string; email: string };
const people = {} as Record<"admin" | "own", Person>;
const ids = {} as Record<"alpha" | "bravo" | "charlie" | "echo", string>;
const g = (action: string, scope: "ALL" | "OWN" = "ALL"): Grant => ({ module: "purchases", action, scope });
const as = (p: Person, grants: Grant[]): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const admin = () => as(people.admin, [g("view"), g("create"), g("edit"), g("delete")]);
const own = () => as(people.own, [g("view", "OWN")]);
const opts = { zone: "Asia/Kolkata" };

/** The export's lines for this test's orders, as their names. */
const names = (csv: string | null) =>
  csv === null
    ? null
    : csv
        .slice(1)
        .split("\r\n")
        .slice(1)
        .map((l) => l.split(",")[1])
        .filter((t) => t.startsWith(P))
        .map((t) => t.slice(P.length));
const exportOf = (user: CurrentUser, params: Record<string, string>, ticked: string[] = []) => purchaseExportCsv(user, params, ticked, opts);

async function cleanup() {
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

async function order(title: string, data: Partial<Prisma.PurchaseOrderUncheckedCreateInput> = {}) {
  const po = await db.purchaseOrder.create({
    data: { number: nextNumber++, title: `${P}${title}`, requestedById: people.admin.id, lines: { create: { description: "Item", quantity: 2, unitPrice: 500 } }, ...data },
  });
  return po.id;
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "own"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P195 ${n}`, userType: "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, email: u.email };
  }
  const base = Date.now();
  // Created a minute apart, so the views' newest-first order is fixed.
  ids.alpha = await order("Alpha desks", { status: "ORDERED", createdAt: new Date(base - 4 * 60_000) });
  ids.bravo = await order("Bravo chairs", { requestedById: people.own.id, createdAt: new Date(base - 3 * 60_000) });
  ids.charlie = await order("Charlie lamps", { deletedAt: new Date(), createdAt: new Date(base - 2 * 60_000) });
  ids.echo = await order("Echo screens", { status: "CLOSED", closedAt: new Date(), createdAt: new Date(base - 60_000) });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("All data", () => {
  it("is every order the person may see, newest first, never the trash", async () => {
    expect(names(await exportOf(admin(), { data: "all" }))).toEqual(["Echo screens", "Bravo chairs", "Alpha desks"]);
    // Whatever the list's view or search says.
    expect(names(await exportOf(admin(), { data: "all", view: "trash", q: "Alpha" }))).toEqual(["Echo screens", "Bravo chairs", "Alpha desks"]);
    // Someone who sees only their own orders gets only theirs.
    expect(names(await exportOf(own(), { data: "all" }))).toEqual(["Bravo chairs"]);
  });
});

describe("All data from the current view", () => {
  it("is the list as its address shows it: the view, the search and the sort", async () => {
    // The default view (open orders) leaves the closed one out.
    expect(names(await exportOf(admin(), { data: "view", q: P.trim() }))).toEqual(["Bravo chairs", "Alpha desks"]);
    expect(names(await exportOf(admin(), { data: "view", view: "all", q: P.trim() }))).toEqual(["Echo screens", "Bravo chairs", "Alpha desks"]);
    expect(names(await exportOf(admin(), { data: "view", view: "closed", q: P.trim() }))).toEqual(["Echo screens"]);
    expect(names(await exportOf(admin(), { data: "view", view: "all", q: "Alpha" }))).toEqual(["Alpha desks"]);
    expect(names(await exportOf(admin(), { data: "view", view: "all", q: P.trim(), sort: "title", dir: "asc" }))).toEqual(["Alpha desks", "Bravo chairs", "Echo screens"]);
    // Without a choice it is the current view.
    expect(names(await exportOf(admin(), { view: "all", q: P.trim() }))).toEqual(["Echo screens", "Bravo chairs", "Alpha desks"]);
  });

  it("is a custom view applied on the list, with its search", async () => {
    const closed = JSON.stringify({ match: "all", conditions: [{ field: "status", operator: "is", value: ["CLOSED"] }] });
    expect(names(await exportOf(admin(), { data: "view", cv: closed, q: P.trim() }))).toEqual(["Echo screens"]);
    const ordered = JSON.stringify({ match: "all", conditions: [{ field: "status", operator: "is", value: ["ORDERED"] }] });
    expect(names(await exportOf(admin(), { data: "view", cv: ordered, q: P.trim() }))).toEqual(["Alpha desks"]);
  });

  it("is the trash only for someone who may delete orders", async () => {
    expect(names(await exportOf(admin(), { data: "view", view: "trash", q: P.trim() }))).toEqual(["Charlie lamps"]);
    // Without the delete right the trash view is the open orders, as on the list.
    expect(names(await exportOf(own(), { data: "view", view: "trash" }))).toEqual(["Bravo chairs"]);
  });
});

describe("Selected data from the current view", () => {
  it("is the ticked rows the person may see, and nothing else", async () => {
    expect(names(await exportOf(admin(), { data: "selected", view: "all" }, [ids.alpha, ids.echo]))).toEqual(["Echo screens", "Alpha desks"]);
    // A trashed order outside the trash, or an unknown id, is not written.
    expect(names(await exportOf(admin(), { data: "selected", view: "all" }, [ids.alpha, ids.charlie, "no-such-order"]))).toEqual(["Alpha desks"]);
    // Another person's order is not written for someone who sees only their own.
    expect(names(await exportOf(own(), { data: "selected" }, [ids.alpha, ids.bravo]))).toEqual(["Bravo chairs"]);
    // Nothing ticked: the header alone.
    expect(names(await exportOf(admin(), { data: "selected" }, []))).toEqual([]);
  });
});

describe("the file", () => {
  it("has the header and each order's own columns, with its total", async () => {
    const csv = (await exportOf(admin(), { data: "selected", view: "all" }, [ids.alpha]))!;
    const [header, line] = csv.slice(1).split("\r\n");
    expect(header.startsWith(PURCHASE_EXPORT_HEADER.join(","))).toBe(true);
    const settings = await getSetting("operations");
    const cells = line.split(",");
    const number = (await db.purchaseOrder.findUniqueOrThrow({ where: { id: ids.alpha }, select: { number: true } })).number;
    expect(cells[0]).toBe(`${settings.purchasePrefix}${number}`);
    expect(cells[1]).toBe(`${P}Alpha desks`);
    expect(cells[2]).toBe("Ordered");
    expect(cells[4]).toBe("P195 admin");
    expect(cells[PURCHASE_EXPORT_HEADER.indexOf("Currency")]).toBe(settings.currency);
    expect(cells[PURCHASE_EXPORT_HEADER.indexOf("Total cost")]).toBe("1000.00");
  });

  it("is refused to someone who may not see purchase orders", async () => {
    expect(await exportOf(as(people.own, []), { data: "all" })).toBeNull();
  });
});
