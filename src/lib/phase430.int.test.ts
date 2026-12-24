// Phase 430: the access review also looks at the API keys that still work, and a recorded review counts them.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accessKeys, recordReview } from "@/lib/access/review-data";
import { readSummary } from "@/lib/access/review";
import { db } from "@/lib/db";

const MARK = "@p430.int.test";
const NAME = "P430 int";
const now = new Date();
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const daysAhead = (n: number) => new Date(now.getTime() + n * 86_400_000);
let adminId = "";

const clean = async () => {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const reviews = (await db.accessReview.findMany({ where: { OR: [{ reviewedById: { in: ids } }, { note: { startsWith: NAME } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityType: "AccessReview", entityId: { in: reviews } }] } });
  await db.accessReview.deleteMany({ where: { id: { in: reviews } } });
  await db.apiKey.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
};

beforeAll(async () => {
  await clean();
  const person = (key: string, data: Record<string, unknown> = {}) => db.user.create({ data: { email: `${key}${MARK}`, name: `P430 ${key}`, userType: "TECHNICIAN", ...data } as never });
  adminId = (await person("admin")).id;
  // Never signs in themself: the accounts list leaves them out, the keys list must not.
  const robot = await person("robot", { loginEnabled: false });
  const left = await person("left", { isActive: false });
  const key = (name: string, userId: string, data: Record<string, unknown> = {}) => {
    const id = randomBytes(6).toString("hex");
    return db.apiKey.create({ data: { name: `${NAME} ${name}`, prefix: `sdk_p430${id}`, hash: `p430-${id}-${randomBytes(16).toString("hex")}`, scopes: ["requests.read"], userId, createdById: adminId, createdAt: daysAgo(100), ...data } as never });
  };
  await key("in use", robot.id, { lastUsedAt: daysAgo(1), expiresAt: daysAhead(30) });
  await key("forgotten", robot.id, { expiresAt: null });
  await key("of a leaver", left.id, { lastUsedAt: daysAgo(2), expiresAt: daysAhead(30) });
  await key("revoked", robot.id, { revokedAt: daysAgo(3), expiresAt: daysAhead(30) });
  await key("ended", robot.id, { expiresAt: daysAgo(1) });
});

afterAll(async () => {
  await clean();
  await db.$disconnect();
});

describe("the API keys in an access review", () => {
  it("lists the keys that still work, and flags what to look at", async () => {
    const all = await accessKeys(now);
    const mine = all.filter((k) => k.name.startsWith(NAME));
    const by = Object.fromEntries(mine.map((k) => [k.name.replace(`${NAME} `, ""), k]));
    // A revoked key and one past its end open nothing, so there is nothing to review.
    expect(Object.keys(by).sort()).toEqual(["forgotten", "in use", "of a leaver"]);
    expect(by["in use"]).toMatchObject({ scopes: ["requests.read"], actsAs: { name: "P430 robot" }, ownerCanUse: true, madeBy: "P430 admin", flags: [] });
    expect(by.forgotten.flags).toEqual(["noEnd", "keyNever"]);
    expect(by["of a leaver"]).toMatchObject({ ownerCanUse: false, flags: ["ownerOff"] });
    // Only the start of a key is known to the desk, and nothing of its hash leaves the table.
    expect(by["in use"].prefix).toMatch(/^sdk_p430/);
    expect(JSON.stringify(mine)).not.toContain("p430-");
    // Flagged keys come first.
    const firstClear = all.findIndex((k) => k.flags.length === 0);
    expect(all.slice(firstClear === -1 ? all.length : firstClear).every((k) => k.flags.length === 0)).toBe(true);
  });

  it("is counted in the recorded review, without names", async () => {
    const review = await recordReview({ id: adminId, name: "P430 admin" }, `${NAME}: one key revoked.`, now);
    const summary = readSummary(review.summary);
    expect(summary?.keys?.total).toBeGreaterThanOrEqual(3);
    expect(summary?.keys?.flagged).toBeGreaterThanOrEqual(2);
    expect(summary?.keys?.byFlag.ownerOff).toBeGreaterThanOrEqual(1);
    expect(summary?.keys?.byFlag.noEnd).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(review.summary)).not.toContain("P430");
    const logged = await db.auditLog.findFirst({ where: { entityType: "AccessReview", entityId: review.id, action: "access_review.recorded" } });
    expect((logged?.changes as { keys?: { total: number } } | null)?.keys?.total).toBe(summary?.keys?.total);
  });
});
