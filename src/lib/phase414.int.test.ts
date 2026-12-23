// Phase 414: the System log is kept at least 180 days and nobody deletes an entry by hand.
import { existsSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { retentionSettings, saveRetentionSettings, SYSTEM_LOG_MIN_DAYS } from "@/lib/retention";
import { purgeSystemLog } from "@/lib/system-log";

const P = "INTP414 ";
const DAY = 86_400_000;
let actor: { id: string };
let kept: unknown = undefined;

beforeAll(async () => {
  const row = await db.setting.findUnique({ where: { key: "retention" } });
  kept = row?.value;
  await db.setting.deleteMany({ where: { key: "retention" } });
  await db.systemLog.deleteMany({ where: { message: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: "actor@p414.int.test" } });
  actor = await db.user.create({ data: { email: "actor@p414.int.test", name: "P414 Actor", userType: "TECHNICIAN" }, select: { id: true } });
});

afterEach(async () => {
  await db.setting.deleteMany({ where: { key: "retention" } });
});

afterAll(async () => {
  await db.systemLog.deleteMany({ where: { message: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { actorId: actor.id } });
  await db.user.deleteMany({ where: { id: actor.id } });
  if (kept !== undefined) await db.setting.create({ data: { key: "retention", value: kept as never } });
});

describe("the System log's keeping period", () => {
  const input = { trashDays: "30", notificationReadDays: "90", notificationUnreadDays: "365" };

  it("is 180 days until someone saves a longer one", async () => {
    expect(SYSTEM_LOG_MIN_DAYS).toBe(180);
    expect((await retentionSettings()).systemLogDays).toBe(180);
  });

  it("cannot be saved shorter than 180 days", async () => {
    const r = await saveRetentionSettings({ ...input, systemLogDays: "179", confirm: true }, actor);
    expect("fieldErrors" in r && r.fieldErrors.systemLogDays).toEqual(["Keep the System log for at least 180 days."]);
    expect(await db.setting.findUnique({ where: { key: "retention" } })).toBeNull();
    expect((await saveRetentionSettings({ ...input, systemLogDays: "180" }, actor)).ok).toBe(true);
  });

  it("counts as 180 days when a shorter one was saved before, and the clean-up keeps to that", async () => {
    await db.setting.create({ data: { key: "retention", value: { trashDays: 30, notificationReadDays: 90, notificationUnreadDays: 365, systemLogDays: 90 } } });
    expect((await retentionSettings()).systemLogDays).toBe(180);
    const now = new Date();
    const younger = await db.systemLog.create({ data: { message: `${P}100 days old`, module: "Admin", createdAt: new Date(now.getTime() - 100 * DAY) } });
    const older = await db.systemLog.create({ data: { message: `${P}181 days old`, module: "Admin", createdAt: new Date(now.getTime() - 181 * DAY) } });
    await purgeSystemLog(now);
    expect(await db.systemLog.findUnique({ where: { id: younger.id } })).not.toBeNull();
    expect(await db.systemLog.findUnique({ where: { id: older.id } })).toBeNull();
    // Nor does a caller that asks for fewer days get them.
    await purgeSystemLog(now, 1);
    expect(await db.systemLog.findUnique({ where: { id: younger.id } })).not.toBeNull();
  });
});

describe("deleting System log entries by hand", () => {
  it("is not offered: the page has no actions of its own any more", () => {
    expect(existsSync("src/app/(console)/admin/system-log/actions.ts")).toBe(false);
  });
});