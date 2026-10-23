// Phase 82: currencies with exchange rates. Purchase orders pick the base currency or a
// listed one, show their total in the base currency, and approval limits convert with the rate.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CurrencyError, CurrencySchema, currencyName, deleteCurrency, isUsableCurrency, saveCurrency, toBase } from "@/lib/currencies";
import { db } from "@/lib/db";
import { savePurchase, stepApprovers } from "@/lib/purchases/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p82.int.test";
const P = "INTP82 ";
type Who = { id: string; name: string; type: "user" };
let requester: Who;
let approver: Who;
let actorId = "";
let ops: Awaited<ReturnType<typeof getSetting<"operations">>>;
// Codes no other test lists.
const A = "ISK";
const B = "HUF";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: pos.map((p) => p.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.currency.deleteMany({ where: { code: { in: [A, B] } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const order = (title: string, unitPrice: number, currency?: string, id: string | null = null) =>
  savePurchase(id, { title: `${P}${title}`, lines: [{ description: "Item", quantity: 1, unitPrice }], currency }, requester);

beforeAll(async () => {
  ops = await getSetting("operations");
  await cleanup();
  await saveSetting("operations", { ...ops, currency: "INR", poApproverLimit: false });
  const mk = async (k: string, extra: object = {}) => {
    const u = await db.user.create({ data: { email: `${k}${MARK}`, name: `P82 ${k}`, userType: "TECHNICIAN", ...extra } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  requester = await mk("requester");
  approver = await mk("approver", { poApprovalLimit: 1000 });
  actorId = requester.id;
});

afterAll(async () => {
  await saveSetting("operations", ops);
  await cleanup();
  await db.$disconnect();
});

describe("currencies", () => {
  it("lists ISO currencies with a positive rate, never the base one twice", async () => {
    expect(CurrencySchema.safeParse({ code: "XYZ", exchangeRate: 1 }).success).toBe(false);
    expect(CurrencySchema.safeParse({ code: "isk", exchangeRate: 0 }).success).toBe(false);
    expect(CurrencySchema.parse({ code: " isk ", exchangeRate: "1.8" })).toMatchObject({ code: "ISK", exchangeRate: 1.8 });
    await expect(saveCurrency(null, CurrencySchema.parse({ code: "INR", exchangeRate: 1 }), actorId)).rejects.toBeInstanceOf(CurrencyError);

    const isk = await saveCurrency(null, CurrencySchema.parse({ code: A, exchangeRate: 1.8 }), actorId);
    expect(isk).toMatchObject({ name: currencyName(A), code: A });
    expect(isk.symbol.length).toBeGreaterThan(0);
    await expect(saveCurrency(null, CurrencySchema.parse({ code: A, exchangeRate: 2 }), actorId)).rejects.toThrow(/already listed/);
    expect(await isUsableCurrency(A)).toBe(true);
    expect(await isUsableCurrency("INR")).toBe(true);
    expect(await isUsableCurrency(B)).toBe(false);
  });

  it("converts amounts to the base currency at the rate", async () => {
    expect(await toBase(180, A)).toBe(100);
    expect(await toBase(100, null)).toBe(100);
    expect(await toBase(100, "INR")).toBe(100);
    expect(await toBase(100, B)).toBeNull();
  });
});

describe("purchase orders", () => {
  it("take the base or a listed currency, and keep their own one when it stops being listed", async () => {
    await expect(order("Unlisted", 10, B)).rejects.toThrow(/listed currency/);
    const po = await order("Listed", 10, A);
    expect(po.currency).toBe(A);
    const huf = await saveCurrency(null, CurrencySchema.parse({ code: B, exchangeRate: 4 }), actorId);
    const inHuf = await order("Later unlisted", 10, B);
    await deleteCurrency(huf.id, actorId);
    // Editing the order keeps its code, but it cannot move to another unlisted one.
    expect((await order("Later unlisted", 20, B, inHuf.id)).currency).toBe(B);
    await expect(order("Moved", 10, "BGN", inHuf.id)).rejects.toThrow(/listed currency/);
  });

  it("apply approval limits after converting to the base currency", async () => {
    await saveSetting("operations", { ...ops, currency: "INR", poApproverLimit: true });
    const who = async (total: number, currency: string | null) =>
      (await stepApprovers(db, [approver.id], requester.id, { total, currency })).map((u) => u.email);
    // 1,800 ISK at 1.8 per INR is 1,000 INR: within the approver's limit of 1,000.
    expect(await who(1800, A)).toEqual([`approver${MARK}`]);
    // 1,801 ISK is just over it.
    expect(await who(1801, A)).toEqual([]);
    expect(await who(1001, null)).toEqual([]);
    // An unlisted currency cannot be converted, so it is not limited (as before).
    expect(await who(1_000_000, B)).toEqual([`approver${MARK}`]);
  });
});
