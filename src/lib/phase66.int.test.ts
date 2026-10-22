// Phase 66: assets lent to departments and consumables given to them, and changing what an
// issue gave.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendDepartmentLoanDueNotices, sendLoanDueNotices } from "@/lib/assets/follow-ups";
import { AssetError, createAsset, extendLoan, lendAsset, returnLoan, updateAsset } from "@/lib/assets/service";
import { allocated, changeAllocation, ConsumableError, createConsumable, moveStock } from "@/lib/consumables";
import { db } from "@/lib/db";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p66.int.test";
const P = "INTP66 ";
const EVENTS = NOTIFICATION_EVENTS.filter((e) => e.module === "asset").map((e) => e.event);
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let original: Awaited<ReturnType<typeof getSetting<"assets">>>;
let productId = "";
let departmentId = "";
const DAY = 86_400_000;

const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const setRule = (event: string, extra: { recipients?: string[]; leadDays?: number | null; leadAfter?: boolean; repeatDays?: number | null } = {}) => {
  const data = {
    enabled: true,
    subject: `${P}${event}`,
    body: "{{asset.list}} {{department.name}} {{loan.due}} {{consumable.previous}} {{consumable.quantity}}",
    ...extra,
  };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${event}` } });
const mailsTo = (who: string) => db.emailMessage.findMany({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { startsWith: P } }, select: { subject: true, textBody: true } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const consumables = await db.consumable.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const ids = [...assets, ...consumables].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { startsWith: P } }] } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.consumable.deleteMany({ where: { id: { in: consumables.map((c) => c.id) } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
  original = await getSetting("assets");
  await saveSetting("assets", { ...original, askAcknowledgement: false, loanOnlyLoanable: false });
  for (const name of ["actor", "tech", "user", "head"]) people[name] = { id: "", name: `P66 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) {
    p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "user" ? "REQUESTER" : "TECHNICIAN" } })).id;
  }
  departmentId = (await db.department.create({ data: { name: `${P}Marketing`, headId: people.head.id } })).id;
  productId = (await db.product.findFirstOrThrow()).id;
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await saveSetting("assets", original);
  await cleanup();
  await db.$disconnect();
});

const newAsset = (name: string) => createAsset({ name: `${P}${name}`, productId }, actorOf(people.actor));

