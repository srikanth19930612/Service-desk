import { beforeEach, describe, expect, it } from "vitest";
import { MAX_KEYS, overLimit, perMinute, resetRateLimit, SESSION_FACTOR, sessionSeen } from "./rate-limit";

const env = { RATE_LIMIT_PER_MINUTE: "3" };
const T = 1_800_000_000_000 - (1_800_000_000_000 % 60_000);
const hit = (address: string | null, session: string | null = null, now = T) => overLimit({ address, session }, env, now);

beforeEach(resetRateLimit);

describe("the limit on requests (SEC-37)", () => {
  it("lets an address make so many a minute, then refuses until the minute is over", () => {
    expect([1, 2, 3].map(() => hit("a"))).toEqual([null, null, null]);
    expect(hit("a", null, T + 10_000)).toEqual({ wait: 50, first: true });
    expect(hit("a", null, T + 59_999)).toEqual({ wait: 1, first: false });
    expect(hit("b")).toBeNull();
    expect(hit("a", null, T + 60_000)).toBeNull();
  });

  it("counts a signed-in session on its own, so an office behind one address is not held back", () => {
    sessionSeen("s1", T);
    sessionSeen("s2", T);
    for (let i = 0; i < 4; i++) hit("office");
    expect(hit("office")).not.toBeNull();
    for (let i = 0; i < 3 * SESSION_FACTOR; i++) expect(hit("office", "s1")).toBeNull();
    expect(hit("office", "s1")).not.toBeNull();
    expect(hit("office", "s2")).toBeNull();
  });

  it("counts made-up session cookies under the address", () => {
    expect([1, 2, 3].map((i) => hit("a", `made-up-${i}`))).toEqual([null, null, null]);
    expect(hit("a", "made-up-4")).not.toBeNull();
  });

  it("forgets a session the app has not accepted for a while", () => {
    sessionSeen("s1", T);
    for (let i = 0; i < 4; i++) hit("a", "s1", T + 11 * 60_000);
    expect(hit("a", "s1", T + 11 * 60_000)).not.toBeNull();
  });

  it("never counts visitors of unknown address together", () => {
    for (let i = 0; i < 20; i++) expect(hit(null)).toBeNull();
    expect(hit(null, "made-up")).toBeNull();
  });

  it("keeps a bounded number of addresses, and goes on counting those it has", () => {
    for (let i = 0; i < MAX_KEYS; i++) hit(`n${i}`);
    for (let i = 0; i < 10; i++) expect(hit("one more")).toBeNull();
    hit("n0");
    hit("n0");
    expect(hit("n0")).not.toBeNull();
  });

  it("reads its setting: 600 by default, 0 for none", () => {
    expect(perMinute({})).toBe(600);
    expect(perMinute({ RATE_LIMIT_PER_MINUTE: "" })).toBe(600);
    expect(perMinute({ RATE_LIMIT_PER_MINUTE: "many" })).toBe(600);
    for (let i = 0; i < 2000; i++) expect(overLimit({ address: "a", session: null }, { RATE_LIMIT_PER_MINUTE: "0" }, T)).toBeNull();
  });
});
