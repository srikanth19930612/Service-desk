import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { isThrottled, LIMITS, purgeAttempts, recordAttempt } from "./throttle";

const IP = "203.0.113.250";

afterAll(async () => {
  await db.authAttempt.deleteMany({ where: { ip: IP } });
  await db.$disconnect();
});

describe("per-IP throttle", () => {
  it("blocks an address after the limit, per kind, and purges old attempts", async () => {
    await db.authAttempt.deleteMany({ where: { ip: IP } });
    for (let i = 0; i < LIMITS.login.max - 1; i++) await recordAttempt("login", IP);
    expect(await isThrottled("login", IP)).toBe(false);
    await recordAttempt("login", IP);
    expect(await isThrottled("login", IP)).toBe(true);
    expect(await isThrottled("reset", IP)).toBe(false);
    expect(await isThrottled("login", "198.51.100.1")).toBe(false);

    // Attempts outside the window stop counting, and day-old rows are purged.
    await db.authAttempt.updateMany({ where: { ip: IP }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    expect(await isThrottled("login", IP)).toBe(false);
    expect(await purgeAttempts()).toBeGreaterThanOrEqual(LIMITS.login.max);
  });
});
