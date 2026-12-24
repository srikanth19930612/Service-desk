// Phase 166: job status and the worker's heartbeat, the system watch's announcements (once per
// problem, once more when resolved, the bell alone for outgoing mail), the checks gathered from
// the database, and /api/health. Test checks use keys of their own and are removed afterwards.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { db } from "@/lib/db";
import { applyAlerts, RUNS_BEFORE_ALERT, watchRecipients } from "@/lib/monitoring/alerts";
import type { CheckResult } from "@/lib/monitoring/checks";
import { gatherChecks, migrationFacts, MONITORING_MIGRATION } from "@/lib/monitoring/gather";
import { currentWorkerState, lastWorkerBeat } from "@/lib/monitoring/heartbeat";
import { runLoggedJob } from "@/lib/system-log";

const TAG = `p166-${randomBytes(4).toString("hex")}`;
const LABEL = `P166 check ${TAG}`;
const MARK = "@p166.int.test";
const JOB = `test.${TAG}`;
let watcher: { id: string; email: string };

const check = (key: string, state: CheckResult["state"], alert: CheckResult["alert"] = "bell+mail"): CheckResult => ({
  key: `${TAG}-${key}`,
  label: `${LABEL} ${key}`,
  state,
  detail: `Detail for ${key}.`,
  alert,
});
const mails = (key: string) => db.emailMessage.findMany({ where: { direction: "OUTBOUND", subject: { contains: `${LABEL} ${key}` }, toAddresses: { has: watcher.email } }, select: { subject: true } });
const notices = (key: string) => db.notification.findMany({ where: { userId: watcher.id, title: { contains: `${LABEL} ${key}` } }, select: { title: true, link: true } });

beforeAll(async () => {
  const role = await db.role.findFirst({ where: { permissions: { some: { module: "admin.data", action: "manage" } } } });
  if (!role) throw new Error("No role may manage Setup > Data");
  watcher = await db.user.create({
    data: { email: `watch-${Date.now()}${MARK}`, name: "Watch test", userType: "TECHNICIAN", passwordHash: "x", roles: { create: { roleId: role.id } } },
    select: { id: true, email: true },
  });
});

