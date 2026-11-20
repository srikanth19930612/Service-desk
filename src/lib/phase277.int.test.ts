// Phase 277: a purchase order's lines are replaced as a whole on save, and the order form used to
// draw (and its action read) eight rows: an order with more lines lost the rest the first time it was
// edited. The form now has a row for every line and its action reads every row. What the save itself
// holds to: an order keeps as many lines as it is given, up to the most it holds; saved again from a
// page that showed them all it changes nothing; a page with fewer rows than the order has lines is
// refused before anything is written; and lines added since the page was opened are asked about
// (Phase 276), not reported as missing rows.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { duplicatePurchase } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { lineRowsFor, MAX_LINES_MESSAGE, PURCHASE_LINE_ROWS, PURCHASE_MAX_LINES } from "@/lib/purchases/line-rows";
import { savePurchase, type PurchaseInput } from "@/lib/purchases/service";

const MARK = "@p277.int.test";
const P = "INTP277 ";
type Who = { id: string; name: string; type: "user" };
let editor: Who = { id: "", name: "", type: "user" };
let other: Who = { id: "", name: "", type: "user" };

/** `n` lines, each its own: "Item 3", 3 of them at 4.50. */
const items = (n: number) => Array.from({ length: n }, (_, i) => ({ description: `Item ${i + 1}`, quantity: i + 1, unitPrice: (i + 1) * 1.5 }));

async function cleanup() {
  const where = { title: { startsWith: P } };
  const ids = (await db.purchaseOrder.findMany({ where, select: { id: true } })).map((r) => r.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  // The lines go with their order.
  await db.purchaseOrder.deleteMany({ where });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string): Promise<Who> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
    return { id: u.id, name: u.name, type: "user" };
  };
  editor = await make("editor", "P277 Editor");
  other = await make("other", "P277 Other");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const create = async (name: string, lines: number) => (await savePurchase(null, { title: `${P}${name}`, lines: items(lines) }, editor)).id;
const stored = (id: string) => db.purchaseLine.findMany({ where: { orderId: id }, orderBy: { sortOrder: "asc" } });
const names = async (id: string) => (await stored(id)).map((l) => l.description);
const itemNames = (n: number) => items(n).map((l) => l.description);

/** The order's "Updated" history entries, oldest first. */
const updates = (id: string) => db.auditLog.findMany({ where: { entityType: "PurchaseOrder", entityId: id, action: "purchase.updated" }, orderBy: { createdAt: "asc" } });
const changesOf = (entry: { changes: unknown } | undefined) => (entry?.changes as { changes?: { field: string; from: string | null; to: string | null }[] } | null)?.changes ?? null;

/** What the edit form shows of an order and its action posts back, value for value. */
async function asPosted(id: string): Promise<PurchaseInput> {
  const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { sortOrder: "asc" } } } });
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return {
    title: po.title,
    vendorId: po.vendorId,
    ownerId: po.ownerId,
    currency: po.currency,
    costCenterId: po.costCenterId,
    glCodeId: po.glCodeId,
    siteId: po.siteId,
    expectedAt: day(po.expectedAt) as never,
    requiredBy: day(po.requiredBy) as never,
    notes: po.notes,
    discountPercent: String(po.discountPercent),
    shippingCost: String(po.shippingCost),
    salesTaxPercent: String(po.salesTaxPercent),
    additionalTaxPercent: String(po.additionalTaxPercent),
    costAdjustment: String(po.costAdjustment),
    shippingAddress: po.shippingAddress,
    billingAddress: po.billingAddress,
    terms: po.terms,
    place: po.place,
    signingAuthority: po.signingAuthority,
    lines: po.lines.map((l) => ({
      productId: l.productId,
      serviceId: l.serviceId,
      description: l.description,
      quantity: String(l.quantity),
      unitPrice: String(l.unitPrice),
      partNumber: l.partNumber,
      // The form leaves a zero tax rate empty; the action reads empty as 0.
      taxRate: Number(l.taxRate) ? String(l.taxRate) : 0,
      costCenterId: l.costCenterId,
      glCodeId: l.glCodeId,
    })),
  };
}

// Entries a moment apart, so the history's order (and the page's mark) is plain.
const tick = () => new Promise((r) => setTimeout(r, 5));

