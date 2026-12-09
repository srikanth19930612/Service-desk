// Phase 353: "Consumables given to me" on the portal home. The widget lists what the Assets tab's
// view of the same name lists, read by the same function: the signed-in person's own issues, newest
// first, each at the amount it gives now. It is registered with the home's other widgets and goes
// with the Assets tab.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ASSET_VIEWS, HOME_CONSUMABLES, homeConsumables, myConsumables } from "@/lib/portal-assets";
import { cleanWidgets, PORTAL_WIDGET_KEYS, PORTAL_WIDGETS, shownWidgets, STANDARD_LAYOUT, STANDARD_WIDGETS, widgetsFromPositions } from "@/lib/portal-pages";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p353.int.test";
const P = "INTP353 ";
const DAY = 86_400_000;
let ana = "";
let ben = "";
let cara = "";
let anaRequest = 0;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.consumable.deleteMany({ where: { name: { startsWith: P } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

const stock = (name: string, unit?: string) => db.consumable.create({ data: { name: `${P}${name}`, unit, quantity: 50 } });
/** An issue of `amount` made `daysAgo` days ago; the balance is not what these tests read. */
const give = (consumableId: string, amount: number, daysAgo: number, to: { userId?: string; departmentId?: string; requestId?: string; correctsId?: string }) =>
  db.consumableMovement.create({ data: { consumableId, kind: "ISSUE", quantity: -amount, balance: 0, createdAt: new Date(Date.now() - daysAgo * DAY), ...to } });

beforeAll(async () => {
  await cleanup();
  const person = (key: string) => db.user.create({ data: { email: `${key}${MARK}`, name: `P353 ${key}`, userType: "REQUESTER" } }).then((u) => u.id);
  [ana, ben, cara] = [await person("ana"), await person("ben"), await person("cara")];
  const dept = await db.department.create({ data: { name: `${P}Finance` } });
  const own = await createRequest({ kind: "INCIDENT", subject: `${P}paper for the printer`, requesterId: ana }, { id: ana, name: "P353 ana", type: "user" }, { source: "console" });
  const theirs = await createRequest({ kind: "INCIDENT", subject: `${P}a mouse for Ben`, requesterId: ben }, { id: ben, name: "P353 ben", type: "user" }, { source: "console" });
  anaRequest = own.number;

  const [toner, paper, mouse, cable] = [await stock("Toner", "cartridge"), await stock("Paper", "ream"), await stock("Mouse"), await stock("Cable", "m")];
  // Ana: 5 toners three days ago, later changed to 3.
  const five = await give(toner.id, 5, 3, { userId: ana });
  await give(toner.id, -2, 0, { userId: ana, correctsId: five.id });
  // Paper yesterday, for her own request; a mouse two days ago, for a request that is Ben's.
  await give(paper.id, 2, 1, { userId: ana, requestId: own.id });
  await give(mouse.id, 1, 2, { userId: ana, requestId: theirs.id });
  // A cable given and taken back whole: nothing of it is with her.
  const two = await give(cable.id, 2, 0, { userId: ana });
  await give(cable.id, -2, 0, { userId: ana, correctsId: two.id });
  // Not hers: Ben's cable, the department's, and stock she received into the store.
  await give(cable.id, 4, 1, { userId: ben });
  await give(cable.id, 6, 1, { departmentId: dept.id });
  await db.consumableMovement.create({ data: { consumableId: cable.id, kind: "RECEIVE", quantity: 10, balance: 0, userId: ana } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const names = (rows: { name: string }[]) => rows.map((r) => r.name.slice(P.length));

describe("the widget's list", () => {
  it("holds the person's own issues, newest first, at the amount each gives now", async () => {
    const { items, total } = await homeConsumables(ana);
    expect(names(items)).toEqual(["Paper", "Mouse", "Toner"]);
    expect(total).toBe(3);
    expect(items.map((i) => `${i.quantity} ${i.unit}`)).toEqual(["2 ream", "1 each", "3 cartridge"]);
    // The day it was given is the issue's day, not the day of its later change.
    expect(Date.now() - items[2].issuedAt.getTime()).toBeGreaterThan(2.5 * DAY);
    // The request it was given for, only when that request is her own.
    expect(items[0].request).toEqual({ number: anaRequest, kind: "INCIDENT" });
    expect(items[1].request).toBeNull();
  });

  it("is the Assets tab's consumables view, read by the same function", async () => {
    expect((await homeConsumables(ana)).items).toEqual(await myConsumables(ana));
    expect(HOME_CONSUMABLES).toBe(20);
  });

  it("is cut to the newest and still says how many there are", async () => {
    const { items, total } = await homeConsumables(ana, 2);
    expect(names(items)).toEqual(["Paper", "Mouse"]);
    expect(total).toBe(3);
  });

  it("shows each person their own only", async () => {
    const bens = await homeConsumables(ben);
    expect(names(bens.items)).toEqual(["Cable"]);
    expect(bens.items[0]).toMatchObject({ quantity: 4, unit: "m", request: null });
    // Somebody with nothing, in a desk where others have plenty.
    expect(await homeConsumables(cara)).toEqual({ items: [], total: 0 });
    expect(names((await homeConsumables(ana)).items)).not.toContain("Cable");
  });
});

describe("the widget among the home's widgets", () => {
  it("carries the Assets tab's name for the view it opens", () => {
    expect(PORTAL_WIDGETS.consumables).toBe(ASSET_VIEWS.consumables);
  });

  it("is on the standard home, last, and a page may list it or leave it out", () => {
    // Phase 354 added the frequently used templates widget after it.
    expect(STANDARD_WIDGETS.slice(0, 6)).toEqual(["summary", "announcements", "popular", "assets", "surveys", "consumables"]);
    expect(PORTAL_WIDGET_KEYS[5]).toBe("consumables");
    expect(cleanWidgets(["consumables", "summary", "consumables"])).toEqual(["consumables", "summary"]);
    expect(widgetsFromPositions({ pos_assets: "2", pos_consumables: "1" })).toEqual(["consumables", "assets"]);
    expect(widgetsFromPositions({ pos_assets: "1", pos_consumables: "" })).toEqual(["assets"]);
  });

  it("goes with the Assets tab, and shows only on a page that lists it", () => {
    const on = { summary: true, announcements: true, popular: true, assets: true, surveys: true, consumables: true, frequent: true };
    expect(shownWidgets(STANDARD_LAYOUT, on)).toContain("consumables");
    expect(shownWidgets(STANDARD_LAYOUT, { ...on, assets: false, consumables: false })).toEqual(["summary", "announcements", "popular", "surveys", "frequent"]);
    // A page stored before the widget existed does not list it, so it stays off that page.
    expect(shownWidgets({ ...STANDARD_LAYOUT, widgets: cleanWidgets(["summary", "assets"]) }, on)).toEqual(["summary", "assets"]);
  });
});