afterAll(async () => {
  await db.monitorState.deleteMany({ where: { check: { startsWith: TAG } } });
  await db.notification.deleteMany({ where: { title: { contains: LABEL } } });
  await db.emailMessage.deleteMany({ where: { subject: { contains: LABEL } } });
  await db.systemLog.deleteMany({ where: { OR: [{ message: { contains: LABEL } }, { message: { contains: JOB } }, { subModule: JOB }] } });
  await db.jobStatus.deleteMany({ where: { name: { startsWith: `test.${TAG}` } } });
  await db.backupRun.deleteMany({ where: { name: { startsWith: TAG } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
});

describe("job status and heartbeat", () => {
  it("records each run: failures in a row, reset by a good run", async () => {
    const before = new Date();
    await runLoggedJob(JOB, async () => 0);
    let row = await db.jobStatus.findUniqueOrThrow({ where: { name: JOB } });
    expect(row.failures).toBe(0);
    expect(row.lastOkAt).not.toBeNull();
    expect(row.lastStartedAt.getTime()).toBeGreaterThanOrEqual(before.getTime() - 5);
    expect((await lastWorkerBeat())!.getTime()).toBeGreaterThanOrEqual(row.lastStartedAt.getTime());
    expect(await currentWorkerState()).toBe("ok");

    await expect(runLoggedJob(JOB, async () => Promise.reject(new Error("Mailbox refused")))).rejects.toThrow("Mailbox refused");
    await runLoggedJob(JOB, async () => ({ poll: { skipped: "bad" } }), () => "Settings cannot be used");
    row = await db.jobStatus.findUniqueOrThrow({ where: { name: JOB } });
    expect(row).toMatchObject({ failures: 2, lastError: "Settings cannot be used" });
    expect(row.lastFailedAt).not.toBeNull();

    await runLoggedJob(JOB, async () => 0);
    expect((await db.jobStatus.findUniqueOrThrow({ where: { name: JOB } })).failures).toBe(0);
  });
});

describe("announcements", () => {
  it("go to the people who can open Setup > Data, and can sign in", async () => {
    const role = await db.role.findFirstOrThrow({ where: { permissions: { some: { module: "admin.data", action: "manage" } } } });
    const noSignIn = await db.user.create({
      data: { email: `nosignin-${Date.now()}${MARK}`, name: "Watch test, no sign-in", userType: "TECHNICIAN", passwordHash: "x", loginEnabled: false, roles: { create: { roleId: role.id } } },
    });
    const ids = (await watchRecipients()).map((r) => r.id);
    expect(ids).toContain(watcher.id);
    expect(ids).not.toContain(noSignIn.id);
  });

  it("announce a problem once, from its second run, and once more when resolved", async () => {
    expect(await applyAlerts([check("a", "problem")])).toEqual({ raised: 0, cleared: 0 });
    expect(await mails("a")).toHaveLength(0);
    for (let run = 2; run <= RUNS_BEFORE_ALERT + 2; run++) {
      expect(await applyAlerts([check("a", "problem")])).toEqual({ raised: run === RUNS_BEFORE_ALERT ? 1 : 0, cleared: 0 });
    }
    expect((await mails("a")).map((m) => m.subject)).toEqual([`Problem: ${LABEL} a`]);
    // The mail leaves its notice in the bell, pointing at the status page.
    expect(await notices("a")).toEqual([expect.objectContaining({ title: `Problem: ${LABEL} a`, link: "/admin/system-status" })]);
    const state = await db.monitorState.findUniqueOrThrow({ where: { check: `${TAG}-a` } });
    expect(state).toMatchObject({ failing: true, runs: RUNS_BEFORE_ALERT + 2 });
    expect(state.alertedAt).not.toBeNull();

    expect(await applyAlerts([check("a", "ok")])).toEqual({ raised: 0, cleared: 1 });
    expect(await applyAlerts([check("a", "ok")])).toEqual({ raised: 0, cleared: 0 });
    expect((await mails("a")).map((m) => m.subject).sort()).toEqual([`Problem: ${LABEL} a`, `Resolved: ${LABEL} a`]);
    expect(await db.monitorState.findUniqueOrThrow({ where: { check: `${TAG}-a` } })).toMatchObject({ failing: false, runs: 0, alertedAt: null });
    expect(await db.systemLog.count({ where: { message: { contains: `${LABEL} a` } } })).toBe(2);
  });

  it("tell outgoing mail problems by the bell alone", async () => {
    await applyAlerts([check("b", "problem", "bell")]);
    await applyAlerts([check("b", "problem", "bell")]);
    expect(await mails("b")).toHaveLength(0);
    expect(await notices("b")).toEqual([{ title: `Problem: ${LABEL} b`, link: "/admin/system-status" }]);
    await applyAlerts([check("b", "off", "bell")]);
    expect((await notices("b")).map((n) => n.title).sort()).toEqual([`Problem: ${LABEL} b`, `Resolved: ${LABEL} b`]);
  });

  it("keep quiet for one-off problems, unknown states and checks that never alert", async () => {
    await applyAlerts([check("c", "problem")]);
    expect(await applyAlerts([check("c", "unknown")])).toEqual({ raised: 0, cleared: 0 });
    expect((await db.monitorState.findUniqueOrThrow({ where: { check: `${TAG}-c` } })).runs).toBe(1);
    expect(await applyAlerts([check("c", "ok")])).toEqual({ raised: 0, cleared: 0 });

    await applyAlerts([check("d", "problem", "none")]);
    await applyAlerts([check("d", "problem", "none")]);
    expect(await notices("c")).toHaveLength(0);
    expect(await notices("d")).toHaveLength(0);
    expect((await db.monitorState.findUniqueOrThrow({ where: { check: `${TAG}-d` } })).failing).toBe(true);
  });
});

describe("checks from the database", () => {
  it("lists every check and watches a recorded backup by its age", async () => {
    const keys = (await gatherChecks()).map((c) => c.key);
    expect(keys).toEqual(["worker", "jobs", "errors", "outgoingMail", "incomingMail", "entraSync", "backups", "backupCopy", "backupEncryption", "archive", "disk", "certificate", "dates", "alertChannel", "accessReview", "malwareScan", "vaultKey"]);

    // Far in the future, so it is the newest whatever else is recorded.
    const now = new Date(Date.now() + 400 * 86_400_000);
    await db.backupRun.create({ data: { name: `${TAG}-old`, at: new Date(now.getTime() - 3 * 86_400_000), dbBytes: BigInt(1000) } });
    let backups = (await gatherChecks(now, { NODE_ENV: "development" })).find((c) => c.key === "backups")!;
    expect(backups).toMatchObject({ state: "problem" });
    expect(backups.detail).toContain("3 days old");
    await db.backupRun.create({ data: { name: `${TAG}-new`, at: new Date(now.getTime() - 3_600_000), dbBytes: BigInt(1000) } });
    backups = (await gatherChecks(now, { NODE_ENV: "development" })).find((c) => c.key === "backups")!;
    expect(backups.state).toBe("ok");
    await db.backupRun.deleteMany({ where: { name: { startsWith: TAG } } });
  });

  it("knows the migrations: none pending, the monitoring one applied", async () => {
    const m = await migrationFacts();
    expect(m.pending).toEqual([]);
    expect(m.failed).toEqual([]);
    expect(m.applied).toBeGreaterThan(100);
    expect(m.latest! >= MONITORING_MIGRATION).toBe(true);
  });
});

describe("/api/health", () => {
  it("reports the worker, and answers 503 for ?worker=required only when it is not ok", async () => {
    const plain = await health(new Request("http://localhost/api/health"));
    expect(plain.status).toBe(200);
    const body = (await plain.json()) as { status: string; worker: string };
    expect(body.status).toBe("ok");
    expect(["ok", "late", "unknown"]).toContain(body.worker);

    const strict = await health(new Request("http://localhost/api/health?worker=required"));
    expect(strict.status).toBe(body.worker === "ok" ? 200 : 503);
  });
});
