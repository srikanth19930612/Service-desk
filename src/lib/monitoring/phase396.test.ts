// Phase 396: the rules of the new checks, what is kept of an error, what is posted to the alert
// channel, the dates as typed, and the certificate's end.
import { describe, expect, it } from "vitest";
import { certificateFacts } from "./certificate";
import { channelPayload, channelUrlError } from "./channel";
import { archiveCheck, backupCopyCheck, certificateCheck, channelCheck, datesCheck, errorsCheck, jobsCheck, LIMITS } from "./checks";
import { parseWatchDates, watchDatesText } from "./dates";
import { describeError, errorPrint, isNoise } from "./errors";

const now = new Date("2026-12-21T06:00:00Z");
const hoursAgo = (n: number) => new Date(now.getTime() - n * 3_600_000);
const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000);

describe("checks", () => {
  it("jobs: three failures in a row, or one that has not worked for a day", () => {
    const job = (failures: number, okHoursAgo: number | null) => ({ label: "Reminders", failures, lastOkAt: okHoursAgo === null ? null : hoursAgo(okHoursAgo), lastError: "No route" });
    expect(jobsCheck([], now).state).toBe("ok");
    expect(jobsCheck([job(2, 1)], now).state).toBe("ok");
    expect(jobsCheck([job(3, 1)], now)).toMatchObject({ state: "problem", detail: "Reminders failed 3 times in a row. No route" });
    expect(jobsCheck([job(1, 25)], now).state).toBe("problem");
    expect(jobsCheck([job(1, null)], now).state).toBe("problem");
    expect(jobsCheck([job(5, 1), job(4, 1), job(3, 1)], now).detail).toContain("2 more jobs are failing");
  });

  it("errors: a new one at once, known ones only when there are many", () => {
    expect(errorsCheck({ fresh: 0, total: 0, newest: null }).state).toBe("ok");
    expect(errorsCheck({ fresh: 0, total: LIMITS.errorsPerHour - 1, newest: "x" }).state).toBe("ok");
    expect(errorsCheck({ fresh: 0, total: LIMITS.errorsPerHour, newest: "x" }).state).toBe("problem");
    expect(errorsCheck({ fresh: 1, total: 1, newest: "Boom (/requests)" })).toMatchObject({ state: "problem", detail: "1 unexpected error in the last hour, 1 not seen before. Newest: Boom (/requests)" });
  });

  it("certificate: warns two weeks before its end, says nothing when it cannot be read", () => {
    const at = (days: number) => certificateCheck({ state: "read", endsAt: inDays(days) }, now).state;
    expect([at(30), at(LIMITS.certificateDays), at(LIMITS.certificateDays - 1), at(-1)]).toEqual(["ok", "ok", "problem", "problem"]);
    expect(certificateCheck({ state: "failed", error: "no answer" }, now).state).toBe("unknown");
    expect(certificateCheck({ state: "none" }, now).state).toBe("off");
  });

  it("dates: warns three weeks before, and after", () => {
    expect(datesCheck([], now).state).toBe("off");
    expect(datesCheck([{ name: "Secret", date: "2027-03-01" }], now)).toMatchObject({ state: "ok", detail: "Secret ends in 70 days." });
    expect(datesCheck([{ name: "Secret", date: "2027-01-05" }], now)).toMatchObject({ state: "problem", detail: "Secret ends in 15 days." });
    expect(datesCheck([{ name: "Secret", date: "2026-12-21" }], now).detail).toBe("Secret ends today.");
    expect(datesCheck([{ name: "Later", date: "2027-01-10" }, { name: "Old", date: "2026-12-19" }], now).detail).toBe("Old ended 2 days ago; Later ends in 20 days.");
  });

  it("backup copy: none is shown but alarms nobody; a failed one alarms", () => {
    expect(backupCopyCheck({ production: false, configured: false, newest: null }).state).toBe("off");
    expect(backupCopyCheck({ production: true, configured: false, newest: null })).toMatchObject({ state: "problem", alert: "none" });
    expect(backupCopyCheck({ production: true, configured: true, newest: null }).state).toBe("ok");
    expect(backupCopyCheck({ production: true, configured: true, newest: { failed: "Is the share mounted?", done: false } })).toMatchObject({ state: "problem", alert: "bell+mail" });
    expect(backupCopyCheck({ production: true, configured: true, newest: { failed: null, done: true } }).state).toBe("ok");
  });

  it("recovery to the minute: off, working, or not written", () => {
    expect(archiveCheck({ on: false, failing: false, lastAt: null }, now).state).toBe("off");
    expect(archiveCheck({ on: true, failing: false, lastAt: hoursAgo(1) }, now)).toMatchObject({ state: "ok", detail: "Changes are archived; the last piece 1 hour ago." });
    expect(archiveCheck({ on: true, failing: true, lastAt: hoursAgo(1) }, now)).toMatchObject({ state: "problem", alert: "bell+mail" });
  });

  it("alert channel: off, working, or stuck with the reason", () => {
    expect(channelCheck({ on: false, stuck: 0, lastError: null }).state).toBe("off");
    expect(channelCheck({ on: true, stuck: 0, lastError: null }).state).toBe("ok");
    expect(channelCheck({ on: true, stuck: 2, lastError: "The channel answered HTTP 404." }).detail).toBe("2 alerts could not be posted to the channel. The channel answered HTTP 404.");
  });
});

