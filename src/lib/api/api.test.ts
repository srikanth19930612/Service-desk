// Phase 426 and 427: the parts of the API that need no database.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { AlarmBody, alarmDescription, alarmRequestsPerHour, alarmSubject } from "@/lib/api/alarms";
import { bearerKey, isScope, KEY_PATTERN, keyEnd, keyState, newKey } from "@/lib/api/keys";
import { countWrongKey, DEFAULT_KEY_PER_MINUTE, keyOverLimit, keyPerMinute, resetApiLimits, WRONG_KEY_PER_MINUTE, wrongKeyBlocked } from "@/lib/api/limits";
import { MAX_BODY_BYTES, readJsonBody } from "@/lib/api/respond";
import { hashToken } from "@/lib/auth/session-token";
import { proxy } from "@/proxy";

beforeEach(() => resetApiLimits());

describe("an API key", () => {
  it("is long, random, and kept only as a hash and a start", () => {
    const a = newKey();
    const b = newKey();
    expect(a.key).toMatch(KEY_PATTERN);
    expect(a.key.startsWith(`${a.prefix}_`)).toBe(true);
    expect(a.prefix).toMatch(/^sdk_[A-Za-z0-9]{8}$/);
    expect(a.hash).toBe(hashToken(a.key));
    expect(a.hash).not.toContain(a.key.slice(13));
    expect(a.key).not.toBe(b.key);
    // No look-alike characters.
    for (let i = 0; i < 50; i++) expect(newKey().key.slice(4)).not.toMatch(/[0O1lI]/);
  });

  it("is read only from a Bearer header of the right shape", () => {
    const { key } = newKey();
    expect(bearerKey(`Bearer ${key}`)).toBe(key);
    expect(bearerKey(`bearer   ${key}  `)).toBe(key);
    for (const bad of [null, "", key, `Basic ${key}`, `Bearer ${key} extra`, "Bearer sdk_short_key", `Bearer ${key}x`, `Bearer ${key.replace("sdk_", "abc_")}`]) expect(bearerKey(bad)).toBeNull();
  });

  it("is active until it is revoked or its end passes", () => {
    const now = new Date("2027-01-10T00:00:00Z");
    expect(keyState({ revokedAt: null, expiresAt: null }, now)).toBe("active");
    expect(keyState({ revokedAt: null, expiresAt: new Date("2027-01-11T00:00:00Z") }, now)).toBe("active");
    expect(keyState({ revokedAt: null, expiresAt: now }, now)).toBe("expired");
    expect(keyState({ revokedAt: new Date("2027-01-01T00:00:00Z"), expiresAt: null }, now)).toBe("revoked");
    expect(keyEnd("never", now)).toBeNull();
    expect(keyEnd("30", now)?.toISOString()).toBe("2027-02-09T00:00:00.000Z");
    expect(isScope("alarms")).toBe(true);
    expect(isScope("toString")).toBe(false);
  });
});

describe("the API's own ceilings", () => {
  it("stops one key at its calls a minute, and starts again the next minute", () => {
    const now = 1_800_000_000_000;
    const env = { API_RATE_PER_MINUTE: "3" };
    expect([1, 2, 3].map(() => keyOverLimit("k1", env, now))).toEqual([null, null, null]);
    expect(keyOverLimit("k1", env, now)).toBeGreaterThan(0);
    expect(keyOverLimit("k2", env, now)).toBeNull();
    expect(keyOverLimit("k1", env, now + 60_000)).toBeNull();
    expect(keyPerMinute({})).toBe(DEFAULT_KEY_PER_MINUTE);
    expect(keyPerMinute({ API_RATE_PER_MINUTE: "lots" })).toBe(DEFAULT_KEY_PER_MINUTE);
    expect(keyOverLimit("k3", { API_RATE_PER_MINUTE: "0" }, now)).toBeNull();
  });

  it("stops an address that keeps sending wrong keys", () => {
    const now = 1_800_000_000_000;
    for (let i = 0; i < WRONG_KEY_PER_MINUTE; i++) {
      expect(wrongKeyBlocked("a", now)).toBeNull();
      countWrongKey("a", now);
    }
    expect(wrongKeyBlocked("a", now)).toBeGreaterThan(0);
    expect(wrongKeyBlocked("b", now)).toBeNull();
    expect(wrongKeyBlocked("a", now + 60_000)).toBeNull();
  });
});

describe("a call's body", () => {
  const post = (body: string, type = "application/json") => new Request("http://desk.test/api/v1/requests", { method: "POST", body, headers: { "Content-Type": type } });
  const codeOf = async (result: Record<string, unknown> | Response) => (result instanceof Response ? [result.status, (await result.json()).error.code] : null);

  it("must be one JSON object of a sensible size", async () => {
    expect(await readJsonBody(post('{"subject":"x"}'))).toEqual({ subject: "x" });
    expect(await codeOf(await readJsonBody(post("subject=x", "application/x-www-form-urlencoded")))).toEqual([415, "unsupported_media_type"]);
    expect(await codeOf(await readJsonBody(post("{not json")))).toEqual([400, "bad_json"]);
    expect(await codeOf(await readJsonBody(post("[1,2]")))).toEqual([400, "bad_json"]);
    expect(await codeOf(await readJsonBody(post(JSON.stringify({ subject: "x".repeat(MAX_BODY_BYTES) }))))).toEqual([413, "too_large"]);
  });
});

describe("an alarm", () => {
  it("names its source in the request's subject and says what it is in the description", () => {
    const input = AlarmBody.parse({ source: "zabbix", key: "nas-01/disk", state: "problem", title: "Disk almost full", detail: " 94% used ", severity: "critical" });
    expect(alarmSubject(input)).toBe("[zabbix] Disk almost full");
    expect(alarmDescription(input, new Date("2027-01-10T08:00:00Z"))).toBe("Alarm from zabbix\nKey: nas-01/disk\nSeverity: critical\nFirst reported: 2027-01-10T08:00:00.000Z\n\n94% used");
    expect(alarmSubject({ source: "s", title: "t".repeat(400) })).toHaveLength(250);
  });

  it("refuses fields it does not know, and a source that could be mistaken for markup", () => {
    const ok = { source: "zabbix", key: "k", state: "problem", title: "t" };
    expect(AlarmBody.safeParse(ok).success).toBe(true);
    expect(AlarmBody.safeParse({ ...ok, priority: "High" }).success).toBe(false);
    expect(AlarmBody.safeParse({ ...ok, source: "<b>x</b>" }).success).toBe(false);
    expect(AlarmBody.safeParse({ ...ok, state: "flapping" }).success).toBe(false);
    expect(alarmRequestsPerHour({})).toBe(30);
    expect(alarmRequestsPerHour({ API_ALARM_REQUESTS_PER_HOUR: "5" })).toBe(5);
  });
});

describe("the proxy", () => {
  it("lets an API address through without the sign-in cookie, and nothing else under /api", () => {
    expect(proxy(new NextRequest("http://desk.test/api/v1/requests")).headers.get("location")).toBeNull();
    expect(proxy(new NextRequest("http://desk.test/api/v1")).headers.get("location")).toBeNull();
    expect(proxy(new NextRequest("http://desk.test/api/v10/requests")).headers.get("location")).toContain("/login");
    expect(proxy(new NextRequest("http://desk.test/api/users/search")).headers.get("location")).toContain("/login");
  });
});
