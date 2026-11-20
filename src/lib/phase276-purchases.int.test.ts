// Phase 276: a purchase order's edit page sends every field it shows, as the other edit pages do
// (Phases 273-275), and saving an order now records what changed (its fields, its lines as one
// "Lines" field, its additional fields; dates by the day the form shows). A save from a page opened
// before someone else's change is refused when it would change what they changed, naming who, to
// what and when; it goes through when it touches only other fields, when the change since then
// changed no field, and when the person saves anyway. A rejected order saved still returns to draft.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { duplicatePurchase } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { seenMark, type SeenOptions } from "@/lib/edit-collisions";
import { savePurchase, type PurchaseInput } from "@/lib/purchases/service";

const MARK = "@p276p.int.test";
const P = "INTP276P ";
const QUARTER = "intp276p_quarter";
type Who = { id: string; name: string; type: "user" };
let editor: Who = { id: "", name: "", type: "user" };
let other: Who = { id: "", name: "", type: "user" };
const LINES = [{ description: "Mouse", quantity: 2, unitPrice: 10 }];

async function cleanup() {
  const where = { title: { startsWith: P } };
  const ids = (await db.purchaseOrder.findMany({ where, select: { id: true } })).map((r) => r.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  // The lines go with their order.
  await db.purchaseOrder.deleteMany({ where });
  await db.recordField.deleteMany({ where: { key: QUARTER } });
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
  editor = await make("editor", "P276P Editor");
  other = await make("other", "P276P Other");
  await db.recordField.create({ data: { module: "PURCHASE", key: QUARTER, label: "INTP276P Quarter", type: "TEXT", sortOrder: 9100 } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** What a page shows of an order: its title and one other text field (the notes). */
type Fields = { title: string; other: string | null };

const create = async (title: string) => (await savePurchase(null, { title, lines: LINES }, editor)).id;
// The schema needs the lines on every save; these send the lines the page showed.
const save = (id: string, f: Fields, by: Who, options?: SeenOptions & { custom?: Record<string, unknown> }) => savePurchase(id, { title: f.title, notes: f.other, lines: LINES }, by, options);
const read = async (id: string): Promise<Fields> => {
  const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id } });
  return { title: po.title, other: po.notes };
};

/** The order's "Updated" history entries, oldest first. */
const updates = (id: string) => db.auditLog.findMany({ where: { entityType: "PurchaseOrder", entityId: id, action: "purchase.updated" }, orderBy: { createdAt: "asc" } });
/** The field names of an entry's change list (none when it has no list). */
const fieldsOf = (entry: { changes: unknown } | undefined) => (entry?.changes as { changes?: { field: string }[] } | null)?.changes?.map((c) => c.field) ?? null;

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

describe("a purchase order's edit page opened before someone else's change", () => {
  const kind = "purchase order";
  /** A new order, the mark of an edit page drawn now, and the fields that page shows. */
  async function opened(name: string) {
    const id = await create(`${P}${name}`);
    const seen = await seenMark("PurchaseOrder", id);
    return { id, seen, page: await read(id) };
  }

  it("is refused when its save would change what they changed, naming who, to what and when", async () => {
    const { id, seen, page } = await opened("refused");
    await tick();
    await save(id, { ...page, title: `${P}refused, theirs` }, other);
    await expect(save(id, { ...page, other: "Mine" }, editor, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: `This ${kind} was changed after you opened this page. Saving would replace those changes with the values here.`,
      fieldErrors: { overwrite: [expect.stringMatching(new RegExp(`^Title: changed to ${P}refused, theirs by P276P Other, .+\\.$`))] },
    });
    expect(await read(id)).toEqual({ title: `${P}refused, theirs`, other: page.other });
  });

  it("saves when it changes only other fields, or sends their new value", async () => {
    const { id, seen } = await opened("other fields");
    await tick();
    await save(id, { title: `${P}other fields, theirs`, other: null }, other);
    await save(id, { title: `${P}other fields, theirs`, other: "Mine" }, editor, { unseenSince: seen });
    expect(await read(id)).toEqual({ title: `${P}other fields, theirs`, other: "Mine" });
  });

  it("saves when the change since then changed no field", async () => {
    const { id, seen, page } = await opened("no field");
    await tick();
    await db.auditLog.create({ data: { actorId: other.id, actorType: "user", action: "purchase.note_added", entityType: "PurchaseOrder", entityId: id, changes: { detail: "A note" } } });
    await save(id, { ...page, other: "Mine" }, editor, { unseenSince: seen });
    expect((await read(id)).other).toBe("Mine");
  });

  it("saves anyway when asked, putting the page's values back", async () => {
    const { id, page } = await opened("anyway");
    await tick();
    await save(id, { ...page, title: `${P}anyway, theirs` }, other);
    await save(id, { ...page, other: "Mine" }, editor);
    expect(await read(id)).toEqual({ title: `${P}anyway`, other: "Mine" });
  });

  it("saves as usual when nothing changed since it was opened", async () => {
    const { id, page } = await opened("fresh");
    await tick();
    await save(id, { ...page, title: `${P}fresh, theirs` }, other);
    const seen = await seenMark("PurchaseOrder", id);
    await save(id, { ...page, title: `${P}fresh, mine` }, editor, { unseenSince: seen });
    expect((await read(id)).title).toBe(`${P}fresh, mine`);
  });

  it("is refused when they changed the lines, and keeps their lines", async () => {
    const { id, seen, page } = await opened("lines");
    await tick();
    await savePurchase(id, { title: page.title, notes: page.other, lines: [{ ...LINES[0], quantity: 3 }] }, other);
    await expect(save(id, { ...page, other: "Mine" }, editor, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: `This ${kind} was changed after you opened this page. Saving would replace those changes with the values here.`,
      fieldErrors: { overwrite: [expect.stringMatching(/^Lines: changed to 3 × Mouse at 10\.00 by P276P Other, /)] },
    });
    const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    expect([po.lines.map((l) => l.quantity), po.notes]).toEqual([[3], null]);
  });

  it("is refused when they changed an additional field, and keeps it", async () => {
    const { id, seen, page } = await opened("additional");
    await tick();
    await save(id, page, other, { custom: { [QUARTER]: "Q1" } });
    await expect(save(id, { ...page, other: "Mine" }, editor, { custom: { [QUARTER]: "" }, unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      fieldErrors: { overwrite: [expect.stringMatching(/^INTP276P Quarter: changed to Q1 by P276P Other, /)] },
    });
    const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id } });
    expect([(po.customFields as Record<string, unknown>)[QUARTER], po.notes]).toEqual(["Q1", null]);
  });
});

