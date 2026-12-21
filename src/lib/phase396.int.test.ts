// Phase 396, against the database: an error is kept once and counted, the alert channel is queued
// with the announcement and tried again when it fails, and the two server scripts (the copy to a
// shared folder and the watch from the server) in a throwaway container with stand-ins.
// Nothing is posted anywhere: the sender is a stand-in, and the channel's setting is put back.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { applyAlerts } from "@/lib/monitoring/alerts";
import { channelFacts, channelView, deliverAlertPosts, RETRY_MINUTES, saveChannel } from "@/lib/monitoring/channel";
import type { CheckResult } from "@/lib/monitoring/checks";
import { errorFacts, purgeAppErrors, recordError } from "@/lib/monitoring/errors";

const TAG = `p396-${randomBytes(4).toString("hex")}`;
const ADDRESS = `https://hooks.example/${TAG}?sig=very-secret`;
let saved: { value: object } | null;
let actorId: string;

const check = (key: string, state: CheckResult["state"]): CheckResult => ({ key, label: `${TAG} check`, state, detail: "It broke.", alert: "bell+mail" });
const posts = () => db.alertPost.findMany({ where: { title: { contains: TAG } }, orderBy: { id: "asc" } });

beforeAll(async () => {
  saved = (await db.setting.findUnique({ where: { key: "alertChannel" }, select: { value: true } })) as { value: object } | null;
  actorId = (await db.user.findFirstOrThrow({ select: { id: true } })).id;
});

afterAll(async () => {
  if (saved) await db.setting.update({ where: { key: "alertChannel" }, data: { value: saved.value } });
  else await db.setting.deleteMany({ where: { key: "alertChannel" } });
  await db.alertPost.deleteMany({ where: { title: { contains: TAG } } });
  await db.appError.deleteMany({ where: { place: { contains: TAG } } });
  await db.monitorState.deleteMany({ where: { check: { startsWith: TAG } } });
  await db.notification.deleteMany({ where: { title: { contains: TAG } } });
  await db.emailMessage.deleteMany({ where: { subject: { contains: TAG } } });
  await db.systemLog.deleteMany({ where: { message: { contains: TAG } } });
});

describe("errors", () => {
  it("are kept once, counted, and counted afresh in a new hour", async () => {
    const at = { source: "web" as const, place: `/${TAG}`, kind: "render" };
    const t0 = new Date();
    await recordError(at, new Error("Request 1 is broken"), t0);
    await recordError(at, new Error("Request 2 is broken"), new Date(t0.getTime() + 1000));
    let rows = await db.appError.findMany({ where: { place: at.place } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 2, hourCount: 2, message: "Request 2 is broken", source: "web", kind: "render" });
    const facts = await errorFacts(new Date(t0.getTime() + 2000));
    expect(facts.fresh).toBeGreaterThanOrEqual(1);
    expect(facts.newest).toContain(at.place);

    await recordError(at, new Error("Request 3 is broken"), new Date(t0.getTime() + 2 * 3_600_000));
    rows = await db.appError.findMany({ where: { place: at.place } });
    expect(rows[0]).toMatchObject({ count: 3, hourCount: 1 });
  });

  it("met at the same moment are one row, and an old one goes with the clean-up", async () => {
    const at = { source: "worker" as const, place: `${TAG} together` };
    const long = new Date("2001-01-01T00:00:00Z");
    await Promise.all(Array.from({ length: 5 }, () => recordError(at, new Error("Same"), long)));
    const rows = await db.appError.findMany({ where: { place: at.place } });
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(5);
    expect(await purgeAppErrors(new Date("2001-01-02T00:00:00Z"))).toBe(1);
  });
});

