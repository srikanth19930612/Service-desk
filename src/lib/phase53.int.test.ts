// Phase 53: the reference's purchase notification rules and orders raised for requests.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { PurchaseLinkError, sendOverdueNotices, setPurchaseRequest } from "@/lib/purchases/notices";
import { cancelPurchase, closePurchase, decidePurchase, receiveGoods } from "@/lib/purchases/service";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p53.int.test";
const P = "INTP53 ";
const EVENTS = [
  "purchase.overdue.owner",
  "purchase.request.rejected",
  "purchase.request.received",
  "purchase.request.partly",
  "purchase.request.canceled",
  "purchase.received.requester",
  "purchase.closed.requester",
];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let serviceRequestId = "";
let serviceRequestNumber = 0;
let incidentNumber = 0;
let nextNumber = 9_530_000;
const DAY = 86_400_000;

const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const asUser = (p: Person): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants: [{ module: "requests", action: "view", scope: "ALL" }] });
const setRule = (event: string) => {
  const data = { enabled: true, subject: `${P}${event}`, body: "{{purchase.ref}} {{request.ref}} {{purchase.requiredBy}}" };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${event}` } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const ids = [...pos, ...reqs].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { startsWith: P } }] } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
  for (const name of ["actor", "owner", "raiser", "reqtech", "approver"]) people[name] = { id: "", name: `P53 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const p of Object.values(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN" } })).id;
  for (const e of EVENTS) await setRule(e);
  const actor = { id: people.actor.id, name: people.actor.name, type: "user" as const };
  const sr = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}New laptop`, requesterId: people.raiser.id, technicianId: people.reqtech.id }, actor, { source: "console" });
  serviceRequestId = sr.id;
  serviceRequestNumber = sr.number;
  incidentNumber = (await createRequest({ kind: "INCIDENT", subject: `${P}Broken screen`, requesterId: people.raiser.id }, actor, { source: "console" })).number;
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

/** An order in a given state, raised by "raiser" for the service request, with one line of two. */
async function order(title: string, status: "PENDING_APPROVAL" | "ORDERED" | "RECEIVED" | "APPROVED", extra: object = {}) {
  const po = await db.purchaseOrder.create({
    data: {
      number: nextNumber++,
      title: `${P}${title}`,
      status,
      requestedById: people.raiser.id,
      ownerId: people.owner.id,
      requestId: serviceRequestId,
      lines: { create: { description: "Laptop", quantity: 2, unitPrice: 900, receivedQty: status === "RECEIVED" ? 2 : 0 } },
      ...extra,
    },
    include: { lines: true },
  });
  if (status === "PENDING_APPROVAL") await db.purchaseApproval.create({ data: { orderId: po.id, levelName: "Approval", sortOrder: 0 } });
  return po;
}

describe("orders raised for a service request", () => {
  it("link only service requests the person can see", async () => {
    const po = await order("Linking", "APPROVED", { requestId: null });
    await setPurchaseRequest(po.id, serviceRequestNumber, asUser(people.actor));
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).requestId).toBe(serviceRequestId);
    await expect(setPurchaseRequest(po.id, incidentNumber, asUser(people.actor))).rejects.toBeInstanceOf(PurchaseLinkError);
    const blind = { ...asUser(people.actor), grants: [] };
    await expect(setPurchaseRequest(po.id, serviceRequestNumber, blind)).rejects.toThrow("that you can see");
    await setPurchaseRequest(po.id, null, asUser(people.actor));
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).requestId).toBeNull();
  });

  it("tell the request's technician of a rejection, receipts and a cancellation", async () => {
    const rejected = await order("Rejected", "PENDING_APPROVAL");
    await decidePurchase(rejected.id, false, "Too dear", actorOf(people.approver));
    expect(await count("reqtech", "purchase.request.rejected")).toBe(1);

    const received = await order("Received", "ORDERED");
    await receiveGoods(received.id, { [received.lines[0].id]: 1 }, actorOf(people.actor));
    expect(await count("reqtech", "purchase.request.partly")).toBe(1);
    expect(await count("raiser", "purchase.received.requester")).toBe(0);
    await receiveGoods(received.id, { [received.lines[0].id]: 1 }, actorOf(people.actor));
    expect(await count("reqtech", "purchase.request.received")).toBe(1);
    expect(await count("raiser", "purchase.received.requester")).toBe(1);
    await closePurchase(received.id, actorOf(people.actor));
    expect(await count("raiser", "purchase.closed.requester")).toBe(1);

    const canceled = await order("Canceled", "ORDERED");
    await cancelPurchase(canceled.id, actorOf(people.actor));
    expect(await count("reqtech", "purchase.request.canceled")).toBe(1);
    // The technician's own action tells nobody.
    const own = await order("Own", "ORDERED");
    await cancelPurchase(own.id, actorOf(people.reqtech));
    expect(await count("reqtech", "purchase.request.canceled")).toBe(1);
  });
});

describe("overdue orders", () => {
  it("tell the owner once per required-by date, or the person who raised it without an owner", async () => {
    const now = new Date("2032-01-10T09:00:00Z");
    const late = await order("Late", "ORDERED", { requiredBy: new Date("2032-01-05T00:00:00Z") });
    const unowned = await order("Unowned", "APPROVED", { requiredBy: new Date("2032-01-01T00:00:00Z"), ownerId: null });
    const done = await order("Done", "RECEIVED", { requiredBy: new Date("2032-01-01T00:00:00Z") });
    const mails = (id: string) => db.emailMessage.count({ where: { entityId: id, subject: `${P}purchase.overdue.owner` } });
    await sendOverdueNotices(now);
    expect(await mails(late.id)).toBe(1);
    expect(await count("raiser", "purchase.overdue.owner")).toBe(1);
    expect(await mails(done.id)).toBe(0);
    await sendOverdueNotices(new Date(now.getTime() + DAY));
    expect(await mails(late.id)).toBe(1);
    // A new required-by date that also passes sends it again.
    await db.purchaseOrder.update({ where: { id: late.id }, data: { requiredBy: new Date("2032-01-08T00:00:00Z") } });
    await sendOverdueNotices(new Date(now.getTime() + DAY));
    expect(await mails(late.id)).toBe(2);
    expect(await mails(unowned.id)).toBe(1);
  });
});