describe("a purchase order's history", () => {
  it("records the fields a save changes, with dates by day and amounts by value", async () => {
    const id = await create(`${P}history`);
    await db.purchaseOrder.update({ where: { id }, data: { requiredBy: new Date("2031-01-01T10:30:00Z") } });
    await tick();
    // As the form posts them: the date as its day, the price as typed, the tax rate left empty.
    const posted = { title: `${P}history`, notes: "Mine", requiredBy: "2031-01-01" as never, lines: [{ description: "Mouse", quantity: 2, unitPrice: "10", taxRate: "" }] };
    await savePurchase(id, posted, editor);
    let entries = await updates(id);
    expect(entries).toHaveLength(1);
    expect(fieldsOf(entries[0])).toEqual(["notes"]);
    expect((entries[0].changes as { changes: unknown[] }).changes).toEqual([{ field: "notes", label: "Notes", from: null, to: "Mine" }]);
    // The same save again changes nothing: its entry has no change list.
    await tick();
    await savePurchase(id, posted, editor);
    entries = await updates(id);
    expect(entries).toHaveLength(2);
    expect(entries[1].changes).toBeNull();
  });

  it("records an amount as the database keeps it, and nothing for one that rounds to the same", async () => {
    const id = await create(`${P}history amounts`);
    await tick();
    // 1.005 is kept as 1.01 (half up, as the database rounds): written and recorded alike.
    await savePurchase(id, { title: `${P}history amounts`, discountPercent: 1.005, lines: LINES }, editor);
    expect(Number((await db.purchaseOrder.findUniqueOrThrow({ where: { id } })).discountPercent)).toBe(1.01);
    let entries = await updates(id);
    expect((entries[0].changes as { changes: unknown[] }).changes).toEqual([{ field: "discountPercent", label: "Discount %", from: "0", to: "1.01" }]);
    // Typed again as 1.005, or as 1.01, it is the same amount: no change recorded.
    await tick();
    await savePurchase(id, { title: `${P}history amounts`, discountPercent: "1.005" as never, lines: LINES }, editor);
    entries = await updates(id);
    expect(entries[1].changes).toBeNull();
  });

  it("records the lines as one field", async () => {
    const id = await create(`${P}history lines`);
    await tick();
    await savePurchase(id, { title: `${P}history lines`, lines: [...LINES, { description: "Cable", quantity: 1, unitPrice: 5, taxRate: 18 }] }, editor);
    const [entry] = await updates(id);
    expect((entry.changes as { changes: unknown[] }).changes).toEqual([{ field: "lines", label: "Lines", from: "2 × Mouse at 10.00", to: "2 × Mouse at 10.00; 1 × Cable at 5.00, tax 18%" }]);
  });

  it("records nothing for the first unchanged save of a duplicated order whose dates carry a time of day", async () => {
    const source = (
      await savePurchase(
        null,
        {
          title: `${P}duplicated`,
          notes: "Copy me",
          discountPercent: 5,
          shippingCost: 12.5,
          lines: [
            { description: "Mouse", quantity: 2, unitPrice: 10.5, taxRate: 18 },
            { description: "Cable", quantity: 1, unitPrice: 5, partNumber: "C-1" },
          ],
        },
        editor,
      )
    ).id;
    // Dates with a time of day (as made outside the form), late in the UTC day for one of them.
    await db.purchaseOrder.update({ where: { id: source }, data: { requiredBy: new Date("2031-01-01T10:30:00Z"), expectedAt: new Date("2031-02-01T23:30:00Z") } });
    const copy = (await duplicatePurchase(source, editor)).id;
    const copied = await db.purchaseOrder.findUniqueOrThrow({ where: { id: copy } });
    expect([copied.requiredBy?.getUTCHours(), copied.expectedAt?.getUTCHours()]).toEqual([10, 23]);
    const seen = await seenMark("PurchaseOrder", copy);
    await tick();
    await savePurchase(copy, await asPosted(copy), editor, { unseenSince: seen, zone: "UTC" });
    const entries = await updates(copy);
    expect(entries).toHaveLength(1);
    expect(entries[0].changes).toBeNull();
    const saved = await db.purchaseOrder.findUniqueOrThrow({ where: { id: copy }, include: { lines: { orderBy: { sortOrder: "asc" } } } });
    expect([saved.requiredBy?.toISOString().slice(0, 10), saved.expectedAt?.toISOString().slice(0, 10), saved.lines.length]).toEqual(["2031-01-01", "2031-02-01", 2]);
  });
});

describe("a rejected order saved from its edit page", () => {
  it("returns to draft, its rejection cleared, and is not refused", async () => {
    const id = await create(`${P}rejected`);
    await db.purchaseOrder.update({ where: { id }, data: { status: "REJECTED", decisionComment: "No budget", decidedAt: new Date() } });
    const seen = await seenMark("PurchaseOrder", id);
    await tick();
    await save(id, await read(id), editor, { unseenSince: seen, zone: "UTC" });
    const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id } });
    expect([po.status, po.decisionComment, po.decidedAt]).toEqual(["DRAFT", null, null]);
  });
});