describe("what is kept of an error", () => {
  it("keeps no query values, mail addresses or searches", () => {
    const prisma = Object.assign(new Error('\nInvalid `db.user.create()` invocation:\n{ data: { email: "a@b.example", name: "Secret Person" } }\n\nUnique constraint failed on the fields: (`email`)'), { name: "PrismaClientKnownRequestError" });
    const d = describeError(prisma);
    expect(d.message).toBe("Unique constraint failed on the fields: (`email`)");
    expect(JSON.stringify(d)).not.toMatch(/Secret Person|b\.example/);
    expect(describeError(new Error("Could not reach jane@svn.example at https://x.example/a?q=private words")).message).toBe("Could not reach (address) at https://x.example/a?… words");
    expect(describeError("plain text").message).toBe("plain text");
    expect(describeError(undefined).name).toBe("Error");
  });

  it("counts the same error once, whatever its numbers", () => {
    const at = { source: "web" as const, place: "/requests" };
    const print = (message: string, place = at) => errorPrint(place, { name: "Error", message });
    expect(print("Request 12 is gone")).toBe(print("Request 345 is gone"));
    expect(print("Request 12 is gone")).not.toBe(print("Asset 12 is gone"));
    expect(print("x")).not.toBe(print("x", { source: "web", place: "/assets" }));
  });

  it("leaves out what is no fault of the desk", () => {
    expect(isNoise(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" }))).toBe(true);
    expect(isNoise(new Error('Failed to find Server Action "abc". This request might be from an older or newer deployment.'))).toBe(true);
    expect(isNoise(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
    expect(isNoise(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isNoise(undefined)).toBe(false);
  });
});

describe("the alert channel's post", () => {
  const m = { kind: "problem" as const, title: "Problem: Backups", body: "See [here](https://bad.example) *now*" };
  it("is an Adaptive Card for Teams, with no link of its own from the text", () => {
    const card = channelPayload("teams", m, "https://desk.example/") as { type: string; attachments: { contentType: string; content: { body: { text: string; color?: string }[]; actions: { url: string }[] } }[] };
    expect(card.type).toBe("message");
    expect(card.attachments[0].contentType).toBe("application/vnd.microsoft.card.adaptive");
    expect(card.attachments[0].content.body.map((b) => b.text)).toEqual(["Problem: Backups", "See (here)(https://bad.example) now"]);
    expect(card.attachments[0].content.body[0].color).toBe("Attention");
    expect(card.attachments[0].content.actions[0].url).toBe("https://desk.example/admin/system-status");
  });
  it("is plain fields for another service", () => {
    expect(channelPayload("json", m, "https://desk.example")).toEqual({ kind: "problem", title: m.title, text: m.body, url: "https://desk.example/admin/system-status" });
  });
  it("goes to https addresses outside only", () => {
    expect(channelUrlError("https://prod-1.westus.logic.azure.com/workflows/x?sig=y")).toBeNull();
    expect(channelUrlError("http://hooks.example/x")).toContain("https://");
    expect(channelUrlError("https://127.0.0.1/x")).not.toBeNull();
    expect(channelUrlError("https://10.0.0.4/x")).not.toBeNull();
    expect(channelUrlError("not an address")).not.toBeNull();
  });
});

describe("dates as typed", () => {
  it("reads one a line, sorted, and says what is wrong with a line", () => {
    const ok = parseWatchDates("2027-06-30 Mail secret\n\n 2027-01-31   Sign-in secret \r\n");
    expect(ok).toEqual({ ok: true, items: [{ date: "2027-01-31", name: "Sign-in secret" }, { date: "2027-06-30", name: "Mail secret" }] });
    expect(ok.ok && watchDatesText(ok.items)).toBe("2027-01-31 Sign-in secret\n2027-06-30 Mail secret");
    expect(parseWatchDates("")).toEqual({ ok: true, items: [] });
    const bad = parseWatchDates("31/01/2027 Secret\n2027-02-30 Secret");
    expect(bad.ok === false && bad.errors).toHaveLength(2);
    expect(parseWatchDates(Array.from({ length: 21 }, () => "2027-01-01 x").join("\n")).ok).toBe(false);
  });
});

describe("the certificate's end", () => {
  it("is read from the public address, else from the proxy, and kept for a while", async () => {
    const asked: string[] = [];
    const read = async (host: string) => {
      asked.push(host);
      if (host !== "caddy") throw new Error("no route");
      return inDays(50);
    };
    expect(await certificateFacts("https://p396.example", now, read)).toEqual({ state: "read", endsAt: inDays(50) });
    expect(await certificateFacts("https://p396.example", now, read)).toMatchObject({ state: "read" });
    expect(asked).toEqual(["p396.example", "caddy"]);
    expect(
      await certificateFacts("https://p396b.example", now, async () => {
        throw new Error("no route");
      }),
    ).toEqual({ state: "failed", error: "no route" });
    for (const url of [undefined, "http://p396.example", "https://servicedesk.localhost", "https://localhost:3000"]) expect(await certificateFacts(url, now, read)).toEqual({ state: "none" });
  });
});
