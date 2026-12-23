// Phase 381: Setup > Data retention. The clean-ups keep the trash, bell notifications and the
// System log as long as an administrator sets; a shorter period that would delete something is
// refused until confirmed. The purges sweep the whole development database, so this test never
// saves a period that deletes anything real: its rows are dated in the year 2000 and every purge
// runs at a `now` in 2000, where only rows older than this test's could fall.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { purgeTrashedContracts, saveContract } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { purgeNotifications } from "@/lib/notifications";
import { purgeTrashedPurchases } from "@/lib/purchases/service";
import { retentionSettings, saveRetentionSettings, wouldDelete } from "@/lib/retention";
import { purgeSystemLog } from "@/lib/system-log";

const MARK = "@p381.int.test";
const P = "INTP381 ";
const DAY = 86_400_000;
const Y2K = new Date("2000-01-01T00:00:00Z");
/** 45 days after Y2K: past 30 days kept, within 60. */
const LATER = new Date(Y2K.getTime() + 45 * DAY);
const DEFAULTS = { trashDays: 30, notificationReadDays: 90, notificationUnreadDays: 365, systemLogDays: 180 };
let actor: { id: string; name: string; type: "user" };
let savedRow: { value: unknown } | null = null;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const contracts = await db.contract.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const entityIds = [...contracts, ...pos].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: entityIds } }, { actorId: { in: ids } }] } });
  await db.auditLog.deleteMany({ where: { action: { in: ["contract.purged", "purchase.purged"] }, changes: { path: ["detail"], string_contains: P } } });
  await db.contract.deleteMany({ where: { id: { in: contracts.map((c) => c.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.systemLog.deleteMany({ where: { message: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

/** Puts the retention setting back as it was before the test. */
async function restore() {
  if (savedRow) await db.setting.upsert({ where: { key: "retention" }, create: { key: "retention", value: savedRow.value as never }, update: { value: savedRow.value as never } });
  else await db.setting.deleteMany({ where: { key: "retention" } });
}

async function trashedContract(name: string, deletedAt: Date) {
  const c = await saveContract(null, { name: `${P}${name}`, startDate: Y2K, endDate: null }, actor);
  await db.contract.update({ where: { id: c.id }, data: { isDeleted: true, deletedAt } });
  return c.id;
}

let nextNumber = 9_881_000;
async function trashedOrder(title: string, deletedAt: Date) {
  const po = await db.purchaseOrder.create({ data: { number: nextNumber++, title: `${P}${title}`, requestedById: actor.id, deletedAt } });
  return po.id;
}

beforeAll(async () => {
  await cleanup();
  savedRow = await db.setting.findUnique({ where: { key: "retention" }, select: { value: true } });
  await db.setting.deleteMany({ where: { key: "retention" } });
  const a = await db.user.create({ data: { email: `actor${MARK}`, name: "P381 Actor", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
});

// Each test starts from no saved setting (the defaults), even when the one before failed.
afterEach(async () => {
  await db.setting.deleteMany({ where: { key: "retention" } });
});

afterAll(async () => {
  await restore();
  await cleanup();
  await db.$disconnect();
});

describe("data retention settings", () => {
  it("keep the periods fixed before until someone saves", async () => {
    expect(await retentionSettings()).toEqual(DEFAULTS);
  });

  it("refuse periods out of range and all notifications kept less than read ones, saving nothing", async () => {
    const bad = await saveRetentionSettings({ trashDays: "0", notificationReadDays: "3651", notificationUnreadDays: "365", systemLogDays: "1.5" }, actor);
    expect(bad.ok).toBe(false);
    expect("fieldErrors" in bad && Object.keys(bad.fieldErrors).sort()).toEqual(["notificationReadDays", "systemLogDays", "trashDays"]);
    const order = await saveRetentionSettings({ trashDays: "30", notificationReadDays: "100", notificationUnreadDays: "50", systemLogDays: "180" }, actor);
    expect("fieldErrors" in order && order.fieldErrors.notificationUnreadDays).toEqual(["Keep all notifications at least as long as read ones."]);
    expect(await db.setting.findUnique({ where: { key: "retention" } })).toBeNull();
  });

  it("save longer periods at once and record what changed", async () => {
    const r = await saveRetentionSettings({ trashDays: "60", notificationReadDays: "120", notificationUnreadDays: "400", systemLogDays: "180" }, actor);
    expect(r).toEqual({ ok: true, settings: { trashDays: 60, notificationReadDays: 120, notificationUnreadDays: 400, systemLogDays: 180 } });
    // Only what changed is recorded.
    const entry = await db.auditLog.findFirst({ where: { actorId: actor.id, entityType: "Setting.retention" }, orderBy: { createdAt: "desc" } });
    expect(entry?.changes).toEqual({ trashDays: { from: 30, to: 60 }, notificationReadDays: { from: 90, to: 120 }, notificationUnreadDays: { from: 365, to: 400 } });
  });
});

describe("the clean-ups", () => {
  it("delete the trash after the days set, and a purge's own days win", async () => {
    const contract = await trashedContract("Old contract", Y2K);
    const order = await trashedOrder("Old order", Y2K);
    // The default 30 days: 45 days after it went, both go.
    const c2 = await trashedContract("Old contract 2", Y2K);
    const o2 = await trashedOrder("Old order 2", Y2K);
    expect(await purgeTrashedContracts(LATER)).toBeGreaterThanOrEqual(1);
    expect(await purgeTrashedPurchases(LATER)).toBeGreaterThanOrEqual(1);
    for (const id of [contract, c2]) expect(await db.contract.findUnique({ where: { id } })).toBeNull();
    for (const id of [order, o2]) expect(await db.purchaseOrder.findUnique({ where: { id } })).toBeNull();

    // Kept 60 days: 45 days after it went, it stays; a purge asked for 30 days still deletes it.
    await db.setting.create({ data: { key: "retention", value: { ...DEFAULTS, trashDays: 60 } } });
    const keptContract = await trashedContract("Kept contract", Y2K);
    const keptOrder = await trashedOrder("Kept order", Y2K);
    await purgeTrashedContracts(LATER);
    await purgeTrashedPurchases(LATER);
    expect(await db.contract.findUnique({ where: { id: keptContract }, select: { isDeleted: true } })).toEqual({ isDeleted: true });
    expect(await db.purchaseOrder.findUnique({ where: { id: keptOrder }, select: { id: true } })).toEqual({ id: keptOrder });
    await purgeTrashedContracts(LATER, 30);
    await purgeTrashedPurchases(LATER, 30);
    expect(await db.contract.findUnique({ where: { id: keptContract } })).toBeNull();
    expect(await db.purchaseOrder.findUnique({ where: { id: keptOrder } })).toBeNull();
  });

  it("delete notifications and System log entries after the days set", async () => {
    const read = await db.notification.create({ data: { userId: actor.id, title: `${P}read`, readAt: Y2K, createdAt: Y2K } });
    const unread = await db.notification.create({ data: { userId: actor.id, title: `${P}unread`, createdAt: Y2K } });
    const log = await db.systemLog.create({ data: { message: `${P}entry`, module: "Admin", createdAt: Y2K } });
    const exists = async () => ({
      read: Boolean(await db.notification.findUnique({ where: { id: read.id } })),
      unread: Boolean(await db.notification.findUnique({ where: { id: unread.id } })),
      log: Boolean(await db.systemLog.findUnique({ where: { id: log.id } })),
    });
    // Kept 120 days and more (longer than the defaults, so the hourly clean-up loses nothing meanwhile), 45 days on: all stay.
    await db.setting.create({ data: { key: "retention", value: { ...DEFAULTS, notificationReadDays: 120, notificationUnreadDays: 400, systemLogDays: 200 } } });
    await purgeNotifications(LATER);
    await purgeSystemLog(LATER);
    expect(await exists()).toEqual({ read: true, unread: true, log: true });
    // Read ones kept 30 days: the read one goes, the unread one waits for the longer limit.
    await purgeNotifications(LATER, { notificationReadDays: 30, notificationUnreadDays: 400 });
    // Phase 414: asked to keep 30 days, the System log still keeps its 180.
    await purgeSystemLog(LATER, 30);
    expect(await exists()).toEqual({ read: false, unread: true, log: true });
    await purgeNotifications(LATER, { notificationReadDays: 30, notificationUnreadDays: 40 });
    expect(await exists()).toEqual({ read: false, unread: false, log: true });
    // The entry goes once the saved 200 days are over, not before.
    await purgeSystemLog(new Date(Y2K.getTime() + 199 * DAY));
    expect((await exists()).log).toBe(true);
    await purgeSystemLog(new Date(Y2K.getTime() + 201 * DAY));
    expect((await exists()).log).toBe(false);
  });
});

describe("a shorter period", () => {
  it("lists what it would delete, per kind, and saves only once confirmed", async () => {
    await trashedContract("Waiting contract", Y2K);
    await trashedOrder("Waiting order", Y2K);
    await db.notification.create({ data: { userId: actor.id, title: `${P}old read`, readAt: Y2K, createdAt: Y2K } });
    await db.systemLog.create({ data: { message: `${P}old entry`, module: "Admin", createdAt: Y2K } });

    const lines = await wouldDelete(DEFAULTS, { trashDays: 10, notificationReadDays: 10, notificationUnreadDays: 365, systemLogDays: 10 });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^In the trash: (\d+ contracts?), .*\d+ purchase orders?, deleted for good at the daily trash clean-ups, from 03:30\.$/);
    expect(lines[1]).toMatch(/^\d+ bell notifications?, deleted at the hourly clean-up\.$/);
    expect(lines[2]).toMatch(/^\d+ System log (entry|entries), deleted at the hourly clean-up\.$/);
    // Longer periods delete nothing more.
    expect(await wouldDelete(DEFAULTS, { ...DEFAULTS, trashDays: 40, systemLogDays: 200 })).toEqual([]);

    // Saving a shorter trash period asks first and saves nothing.
    const asked = await saveRetentionSettings({ ...DEFAULTS, trashDays: "29" }, actor);
    expect(asked.ok).toBe(false);
    expect("confirm" in asked && asked.confirm[0]).toMatch(/^In the trash: /);
    expect(await db.setting.findUnique({ where: { key: "retention" } })).toBeNull();
    // Confirmed, it saves (put back at once: the daily clean-up would use it).
    const saved = await saveRetentionSettings({ ...DEFAULTS, trashDays: "29", confirm: true }, actor);
    expect(saved.ok).toBe(true);
    expect((await retentionSettings()).trashDays).toBe(29);
  });
});