describe("department loans", () => {
  it("lend to exactly one borrower, in the code and in the database", async () => {
    const a = await newAsset("Tablet");
    const due = new Date(Date.now() + 5 * DAY);
    await expect(lendAsset(a.id, people.user.id, due, null, actorOf(people.actor), departmentId)).rejects.toThrow(AssetError);
    await expect(lendAsset(a.id, null, due, null, actorOf(people.actor))).rejects.toThrow(/person or to a department/);
    await expect(db.assetLoan.create({ data: { assetId: a.id, dueAt: due } })).rejects.toThrow();
    await expect(db.assetLoan.create({ data: { assetId: a.id, dueAt: due, userId: people.user.id, departmentId } })).rejects.toThrow();
  });

  it("tell the head when lent and returned, leave the asset's user and department alone", async () => {
    const a = await newAsset("Projector");
    const due = new Date(Date.now() + 7 * DAY);
    await lendAsset(a.id, null, due, "Trade show", actorOf(people.actor), departmentId);
    const asset = await db.asset.findUniqueOrThrow({ where: { id: a.id }, include: { state: true } });
    expect(asset.userId).toBeNull();
    expect(asset.departmentId).toBeNull();
    expect(asset.state.systemKey).toBe("in_use");
    // One mail to the head: the loan, not "added to the department" as well.
    const toHead = await mailsTo("head");
    expect(toHead.map((m) => m.subject)).toEqual([`${P}asset.loan.department`]);
    expect(toHead[0].textBody).toContain(`${P}Marketing`);
    // Assigning someone while it is on loan is refused.
    await expect(updateAsset(a.id, { userId: people.user.id }, actorOf(people.actor))).rejects.toThrow(/on loan/);
    const loan = await db.assetLoan.findFirstOrThrow({ where: { assetId: a.id } });
    // Extending tells nobody (the reference has no department rule for it).
    await extendLoan(loan.id, new Date(due.getTime() + DAY), actorOf(people.actor));
    expect((await mailsTo("head")).length).toBe(1);
    await returnLoan(loan.id, actorOf(people.actor));
    expect(await count("head", "asset.loan.returned.department")).toBe(1);
    const back = await db.asset.findUniqueOrThrow({ where: { id: a.id }, include: { state: true } });
    expect(back.state.systemKey).toBe("in_store");
  });

  it("send the department due notice to the head and the picked technicians, once per repeat", async () => {
    await setRule("asset.loan.due.department", { recipients: [people.tech.id], leadDays: 1, leadAfter: false, repeatDays: 2 });
    await setRule("asset.loan.due", { recipients: [people.tech.id], leadDays: 1, leadAfter: false, repeatDays: 2 });
    const a = await newAsset("Camera");
    const due = new Date(Date.now() + 10 * DAY);
    await lendAsset(a.id, null, due, null, actorOf(people.actor), departmentId);
    await sendDepartmentLoanDueNotices(new Date(due.getTime() - 2 * DAY));
    expect(await count("head", "asset.loan.due.department")).toBe(0);
    await sendDepartmentLoanDueNotices(new Date(due.getTime() - DAY));
    await sendDepartmentLoanDueNotices(new Date(due.getTime() - DAY + 3_600_000));
    expect(await count("head", "asset.loan.due.department")).toBe(1);
    expect(await count("tech", "asset.loan.due.department")).toBe(1);
    // The people rule leaves department loans alone.
    await sendLoanDueNotices(new Date(due.getTime() + DAY));
    expect(await count("tech", "asset.loan.due")).toBe(0);
    await sendDepartmentLoanDueNotices(new Date(due.getTime() + DAY));
    expect(await count("head", "asset.loan.due.department")).toBe(2);
  });

  it("still lend to people and remind them as before", async () => {
    await setRule("asset.loan.due", { recipients: [], leadDays: 0, leadAfter: false, repeatDays: null });
    const a = await newAsset("Headset");
    const due = new Date(Date.now() + 3 * DAY);
    await lendAsset(a.id, people.user.id, due, null, actorOf(people.actor));
    expect(await count("user", "asset.loan.user")).toBe(1);
    await sendLoanDueNotices(new Date(due.getTime() + 60_000));
    await sendDepartmentLoanDueNotices(new Date(due.getTime() + 60_000));
    expect(await count("user", "asset.loan.due")).toBe(1);
    expect(await count("head", "asset.loan.due.department")).toBe(2);
  });

  it("keep a department that has borrowed assets", async () => {
    await expect(db.department.delete({ where: { id: departmentId } })).rejects.toThrow();
  });
});