describe("the alert channel", () => {
  it("keeps the address sealed and never shows it", async () => {
    expect(await saveChannel({ enabled: true, format: "teams", url: "http://hooks.example/x" }, actorId)).toMatchObject({ ok: false });
    await db.setting.deleteMany({ where: { key: "alertChannel" } });
    expect(await saveChannel({ enabled: true, format: "teams", url: "" }, actorId)).toMatchObject({ ok: false, fieldErrors: { channelUrl: [expect.stringContaining("Paste")] } });
    expect(await saveChannel({ enabled: true, format: "teams", url: ADDRESS }, actorId)).toEqual({ ok: true });
    const row = await db.setting.findUniqueOrThrow({ where: { key: "alertChannel" } });
    expect(JSON.stringify(row.value)).not.toContain("very-secret");
    expect(await channelView()).toMatchObject({ enabled: true, host: "hooks.example" });
    const entry = await db.auditLog.findFirstOrThrow({ where: { entityType: "Setting.alertChannel" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(entry.changes)).not.toContain("very-secret");
    // Saving again without typing the address keeps it.
    expect(await saveChannel({ enabled: true, format: "teams", url: "" }, actorId)).toEqual({ ok: true });
    expect((await channelView()).host).toBe("hooks.example");
  });

  it("gets a problem once and its end once; not what is about the channel itself", async () => {
    const key = `${TAG}-a`;
    for (let i = 0; i < 4; i++) await applyAlerts([check(key, "problem")]);
    await applyAlerts([check(key, "ok")]);
    expect((await posts()).map((p) => [p.kind, p.title])).toEqual([
      ["problem", `Problem: ${TAG} check`],
      ["resolved", `Resolved: ${TAG} check`],
    ]);
  });

  it("is tried again later when a post fails, says so, and is given up on in the end", async () => {
    // Only this test's own posts are sent to the stand-in; anything else waiting is left out of the count.
    const mine: string[] = [];
    let now = new Date(Date.now() + 1000);
    const down = async (m: { title: string }) => {
      if (m.title.includes(TAG)) mine.push(m.title);
      return "The channel answered HTTP 500.";
    };
    await deliverAlertPosts(now, down);
    expect(mine).toHaveLength(2);
    await deliverAlertPosts(now, down);
    expect(mine).toHaveLength(2);
    for (let i = 0; i < 2; i++) await deliverAlertPosts((now = new Date(now.getTime() + 10 * 60_000)), down);
    expect(await channelFacts(now)).toMatchObject({ on: true, lastError: "The channel answered HTTP 500." });
    expect((await channelFacts(now)).stuck).toBeGreaterThanOrEqual(2);

    // One gets through at last; the other never does.
    const [first, second] = await posts();
    await db.alertPost.update({ where: { id: second.id }, data: { attempts: RETRY_MINUTES.length } });
    now = new Date(now.getTime() + 24 * 3_600_000);
    await deliverAlertPosts(now, async (m) => (m.title === first.title ? null : "The channel answered HTTP 500."));
    const after = await posts();
    expect(after[0].sentAt).not.toBeNull();
    expect(after[1]).toMatchObject({ sentAt: null, lastError: "The channel answered HTTP 500." });
    expect(after[1].gaveUpAt).not.toBeNull();
  });

  it("queues nothing while it is off", async () => {
    await saveChannel({ enabled: false, format: "teams", url: "" }, actorId);
    const before = (await posts()).length;
    await applyAlerts([check(`${TAG}-b`, "problem")]);
    await applyAlerts([check(`${TAG}-b`, "problem")]);
    expect((await posts()).length).toBe(before);
  });
});

describe("recovery to the minute", () => {
  it("brings back a chosen minute from a real database's archive, also without the server", async () => {
    // Git's bash on Windows: plain "bash" there may be another system's.
    const bash = process.platform === "win32" ? "C:\\Program Files\\Git\\bin\\bash.exe" : "bash";
    const { stdout } = await promisify(execFile)(bash, ["scripts/test/recover.sh"], { maxBuffer: 10_000_000 }).catch((e: { stdout?: string; stderr?: string }) => {
      throw new Error(`${e.stdout ?? ""}\n${e.stderr ?? ""}`);
    });
    expect(stdout.split("\n").filter((l) => l.startsWith("ok ")).length, stdout).toBe(12);
  }, 240_000);
});

describe("the server scripts", () => {
  it("copy the backups to a shared folder, and watch the desk from the server", async () => {
    const { stdout } = await promisify(execFile)(
      "docker",
      ["run", "--rm", "--network", "none", "--tmpfs", "/share", "--tmpfs", "/share2", "-v", `${path.resolve("scripts")}:/src:ro`, "node:24-bookworm-slim", "bash", "-c", "tr -d '\\r' < /src/test/watch.sh > /tmp/t.sh && bash /tmp/t.sh"],
      { env: { ...process.env, MSYS_NO_PATHCONV: "1" }, maxBuffer: 10_000_000 },
    ).catch((e: { stdout?: string; stderr?: string }) => {
      throw new Error(`${e.stdout ?? ""}\n${e.stderr ?? ""}`);
    });
    expect(stdout.split("\n").filter((l) => l.startsWith("ok ")).length, stdout).toBe(19);
  }, 90_000);
});
