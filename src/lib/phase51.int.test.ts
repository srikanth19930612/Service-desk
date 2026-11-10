// Phase 51: the reference's asset notification rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bulkUpdateAssets } from "@/lib/assets/bulk";
import { sendAcknowledgementReminders, sendLoanDueNotices } from "@/lib/assets/follow-ups";
import { createAsset, extendLoan, lendAsset, respondToAcknowledgement, returnLoan, updateAsset } from "@/lib/assets/service";
import { recordInstallation } from "@/lib/assets/software";
import { createConsumable, moveStock } from "@/lib/consumables";
import { db } from "@/lib/db";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p51.int.test";
const P = "INTP51 ";
const EVENTS = NOTIFICATION_EVENTS.filter((e) => e.module === "asset").map((e) => e.event);
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let original: Awaited<ReturnType<typeof getSetting<"assets">>>;
let productId = "";
let departmentId = "";
const DAY = 86_400_000;

const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const setRule = (event: string, extra: { enabled?: boolean; recipients?: string[] | null; leadDays?: number | null; leadAfter?: boolean; repeatDays?: number | null } = {}) => {
  const { recipients, ...rest } = extra;
  const data = { enabled: true, subject: `${P}${event}`, body: "{{asset.list}} {{software.list}} {{comment.body}} {{loan.due}}", ...rest, ...(recipients !== undefined ? { recipients: recipients ?? undefined } : {}) };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${event}` } });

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
  await db.software.deleteMany({ where: { name: { startsWith: P } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
  original = await getSetting("assets");
  for (const name of ["actor", "tech", "user", "user2", "head", "keeper"]) people[name] = { id: "", name: `P51 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  for (const [key, p] of Object.entries(people)) {
    p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key.startsWith("user") ? "REQUESTER" : "TECHNICIAN", ...(key === "keeper" ? { roles: { create: { roleId: admin.id } } } : {}) } })).id;
  }
  departmentId = (await db.department.create({ data: { name: `${P}Finance`, headId: people.head.id } })).id;
  productId = (await db.product.findFirstOrThrow()).id;
  for (const e of EVENTS) await setRule(e, { recipients: [people.tech.id] });
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await saveSetting("assets", original);
  await cleanup();
  await db.$disconnect();
});

const newAsset = (name: string, extra: object = {}) => createAsset({ name: `${P}${name}`, productId, ...extra }, actorOf(people.actor));

describe("assignment and departments", () => {
  it("tell the new and previous user, and send the plain notice only when no confirmation is asked", async () => {
    await saveSetting("assets", { ...original, askAcknowledgement: false });
    const a = await newAsset("Laptop", { userId: people.user.id });
    expect(await count("user", "asset.assigned.notice")).toBe(1);
    await updateAsset(a.id, { userId: people.user2.id }, actorOf(people.actor));
    expect(await count("user", "asset.unassigned.user")).toBe(1);
    expect(await count("user2", "asset.assigned.notice")).toBe(1);
    // With confirmations asked, the confirmation mail is the one sent.
    await saveSetting("assets", { ...original, askAcknowledgement: true });
    await updateAsset(a.id, { userId: people.user.id }, actorOf(people.actor));
    expect(await count("user", "asset.assigned.notice")).toBe(1);
    expect(await count("user", "asset.assigned.user")).toBe(1);
  });

  it("tell the department head once for a bulk move, listing every asset", async () => {
    const a = await newAsset("Monitor A");
    const b = await newAsset("Monitor B");
    const admin = { id: people.actor.id, grants: [{ module: "assets", action: "edit", scope: "ALL" as const }], groupIds: [], siteIds: [] };
    await bulkUpdateAssets(admin, [a.id, b.id], { op: "department", departmentId }, actorOf(people.actor));
    expect(await count("head", "asset.department.added")).toBe(1);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { subject: `${P}asset.department.added` } });
    expect(mail.textBody).toContain("Monitor A");
    expect(mail.textBody).toContain("Monitor B");
    await updateAsset(a.id, { departmentId: null }, actorOf(people.actor));
    expect(await count("head", "asset.department.removed")).toBe(1);
  });

  it("tell the picked technicians whether the person received the asset", async () => {
    await saveSetting("assets", { ...original, askAcknowledgement: true });
    const a = await newAsset("Phone", { userId: people.user2.id });
    const ack = await db.assetAcknowledgement.findFirstOrThrow({ where: { assetId: a.id, status: "PENDING" } });
    await respondToAcknowledgement(ack.id, people.user2.id, false, "The box was empty");
    expect(await count("tech", "asset.ack.rejected")).toBe(1);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { subject: `${P}asset.ack.rejected` } });
    expect(mail.textBody).toContain("The box was empty");
  });
});