describe("consumables for departments and allocation changes", () => {
  const newConsumable = (name: string, extra: object = {}) => createConsumable({ name: `${P}${name}`, unit: "pcs", ...extra }, actorOf(people.actor));

  it("give stock to a department and tell its head", async () => {
    const c = await newConsumable("Badges");
    await moveStock(c.id, { kind: "RECEIVE", quantity: 20 }, actorOf(people.actor));
    await expect(moveStock(c.id, { kind: "ISSUE", quantity: 2 }, actorOf(people.actor))).rejects.toThrow(ConsumableError);
    await expect(moveStock(c.id, { kind: "ISSUE", quantity: 2, userId: people.user.id, departmentId }, actorOf(people.actor))).rejects.toThrow(ConsumableError);
    const { movement } = await moveStock(c.id, { kind: "ISSUE", quantity: 5, departmentId }, actorOf(people.actor));
    expect(movement.departmentId).toBe(departmentId);
    expect(movement.userId).toBeNull();
    expect(await count("head", "consumable.issued.department")).toBe(1);
  });

  it("change what an issue gave: stock moves by the difference and the receiver is told", async () => {
    const c = await newConsumable("Toner");
    await moveStock(c.id, { kind: "RECEIVE", quantity: 10 }, actorOf(people.actor));
    const { movement: issue } = await moveStock(c.id, { kind: "ISSUE", quantity: 4, userId: people.user.id }, actorOf(people.actor));
    const more = await changeAllocation(issue.id, 6, "Second printer", actorOf(people.actor));
    expect(more.consumable.quantity).toBe(4);
    expect(more.movement.quantity).toBe(-2);
    expect(more.movement.correctsId).toBe(issue.id);
    const fewer = await changeAllocation(issue.id, 1, null, actorOf(people.actor));
    expect(fewer.consumable.quantity).toBe(9);
    const now = await db.consumableMovement.findUniqueOrThrow({ where: { id: issue.id }, include: { corrections: { select: { quantity: true } } } });
    expect(allocated(now)).toBe(1);
    const mails = await db.emailMessage.findMany({ where: { toAddresses: { has: `user${MARK}` }, subject: `${P}consumable.changed.user` }, orderBy: { createdAt: "asc" }, select: { textBody: true } });
    expect(mails).toHaveLength(2);
    expect(mails[0].textBody).toContain("4 6");
    expect(mails[1].textBody).toContain("6 1");
    // A department's issue tells its head.
    const { movement: deptIssue } = await moveStock(c.id, { kind: "ISSUE", quantity: 2, departmentId }, actorOf(people.actor));
    await changeAllocation(deptIssue.id, 3, null, actorOf(people.actor));
    expect(await count("head", "consumable.changed.department")).toBe(1);
  });

  it("refuse changes below zero, beyond the stock, unchanged, to a change, or for batch-kept stock", async () => {
    const c = await newConsumable("Cables");
    await moveStock(c.id, { kind: "RECEIVE", quantity: 3 }, actorOf(people.actor));
    const { movement: issue } = await moveStock(c.id, { kind: "ISSUE", quantity: 2, userId: people.user.id }, actorOf(people.actor));
    await expect(changeAllocation(issue.id, -1, null, actorOf(people.actor))).rejects.toThrow(/0 or more/);
    await expect(changeAllocation(issue.id, 4, null, actorOf(people.actor))).rejects.toThrow(/Only 1 in stock/);
    await expect(changeAllocation(issue.id, 2, null, actorOf(people.actor))).rejects.toThrow(/unchanged/);
    const { movement: change } = await changeAllocation(issue.id, 0, null, actorOf(people.actor));
    await expect(changeAllocation(change.id, 1, null, actorOf(people.actor))).rejects.toThrow(/Only an issue/);
    expect((await db.consumable.findUniqueOrThrow({ where: { id: c.id } })).quantity).toBe(3);

    const kept = await newConsumable("Batteries", { trackBatches: true });
    await moveStock(kept.id, { kind: "RECEIVE", quantity: 5, lot: "L1" }, actorOf(people.actor));
    const { movement: batchIssue } = await moveStock(kept.id, { kind: "ISSUE", quantity: 1, userId: people.user.id }, actorOf(people.actor));
    await expect(changeAllocation(batchIssue.id, 2, null, actorOf(people.actor))).rejects.toThrow(/by batch/);
  });
});

describe("open loans hold the asset", () => {
  it("refuse a state change, an assignment or a second loan while a department has it", async () => {
    const a = await newAsset("Speaker");
    await lendAsset(a.id, null, new Date(Date.now() + 4 * DAY), null, actorOf(people.actor), departmentId);
    const inStore = await db.assetState.findFirstOrThrow({ where: { systemKey: "in_store" } });
    await expect(updateAsset(a.id, { stateId: inStore.id }, actorOf(people.actor))).rejects.toThrow(/on loan/);
    await expect(updateAsset(a.id, { userId: people.user.id }, actorOf(people.actor))).rejects.toThrow(/on loan/);
    await expect(lendAsset(a.id, people.user.id, new Date(Date.now() + 4 * DAY), null, actorOf(people.actor))).rejects.toThrow(AssetError);
    expect(await db.assetLoan.count({ where: { assetId: a.id, returnedAt: null } })).toBe(1);
  });
});
