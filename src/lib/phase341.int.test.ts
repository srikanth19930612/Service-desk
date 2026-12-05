// Phase 341: the portal's Assets tab lists everything issued to the person, as the reference's
// Assets tab does: their assets (lent ones included) with a receipt filter, consumables at the
// amount each issue gives now, and software licences allocated to them, never with the key.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { matchesReceipt, myAssets, myConsumables, myLicences, parseAssetView, parseReceipt } from "@/lib/portal-assets";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p341.int.test";
const P = "INTP341 ";
let me = "";
let other = "";
let productId = "";
let stateId = "";
let deptId = "";

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.consumable.deleteMany({ where: { name: { startsWith: P } } });
  await db.software.deleteMany({ where: { name: { startsWith: P } } });
  await db.asset.deleteMany({ where: { name: { startsWith: P } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  me = (await db.user.create({ data: { email: `me${MARK}`, name: "P341 Me", userType: "REQUESTER" } })).id;
  other = (await db.user.create({ data: { email: `other${MARK}`, name: "P341 Other", userType: "REQUESTER" } })).id;
  productId = (await db.product.findFirstOrThrow()).id;
  stateId = (await db.assetState.findFirstOrThrow({ where: { systemKey: "in_use" } })).id;
  deptId = (await db.department.create({ data: { name: `${P}Finance` } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tag = () => `P341-${Math.random().toString(36).slice(2, 10)}`;
const asset = (name: string, userId: string | null) => db.asset.create({ data: { name: `${P}${name}`, tag: tag(), productId, stateId, userId } });

describe("the person's assets", () => {
  it("lists theirs only, lent ones with the return date, and filters by receipt", async () => {
    const laptop = await asset("Laptop", me);
    const phone = await asset("Phone", me);
    const lent = await asset("Projector", me);
    await asset("Someone else's", other);
    await db.assetAcknowledgement.create({ data: { assetId: laptop.id, userId: me, status: "ACCEPTED" } });
    await db.assetAcknowledgement.create({ data: { assetId: phone.id, userId: me, status: "PENDING" } });
    const due = new Date(Date.now() + 7 * 864e5);
    await db.assetLoan.create({ data: { assetId: lent.id, userId: me, dueAt: due } });

    const mine = (await myAssets(me)).filter((a) => a.name.startsWith(P));
    expect(mine.map((a) => a.name)).toEqual([`${P}Laptop`, `${P}Phone`, `${P}Projector`]);
    expect(mine.find((a) => a.id === lent.id)?.loan?.dueAt).toEqual(due);
    const by = (f: Parameters<typeof matchesReceipt>[1]) => mine.filter((a) => matchesReceipt(a.receipt?.status, f)).map((a) => a.name);
    expect(by("confirmed")).toEqual([`${P}Laptop`]);
    expect(by("waiting")).toEqual([`${P}Phone`]);
    expect(by("none")).toEqual([`${P}Projector`]);
    expect(by("disputed")).toEqual([]);
    expect(by("all")).toHaveLength(3);
  });

  it("reads views and receipt filters from the address safely", () => {
    expect(parseAssetView("licences")).toBe("licences");
    expect(parseAssetView("constructor")).toBe("assets");
    expect(parseReceipt("waiting")).toBe("waiting");
    expect(parseReceipt(["waiting"])).toBe("all");
  });
});

describe("consumables given to the person", () => {
  it("counts each issue with its later changes and leaves out what was taken back", async () => {
    const toner = await db.consumable.create({ data: { name: `${P}Toner`, unit: "cartridge", quantity: 20 } });
    const cable = await db.consumable.create({ data: { name: `${P}Cable`, quantity: 20 } });
    // An issue is a negative stock change; a later change to it is a movement that points back at it.
    const five = await db.consumableMovement.create({ data: { consumableId: toner.id, kind: "ISSUE", quantity: -5, balance: 15, userId: me } });
    await db.consumableMovement.create({ data: { consumableId: toner.id, kind: "ISSUE", quantity: 2, balance: 17, userId: me, correctsId: five.id } });
    const two = await db.consumableMovement.create({ data: { consumableId: cable.id, kind: "ISSUE", quantity: -2, balance: 18, userId: me } });
    await db.consumableMovement.create({ data: { consumableId: cable.id, kind: "ISSUE", quantity: 2, balance: 20, userId: me, correctsId: two.id } });
    // A later change can also give more: one row at the new amount, not two.
    const paper = await db.consumable.create({ data: { name: `${P}Paper`, unit: "ream", quantity: 20 } });
    const ream = await db.consumableMovement.create({ data: { consumableId: paper.id, kind: "ISSUE", quantity: -2, balance: 18, userId: me } });
    await db.consumableMovement.create({ data: { consumableId: paper.id, kind: "ISSUE", quantity: -1, balance: 17, userId: me, correctsId: ream.id } });
    // Someone else's, a department's, and a stock receipt are not the person's.
    await db.consumableMovement.create({ data: { consumableId: cable.id, kind: "ISSUE", quantity: -1, balance: 19, userId: other } });
    await db.consumableMovement.create({ data: { consumableId: cable.id, kind: "ISSUE", quantity: -1, balance: 18, departmentId: deptId } });
    await db.consumableMovement.create({ data: { consumableId: cable.id, kind: "RECEIVE", quantity: 3, balance: 21, userId: me } });

    const mine = (await myConsumables(me)).filter((c) => c.name.startsWith(P));
    expect(mine.map((c) => [c.name, c.quantity, c.unit]).sort()).toEqual([[`${P}Paper`, 3, "ream"], [`${P}Toner`, 3, "cartridge"]]);
  });

  it("names the request it was given for only when that request is the person's own", async () => {
    const by = { id: me, name: "P341 Me", type: "user" as const };
    const own = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}mouse`, description: "x", requesterId: me }, by, { source: "portal" });
    const theirs = await createRequest({ kind: "INCIDENT", subject: `${P}theirs`, description: "x", requesterId: other }, { id: other, name: "P341 Other", type: "user" }, { source: "portal" });
    const mouse = await db.consumable.create({ data: { name: `${P}Mouse`, quantity: 5 } });
    await db.consumableMovement.create({ data: { consumableId: mouse.id, kind: "ISSUE", quantity: -1, balance: 4, userId: me, requestId: own.id } });
    await db.consumableMovement.create({ data: { consumableId: mouse.id, kind: "ISSUE", quantity: -1, balance: 3, userId: me, requestId: theirs.id } });
    const rows = (await myConsumables(me)).filter((c) => c.name === `${P}Mouse`);
    expect(rows.map((r) => r.request)).toEqual(expect.arrayContaining([{ number: own.number, kind: "SERVICE_REQUEST" }, null]));
  });
});

describe("software licences allocated to the person", () => {
  it("lists their own allocations, never the licence key, and not a computer's", async () => {
    const software = await db.software.create({ data: { name: `${P}Office` } });
    const lic = await db.softwareLicense.create({ data: { softwareId: software.id, name: `${P}Office seats`, licenseKey: "P341-SECRET-KEY", expiresAt: new Date("2030-01-31T00:00:00Z") } });
    const perComputer = await db.softwareLicense.create({ data: { softwareId: software.id, name: `${P}Office per computer`, licenseKey: "P341-SECRET-KEY-2" } });
    await db.licenseAllocation.create({ data: { licenseId: lic.id, userId: me } });
    const laptop = await asset("Licensed laptop", me);
    await db.licenseAllocation.create({ data: { licenseId: perComputer.id, assetId: laptop.id } });
    await db.licenseAllocation.create({ data: { licenseId: perComputer.id, userId: other } });

    const mine = (await myLicences(me)).filter((l) => l.software === `${P}Office`);
    expect(mine.map((l) => l.licence)).toEqual([`${P}Office seats`]);
    expect(mine[0].expiresAt).toEqual(new Date("2030-01-31T00:00:00Z"));
    expect(JSON.stringify(await myLicences(me))).not.toContain("SECRET");
  });
});