describe("a purchase order with more lines than the form's usual rows", () => {
  it("keeps every line it is raised with, in order", async () => {
    const id = await create("raised", 12);
    const lines = await stored(id);
    expect(lines.map((l) => l.description)).toEqual(itemNames(12));
    expect(lines.map((l) => l.sortOrder)).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(12).toBeGreaterThan(PURCHASE_LINE_ROWS);
  });

  it("keeps them all, and records no change, saved again from a page that showed every line", async () => {
    const id = await create("saved again", 12);
    const seen = await seenMark("PurchaseOrder", id);
    await tick();
    // The rows the form draws for it (its lines and the empty rows after them), then just its lines.
    await savePurchase(id, await asPosted(id), editor, { unseenSince: seen, zone: "UTC", rowsShown: lineRowsFor(12) });
    await tick();
    await savePurchase(id, await asPosted(id), editor, { rowsShown: 12 });
    expect(await names(id)).toEqual(itemNames(12));
    const entries = await updates(id);
    expect(entries.map((e) => e.changes)).toEqual([null, null]);
  });

  it("records only what changed when another field is edited on such a page", async () => {
    const id = await create("title only", 12);
    await tick();
    await savePurchase(id, { ...(await asPosted(id)), title: `${P}title only, renamed` }, editor, { rowsShown: lineRowsFor(12) });
    expect(await names(id)).toEqual(itemNames(12));
    expect(changesOf((await updates(id))[0])?.map((c) => c.field)).toEqual(["title"]);
  });

  it("is refused from a page with fewer rows than it has lines, and nothing is written", async () => {
    const id = await create("short page", 12);
    const posted = await asPosted(id);
    await tick();
    // What the form posted when it drew eight rows: the first eight lines, and a new title.
    await expect(savePurchase(id, { ...posted, title: `${P}short page, renamed`, lines: posted.lines.slice(0, 8) }, editor, { rowsShown: 8 })).rejects.toMatchObject({
      message: "This order has 12 lines and this page shows 8, so saving would delete the rest. Open the order again to change it.",
    });
    expect(await names(id)).toEqual(itemNames(12));
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id } })).title).toBe(`${P}short page`);
    expect(await updates(id)).toHaveLength(0);
  });

  it("loses the lines a person removes on a page that showed them all, as a change to the lines", async () => {
    const id = await create("removed", 12);
    const posted = await asPosted(id);
    await tick();
    // Rows nine and twelve cleared: the page still had a row for each line.
    const kept = posted.lines.filter((_, i) => i !== 8 && i !== 11);
    await savePurchase(id, { ...posted, lines: kept }, editor, { rowsShown: lineRowsFor(12) });
    expect(await names(id)).toEqual(itemNames(12).filter((_, i) => i !== 8 && i !== 11));
    expect((await stored(id)).map((l) => l.sortOrder)).toEqual(Array.from({ length: 10 }, (_, i) => i));
    expect(changesOf((await updates(id))[0])?.map((c) => c.field)).toEqual(["lines"]);
  });

  it("takes lines added on the page's empty rows", async () => {
    const id = await create("added", 9);
    const posted = await asPosted(id);
    await tick();
    await savePurchase(id, { ...posted, lines: [...posted.lines, { description: "Item 10", quantity: 1, unitPrice: 2 }, { description: "Item 11", quantity: 1, unitPrice: 2 }] }, editor, { rowsShown: lineRowsFor(9) });
    expect(await names(id)).toEqual(itemNames(11));
  });

  it("asks first when someone added lines since the page was opened, rather than counting rows", async () => {
    const id = await create("added since", 8);
    const seen = await seenMark("PurchaseOrder", id);
    const page = await asPosted(id);
    await tick();
    await savePurchase(id, { ...page, lines: items(13) }, other, { rowsShown: lineRowsFor(8) });
    // The page drew ten rows for the eight lines it saw; the order now has thirteen.
    await expect(savePurchase(id, { ...page, notes: "Mine" }, editor, { unseenSince: seen, zone: "UTC", rowsShown: lineRowsFor(8) })).rejects.toMatchObject({
      message: "This purchase order was changed after you opened this page. Saving would replace those changes with the values here.",
      fieldErrors: { overwrite: [expect.stringMatching(/^Lines: changed to .+ by P277 Other, /)] },
    });
    expect(await names(id)).toEqual(itemNames(13));
    // Saved anyway (the action then sends neither the mark nor the rows): the page's lines replace theirs.
    await savePurchase(id, { ...page, notes: "Mine" }, editor);
    expect(await names(id)).toEqual(itemNames(8));
  });

  it("is copied whole by Duplicate, and the copy edits like any other", async () => {
    const source = await create("source", 12);
    const copy = (await duplicatePurchase(source, editor)).id;
    expect(await names(copy)).toEqual(itemNames(12));
    await tick();
    await savePurchase(copy, await asPosted(copy), editor, { rowsShown: lineRowsFor(12) });
    expect(await names(copy)).toEqual(itemNames(12));
    expect((await updates(copy)).map((e) => e.changes)).toEqual([null]);
  });
});

describe("the most lines an order holds", () => {
  it("is a hundred, said in words to a save with more", async () => {
    expect(PURCHASE_MAX_LINES).toBe(100);
    const id = await create("hundred", 100);
    expect(await names(id)).toEqual(itemNames(100));
    await expect(savePurchase(null, { title: `${P}too many`, lines: items(101) }, editor)).rejects.toMatchObject({ message: MAX_LINES_MESSAGE });
    expect(await db.purchaseOrder.count({ where: { title: `${P}too many` } })).toBe(0);
    // An existing order is not cut to fit either.
    await expect(savePurchase(id, { ...(await asPosted(id)), lines: items(101) }, editor, { rowsShown: 101 })).rejects.toMatchObject({ message: MAX_LINES_MESSAGE });
    expect(await names(id)).toEqual(itemNames(100));
  });
});
