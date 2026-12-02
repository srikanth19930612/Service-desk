// Phase 333: the order form offers the base currency as its empty choice and lists only the other
// currencies. An order raised in a currency that has since become the base currency (its own code
// stored, "EUR") drew that empty choice, so its next save, even of the title alone, wrote no
// currency and recorded "Currency: EUR → empty"; from then on the order followed the base currency
// wherever it moved. It now keeps its code. Choosing the base for another currency still changes it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { savePurchase } from "@/lib/purchases/service";
import { getSetting } from "@/lib/settings";

const MARK = "@p333.int.test";
const P = "INTP333 ";
const LINES = [{ description: "Monitor", quantity: 2, unitPrice: 280 }];
type Who = { id: string; name: string; type: "user" };
let editor: Who;
let other: Who;
let base = "";

async function cleanup() {
  const ids = (await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: ids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  base = (await getSetting("operations")).currency;
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string): Promise<Who> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
    return { id: u.id, name: u.name, type: "user" };
  };
  editor = await make("editor", "P333 Editor");
  other = await make("other", "P333 Other");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tick = () => new Promise((r) => setTimeout(r, 5));
/** An order whose stored currency is `code`, as if raised in it before it became the base. */
async function orderIn(name: string, code: string | null) {
  const id = (await savePurchase(null, { title: `${P}${name}`, lines: LINES }, editor)).id;
  await db.purchaseOrder.update({ where: { id }, data: { currency: code } });
  return id;
}
const currencyOf = async (id: string) => (await db.purchaseOrder.findUniqueOrThrow({ where: { id } })).currency;
const lastFields = async (id: string) => {
  const e = await db.auditLog.findFirst({ where: { entityType: "PurchaseOrder", entityId: id, action: "purchase.updated" }, orderBy: { createdAt: "desc" } });
  return ((e?.changes as { changes?: { field: string }[] } | null)?.changes ?? []).map((c) => c.field);
};

describe("an order whose currency is now the base currency", () => {
  it("keeps its code when the form posts the base currency's empty choice, recording only what changed", async () => {
    const id = await orderIn("kept", base);
    await savePurchase(id, { title: `${P}kept, renamed`, currency: null, lines: LINES }, editor);
    expect(await currencyOf(id)).toBe(base);
    expect(await lastFields(id)).toEqual(["title"]);
  });

  it("is not refused by a stale page for a currency it does not change", async () => {
    const id = await orderIn("stale", base);
    const seen = await seenMark("PurchaseOrder", id);
    await tick();
    await savePurchase(id, { title: `${P}stale`, notes: "Theirs", currency: null, lines: LINES }, other);
    // Their save recorded the notes alone; this page's posts no currency either, and changes only the title.
    expect(await lastFields(id)).toEqual(["notes"]);
    await savePurchase(id, { title: `${P}stale, mine`, notes: "Theirs", currency: null, lines: LINES }, editor, { unseenSince: seen, zone: "UTC" });
    expect(await currencyOf(id)).toBe(base);
  });
});

describe("as before", () => {
  it("an order in no currency (the base) stays so", async () => {
    const id = await orderIn("none", null);
    await savePurchase(id, { title: `${P}none, renamed`, currency: null, lines: LINES }, editor);
    expect(await currencyOf(id)).toBeNull();
    expect(await lastFields(id)).toEqual(["title"]);
  });

  it("an order in another currency moved to the base currency's choice changes, and says so", async () => {
    const otherCode = base === "USD" ? "GBP" : "USD";
    const id = await orderIn("moved", otherCode);
    await savePurchase(id, { title: `${P}moved`, currency: null, lines: LINES }, editor);
    expect(await currencyOf(id)).toBeNull();
    expect(await lastFields(id)).toEqual(["currency"]);
  });

  it("the base currency's own code chosen for an order keeps it", async () => {
    const id = await orderIn("chosen", null);
    await savePurchase(id, { title: `${P}chosen`, currency: base, lines: LINES }, editor);
    expect(await currencyOf(id)).toBe(base);
  });
});