describe("software and consumables", () => {
  it("tell the picked technicians and the user of prohibited software, once per installation", async () => {
    const a = await newAsset("Desktop", { userId: people.user.id });
    const sw = await db.software.create({ data: { name: `${P}Torrent client`, type: "PROHIBITED" } });
    await recordInstallation(a.id, sw.id, "1.0", actorOf(people.actor));
    await recordInstallation(a.id, sw.id, "1.1", actorOf(people.actor));
    expect(await count("tech", "asset.prohibited.picked")).toBe(1);
    expect(await count("user", "asset.prohibited.user")).toBe(1);
  });

  it("tell the receiver of consumables, and the stock keepers until the low-stock rule is saved", async () => {
    const c = await createConsumable({ name: `${P}Toner`, reorderLevel: 2 }, actorOf(people.actor));
    await moveStock(c.id, { kind: "RECEIVE", quantity: 5 }, actorOf(people.actor));
    await db.notificationTemplate.deleteMany({ where: { event: "consumable.low.picked" } });
    await moveStock(c.id, { kind: "ISSUE", quantity: 3, userId: people.user.id }, actorOf(people.actor));
    expect(await count("user", "consumable.issued.user")).toBe(1);
    // Never saved: the stock keepers (asset administrators) hear, with the default text.
    expect(await db.emailMessage.count({ where: { toAddresses: { has: `keeper${MARK}` }, subject: `Low stock: ${P}Toner` } })).toBe(1);
    await setRule("consumable.low.picked", { recipients: [people.tech.id] });
    await moveStock(c.id, { kind: "RECEIVE", quantity: 5 }, actorOf(people.actor));
    await moveStock(c.id, { kind: "ISSUE", quantity: 6, userId: people.user.id }, actorOf(people.actor));
    expect(await count("tech", "consumable.low.picked")).toBe(1);
    expect(await count("keeper", "consumable.low.picked")).toBe(0);
  });
});

describe("loans and reminders", () => {
  it("tell the borrower of the loan, its extension and its return, and send due notices on time", async () => {
    await setRule("asset.loan.due", { recipients: [people.tech.id], leadDays: 2, leadAfter: false, repeatDays: 1 });
    const a = await newAsset("Projector");
    const due = new Date(Date.now() + 10 * DAY);
    await lendAsset(a.id, people.user.id, due, null, actorOf(people.actor));
    expect(await count("user", "asset.loan.user")).toBe(1);
    const loan = await db.assetLoan.findFirstOrThrow({ where: { assetId: a.id } });
    await sendLoanDueNotices(new Date(due.getTime() - 3 * DAY));
    expect(await count("user", "asset.loan.due")).toBe(0);
    await sendLoanDueNotices(new Date(due.getTime() - 2 * DAY));
    expect(await count("user", "asset.loan.due")).toBe(1);
    expect(await count("tech", "asset.loan.due")).toBe(1);
    // Not again the same day; again a day later.
    await sendLoanDueNotices(new Date(due.getTime() - 2 * DAY + 3_600_000));
    expect(await count("user", "asset.loan.due")).toBe(1);
    await sendLoanDueNotices(new Date(due.getTime() - 1 * DAY));
    expect(await count("user", "asset.loan.due")).toBe(2);
    // Extending starts over from the new date.
    const later = new Date(due.getTime() + 10 * DAY);
    await extendLoan(loan.id, later, actorOf(people.actor));
    expect(await count("user", "asset.loan.extended.user")).toBe(1);
    await sendLoanDueNotices(new Date(due.getTime()));
    expect(await count("user", "asset.loan.due")).toBe(2);
    await returnLoan(loan.id, actorOf(people.actor));
    expect(await count("user", "asset.loan.returned.user")).toBe(1);
    await sendLoanDueNotices(new Date(later.getTime() + 5 * DAY));
    expect(await count("user", "asset.loan.due")).toBe(2);
  });

  it("count the days after the due date when the rule says so", async () => {
    await setRule("asset.loan.due", { recipients: [], leadDays: 1, leadAfter: true, repeatDays: null });
    const a = await newAsset("Camera");
    const due = new Date(Date.now() + 5 * DAY);
    await lendAsset(a.id, people.user2.id, due, null, actorOf(people.actor));
    await sendLoanDueNotices(new Date(due.getTime() + DAY / 2));
    expect(await count("user2", "asset.loan.due")).toBe(0);
    await sendLoanDueNotices(new Date(due.getTime() + DAY));
    await sendLoanDueNotices(new Date(due.getTime() + 3 * DAY));
    // No repeat: once.
    expect(await count("user2", "asset.loan.due")).toBe(1);
  });

  it("remind people to confirm every N days while the confirmation waits", async () => {
    await saveSetting("assets", { ...original, askAcknowledgement: true });
    await setRule("asset.ack.reminder", { repeatDays: 2 });
    const a = await newAsset("Headset", { userId: people.user2.id });
    const ack = await db.assetAcknowledgement.findFirstOrThrow({ where: { assetId: a.id, status: "PENDING" } });
    const t0 = ack.requestedAt.getTime();
    await sendAcknowledgementReminders(new Date(t0 + DAY));
    expect(await count("user2", "asset.ack.reminder")).toBe(0);
    await sendAcknowledgementReminders(new Date(t0 + 2 * DAY));
    await sendAcknowledgementReminders(new Date(t0 + 3 * DAY));
    expect(await count("user2", "asset.ack.reminder")).toBe(1);
    await sendAcknowledgementReminders(new Date(t0 + 4 * DAY));
    expect(await count("user2", "asset.ack.reminder")).toBe(2);
    await respondToAcknowledgement(ack.id, people.user2.id, true, null);
    await sendAcknowledgementReminders(new Date(t0 + 10 * DAY));
    expect(await count("user2", "asset.ack.reminder")).toBe(2);
  });
});
