// Phase 387: the dashboard's alert levels, saved from Setup > Dashboards > Alert levels: read
// from the form, refused when out of range, recorded in the audit log when they change.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { alertLevels, saveAlertLevels } from "@/lib/dashboards/alerts";

const MARK = "@p387.int.test";
let actor: { id: string };
let savedRow: { value: unknown } | null = null;
const form = (v: Record<string, string>) => (k: string) => v[k] ?? null;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  savedRow = await db.setting.findUnique({ where: { key: "dashboardAlerts" }, select: { value: true } });
  await db.setting.deleteMany({ where: { key: "dashboardAlerts" } });
  actor = await db.user.create({ data: { email: `actor${MARK}`, name: "P387 Actor", userType: "TECHNICIAN" }, select: { id: true } });
});

afterEach(async () => {
  await db.setting.deleteMany({ where: { key: "dashboardAlerts" } });
  await db.auditLog.deleteMany({ where: { actorId: actor.id } });
});

afterAll(async () => {
  if (savedRow) await db.setting.upsert({ where: { key: "dashboardAlerts" }, create: { key: "dashboardAlerts", value: savedRow.value as never }, update: { value: savedRow.value as never } });
  await cleanup();
  await db.$disconnect();
});

const entries = () => db.auditLog.findMany({ where: { actorId: actor.id, entityType: "Setting.dashboardAlerts" }, select: { changes: true } });

describe("alert levels", () => {
  it("start with none set", async () => {
    expect(await alertLevels()).toEqual({});
  });

  it("refuse a level out of range and save nothing", async () => {
    expect(await saveAlertLevels(form({ overdue: "5", withinTarget: "120" }), actor)).toEqual({ ok: false, error: expect.stringContaining("Resolved within target") });
    expect(await alertLevels()).toEqual({});
    expect(await entries()).toEqual([]);
  });

  it("save the levels and record what changed, and nothing when unchanged", async () => {
    expect(await saveAlertLevels(form({ overdue: "5", withinTarget: "90" }), actor)).toEqual({ ok: true, levels: { overdue: 5, withinTarget: 90 } });
    expect(await alertLevels()).toEqual({ overdue: 5, withinTarget: 90 });
    expect((await entries()).map((e) => e.changes)).toEqual([{ "Overdue requests": { from: null, to: 5 }, "Resolved within target (last 7 days)": { from: null, to: 90 } }]);
    await saveAlertLevels(form({ overdue: "5", withinTarget: "90" }), actor);
    expect(await entries()).toHaveLength(1);
    await saveAlertLevels(form({ withinTarget: "90" }), actor);
    expect(await alertLevels()).toEqual({ withinTarget: 90 });
    expect((await entries()).map((e) => e.changes)).toContainEqual({ "Overdue requests": { from: 5, to: null } });
  });
});
