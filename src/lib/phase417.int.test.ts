// Phase 417: the access review reads the accounts that matter and records that someone looked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accessRows, lastReview, recordReview } from "@/lib/access/review-data";
import { db } from "@/lib/db";

const MARK = "@p417.int.test";
const ROLE = "P417 int Setup role";
const now = new Date();
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
let adminId = "";

const clean = async () => {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const reviews = (await db.accessReview.findMany({ where: { OR: [{ reviewedById: { in: ids } }, { note: { startsWith: "P417 int" } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityType: "AccessReview", entityId: { in: reviews } }] } });
  await db.accessReview.deleteMany({ where: { id: { in: reviews } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.role.deleteMany({ where: { name: ROLE } });
};

beforeAll(async () => {
  await clean();
  const role = await db.role.create({ data: { name: ROLE, permissions: { create: [{ module: "admin.users", action: "manage" }, { module: "admin.data", action: "manage" }, { module: "requests", action: "view" }] } } });
  const requesterRole = await db.role.findUnique({ where: { name: "Requester" } });
  const make = (key: string, data: Record<string, unknown>) => db.user.create({ data: { email: `${key}${MARK}`, name: `P417 ${key}`, ...data } as never });
  adminId = (await make("admin", { userType: "TECHNICIAN", passwordHash: "x", lastLoginAt: daysAgo(1), createdAt: daysAgo(300), roles: { create: { roleId: role.id } } })).id;
  await make("safe", { userType: "TECHNICIAN", passwordHash: "x", totpEnabledAt: daysAgo(10), lastLoginAt: daysAgo(1), createdAt: daysAgo(300), roles: { create: { roleId: role.id } } });
  await make("stale", { userType: "TECHNICIAN", entraOid: `p417-oid-${Date.now()}`, lastLoginAt: daysAgo(200), createdAt: daysAgo(300) });
  await make("gone", { userType: "TECHNICIAN", passwordHash: "x", isActive: false, lastLoginAt: daysAgo(200), createdAt: daysAgo(300) });
  await make("elevated", { userType: "REQUESTER", passwordHash: "x", lastLoginAt: daysAgo(1), createdAt: daysAgo(300), roles: { create: { roleId: role.id } } });
  await make("plain", { userType: "REQUESTER", passwordHash: "x", lastLoginAt: daysAgo(1), createdAt: daysAgo(300), ...(requesterRole ? { roles: { create: { roleId: requesterRole.id } } } : {}) });
});

afterAll(async () => {
  await clean();
  await db.$disconnect();
});

describe("the access review", () => {
  it("lists technicians and anyone with more than a requester's rights, and flags what to look at", async () => {
    const mine = (await accessRows(now)).filter((r) => r.email.endsWith(MARK));
    const by = Object.fromEntries(mine.map((r) => [r.email.replace(MARK, ""), r]));
    expect(Object.keys(by).sort()).toEqual(["admin", "elevated", "safe", "stale"]);
    expect(by.admin).toMatchObject({ userType: "TECHNICIAN", roles: [ROLE], setupAreas: ["Users", "Data"], hasPassword: true, twoFactor: false, flags: ["setupNoTwoFactor"] });
    expect(by.safe.flags).toEqual([]);
    expect(by.stale).toMatchObject({ hasPassword: false, hasMicrosoft: true, flags: ["stale"] });
    expect(by.elevated).toMatchObject({ userType: "REQUESTER", flags: ["setupNoTwoFactor"] });
    // Flagged accounts come first.
    const all = await accessRows(now);
    const firstClear = all.findIndex((r) => r.flags.length === 0);
    expect(all.slice(firstClear === -1 ? all.length : firstClear).every((r) => r.flags.length === 0)).toBe(true);
  });

  it("records who looked and the counts, without names", async () => {
    const at = new Date(Date.now() + 400 * 86_400_000);
    const review = await recordReview({ id: adminId, name: "P417 admin" }, "  P417 int: two accounts turned off.  ", at);
    expect(review.note).toBe("P417 int: two accounts turned off.");
    const summary = review.summary as { accounts: number; flagged: number; byFlag: Record<string, number> };
    expect(summary.accounts).toBeGreaterThanOrEqual(4);
    expect(summary.byFlag.setupNoTwoFactor).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(review.summary)).not.toContain("P417 admin");
    expect(await lastReview()).toMatchObject({ reviewerName: "P417 admin" });
    expect(await db.auditLog.count({ where: { entityType: "AccessReview", entityId: review.id, action: "access_review.recorded" } })).toBe(1);
  });

  it("keeps the record when the reviewer's account goes", async () => {
    const temp = await db.user.create({ data: { email: `temp${MARK}`, name: "P417 temp", userType: "TECHNICIAN" } });
    const review = await recordReview({ id: temp.id, name: temp.name }, "P417 int: by someone who left.", new Date(Date.now() - 86_400_000));
    await db.auditLog.deleteMany({ where: { actorId: temp.id } });
    await db.user.delete({ where: { id: temp.id } });
    expect(await db.accessReview.findUnique({ where: { id: review.id } })).toMatchObject({ reviewedById: null, reviewerName: "P417 temp" });
  });
});