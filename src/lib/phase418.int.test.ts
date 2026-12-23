// Phase 418: the privacy notice is acknowledged once per version, and the audit log keeps who did.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { acknowledgeNotice, acknowledgementCounts, privacyNoticeDue, savePrivacyNotice } from "@/lib/privacy/notice-data";
import { getSetting } from "@/lib/settings";

const MARK = "@p418.int.test";
let admin = { id: "", userType: "TECHNICIAN" };
let requester = { id: "", userType: "REQUESTER" };
let before: unknown = null;

const clean = async () => {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
};

beforeAll(async () => {
  await clean();
  before = (await db.setting.findUnique({ where: { key: "privacyNotice" } }))?.value ?? null;
  await db.setting.deleteMany({ where: { key: "privacyNotice" } });
  admin = { id: (await db.user.create({ data: { email: `admin${MARK}`, name: "P418 admin", userType: "TECHNICIAN" } })).id, userType: "TECHNICIAN" };
  requester = { id: (await db.user.create({ data: { email: `req${MARK}`, name: "P418 requester", userType: "REQUESTER" } })).id, userType: "REQUESTER" };
});

afterAll(async () => {
  await db.setting.deleteMany({ where: { key: "privacyNotice" } });
  if (before) await db.setting.create({ data: { key: "privacyNotice", value: before as never } });
  await clean();
  await db.$disconnect();
});

const save = (over: Record<string, unknown> = {}) =>
  savePrivacyNotice({ enabled: true, title: "Privacy notice", text: "We keep your name.", askTechnicians: false, askRequesters: true, askAgain: false, ...over }, admin.id);

describe("the privacy notice", () => {
  it("asks nobody until it is switched on", async () => {
    expect(await privacyNoticeDue(requester)).toBe(false);
    expect(await acknowledgeNotice(requester, null)).toBe(false);
    expect(await acknowledgementCounts()).toEqual({ asked: 0, acknowledged: 0 });
  });

  it("asks the people it is set for, until they acknowledge it", async () => {
    expect(await save()).toMatchObject({ raised: true, notice: { version: 1, enabled: true } });
    expect(await privacyNoticeDue(requester)).toBe(true);
    expect(await privacyNoticeDue(admin)).toBe(false);

    expect(await acknowledgeNotice(requester, "203.0.113.9")).toBe(true);
    expect(await privacyNoticeDue(requester)).toBe(false);
    expect(await db.user.findUnique({ where: { id: requester.id }, select: { privacyAckVersion: true } })).toEqual({ privacyAckVersion: 1 });
    const entries = await db.auditLog.findMany({ where: { actorId: requester.id, action: "privacy.notice_acknowledged" } });
    expect(entries).toMatchObject([{ ipAddress: "203.0.113.9", changes: { version: 1 } }]);
    // A second tick is no second entry.
    expect(await acknowledgeNotice(requester, null)).toBe(true);
    expect(await db.auditLog.count({ where: { actorId: requester.id, action: "privacy.notice_acknowledged" } })).toBe(1);
    const counts = await acknowledgementCounts();
    expect(counts.asked).toBeGreaterThanOrEqual(1);
    expect(counts.acknowledged).toBe(1);
  });

  it("asks again when the words change, and not when only a switch does", async () => {
    expect((await save({ askTechnicians: true })).raised).toBe(false);
    expect(await privacyNoticeDue(requester)).toBe(false);
    expect(await privacyNoticeDue(admin)).toBe(true);

    expect(await save({ text: "We keep your name and your email address." })).toMatchObject({ raised: true, notice: { version: 2 } });
    expect(await privacyNoticeDue(requester)).toBe(true);
    expect((await getSetting("privacyNotice")).version).toBe(2);
    expect(await db.auditLog.count({ where: { actorId: admin.id, entityType: "Setting.privacyNotice" } })).toBe(3);
  });

  it("asks nobody once it is switched off, and keeps the version", async () => {
    expect(await save({ enabled: false, text: "We keep your name and your email address." })).toMatchObject({ raised: false, notice: { version: 2, enabled: false } });
    expect(await privacyNoticeDue(requester)).toBe(false);
  });
});