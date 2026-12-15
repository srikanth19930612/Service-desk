import { describe, expect, it } from "vitest";
import {
  ago,
  backupCheck,
  byteSize,
  diskCheck,
  entraSyncCheck,
  healthReply,
  incomingMailCheck,
  outgoingMailCheck,
  usedPercent,
  workerCheck,
  workerState,
} from "./checks";
import { mailboxFailure } from "@/worker/jobs";

const now = new Date("2026-12-08T12:00:00Z");
const minutes = (n: number) => new Date(now.getTime() - n * 60_000);
const hours = (n: number) => minutes(n * 60);
const days = (n: number) => hours(n * 24);

describe("worker", () => {
  it("is ok within 10 minutes, late after, unknown before any run", () => {
    expect(workerState(minutes(9), now)).toBe("ok");
    expect(workerState(minutes(11), now)).toBe("late");
    expect(workerState(null, now)).toBe("unknown");
    expect(workerCheck(minutes(11), now)).toMatchObject({ state: "problem", alert: "none" });
    expect(workerCheck(minutes(11), now).detail).toContain("11 minutes");
    expect(workerCheck(null, now).state).toBe("problem");
  });

  it("health stays 200 when the worker is late unless the caller requires it", () => {
    expect(healthReply(true, "late", false)).toEqual({ status: 200, body: { status: "ok", worker: "late" } });
    expect(healthReply(true, "late", true)).toEqual({ status: 503, body: { status: "degraded", worker: "late" } });
    expect(healthReply(true, "unknown", true).status).toBe(503);
    expect(healthReply(true, "ok", true)).toEqual({ status: 200, body: { status: "ok", worker: "ok" } });
    expect(healthReply(false, "ok", false)).toEqual({ status: 503, body: { status: "error" } });
  });
});

describe("outgoing mail", () => {
  const none = { failedRecently: 0, oldestWaiting: null, blocked: null };
  it("is ok with nothing waiting and nothing given up on", () => {
    expect(outgoingMailCheck(none, now)).toMatchObject({ state: "ok", alert: "bell" });
  });
  it("is a problem when mail waits more than 30 minutes, with the reason", () => {
    const waiting = { ...none, oldestWaiting: { since: minutes(45), lastError: "Connection refused" } };
    expect(outgoingMailCheck(waiting, now)).toMatchObject({ state: "problem" });
    expect(outgoingMailCheck(waiting, now).detail).toMatch(/45 minutes.*Connection refused/);
    expect(outgoingMailCheck({ ...waiting, blocked: "No outgoing mail server is set up" }, now).detail).toContain("No outgoing mail server");
    expect(outgoingMailCheck({ ...none, oldestWaiting: { since: minutes(20), lastError: null } }, now).state).toBe("ok");
  });
  it("is a problem while mail given up on is recent", () => {
    expect(outgoingMailCheck({ ...none, failedRecently: 2 }, now).detail).toMatch(/^2 mails could not be sent/);
  });
});

describe("incoming mailbox", () => {
  it("is not watched without a server, and a problem after 3 failed reads or with unusable settings", () => {
    expect(incomingMailCheck({ config: "none", failures: 0, lastError: null }).state).toBe("off");
    expect(incomingMailCheck({ config: "set", failures: 2, lastError: "timeout" }).state).toBe("ok");
    expect(incomingMailCheck({ config: "set", failures: 3, lastError: "timeout" })).toMatchObject({ state: "problem", alert: "bell+mail" });
    expect(incomingMailCheck({ config: "unusable", unusableReason: "Cannot open the password", failures: 0, lastError: null }).detail).toBe("Cannot open the password");
  });
  it("counts a mailbox read with unusable settings as a failed run", () => {
    expect(mailboxFailure({ poll: { skipped: "Incoming server settings cannot be used: bad key" } })).toMatch(/cannot be used/);
    expect(mailboxFailure({ poll: { skipped: "IMAP not configured" } })).toBeNull();
    expect(mailboxFailure({ poll: { stored: 2 } })).toBeNull();
    expect(mailboxFailure(null)).toBeNull();
  });
});

describe("Entra sync", () => {
  it("is not watched when unused, and a problem when the last run failed or is stale", () => {
    expect(entraSyncCheck({ daily: false, at: null, ok: false, error: null }, now).state).toBe("off");
    expect(entraSyncCheck({ daily: true, at: null, ok: false, error: null }, now).state).toBe("ok");
    expect(entraSyncCheck({ daily: false, at: hours(3), ok: false, error: "Secret expired" }, now)).toMatchObject({ state: "problem" });
    expect(entraSyncCheck({ daily: true, at: hours(50), ok: true, error: null }, now).state).toBe("problem");
    expect(entraSyncCheck({ daily: true, at: hours(20), ok: true, error: null }, now).state).toBe("ok");
  });
});

describe("backups", () => {
  it("watches development only once a backup is recorded", () => {
    expect(backupCheck({ newest: null, production: false, watchedSince: days(10) }, now).state).toBe("off");
    expect(backupCheck({ newest: days(3), production: false, watchedSince: days(10) }, now).state).toBe("problem");
  });
  it("gives production 2 days from the start of watching before none counts", () => {
    expect(backupCheck({ newest: null, production: true, watchedSince: days(1) }, now).state).toBe("ok");
    expect(backupCheck({ newest: null, production: true, watchedSince: days(3) }, now)).toMatchObject({ state: "problem", alert: "bell+mail" });
  });
  it("is a problem when the newest backup is older than 2 days", () => {
    expect(backupCheck({ newest: hours(47), production: true, watchedSince: days(30) }, now).state).toBe("ok");
    expect(backupCheck({ newest: hours(49), production: true, watchedSince: days(30) }, now).detail).toContain("2 days old");
  });
  // Phase 366: on the schedule set in Setup > Backups.
  it("allows the schedule's longest gap plus a day, and needs the server's backup timer in production", () => {
    const weekly = { maxDays: 8, timerSeen: hours(0) };
    expect(backupCheck({ newest: days(7), production: true, watchedSince: days(30), schedule: weekly }, now).state).toBe("ok");
    expect(backupCheck({ newest: days(9), production: true, watchedSince: days(30), schedule: weekly }, now)).toMatchObject({ state: "problem", detail: expect.stringContaining("Check Setup > Backups.") });
    expect(backupCheck({ newest: hours(1), production: true, watchedSince: days(30), schedule: { maxDays: 2, timerSeen: null } }, now).detail).toContain("has never checked in");
    expect(backupCheck({ newest: hours(1), production: true, watchedSince: days(30), schedule: { maxDays: 2, timerSeen: hours(1) } }, now).detail).toContain("last checked in 1 hour ago");
    expect(backupCheck({ newest: hours(1), production: false, watchedSince: days(30), schedule: { maxDays: 2, timerSeen: null } }, now).state).toBe("ok");
  });
});

describe("disk", () => {
  it("is a problem from 85% and unknown when it cannot be read", () => {
    expect(diskCheck({ usedPercent: 84.4 }).state).toBe("ok");
    expect(diskCheck({ usedPercent: 85 })).toMatchObject({ state: "problem", detail: "The disk is 85% full." });
    expect(diskCheck({ usedPercent: null, error: "ENOENT" })).toMatchObject({ state: "unknown" });
  });
  it("works out the used share from statfs numbers", () => {
    expect(usedPercent({ blocks: 1000, bavail: 250 })).toBe(75);
    expect(usedPercent({ blocks: BigInt(1000), bavail: BigInt(0) })).toBe(100);
    expect(usedPercent({ blocks: 0, bavail: 0 })).toBeNull();
  });
});

describe("wording", () => {
  it("says how long ago and how big", () => {
    expect(ago(minutes(1), now)).toBe("1 minute");
    expect(ago(hours(5), now)).toBe("5 hours");
    expect(ago(days(3), now)).toBe("3 days");
    expect(byteSize(512)).toBe("512 bytes");
    expect(byteSize(1536)).toBe("1.5 KB");
    expect(byteSize(BigInt(5 * 1024 ** 3))).toBe("5.0 GB");
    expect(byteSize(null)).toBe("—");
  });
});
