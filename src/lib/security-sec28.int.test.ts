// Security review 2026-12-12, SEC-28: a reset or invite link stayed usable after the account got a
// new password some other way (another reset link, "Change password", the server's reset script),
// and "use once" was a read followed by a write, so two posts of one link at once could both set a
// password. Now a new password ends every link still open, and a link is claimed in one UPDATE.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { changePassword } from "@/app/account/actions";
import { resetPassword } from "@/app/reset-password/actions";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { revokeResetLinks } from "@/lib/auth/reset-tokens";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";

const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined), set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@sec28.int.test";
const PASSWORD = "Start-pass-SEC28-1";
let userId = "";
let n = 0;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.authAttempt.deleteMany({ where: { OR: uids.map((id) => ({ ip: { startsWith: `${id}|` } })) } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: uids } }, { entityId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: uids } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

/** A fresh link for the user, as the mail would carry it (only the hash is stored). */
async function link() {
  const token = `sec28-link-${++n}-${Date.now()}-${"x".repeat(20)}`;
  await db.passwordResetToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
  return token;
}
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const reset = (token: string, password: string) => resetPassword(undefined, form({ token, password, confirm: password }));
const outcome = (p: Promise<unknown>) =>
  p.then(
    (v) => v,
    (e: Error) => (e.message.startsWith("REDIRECT:") ? "done" : Promise.reject(e)),
  );

beforeAll(async () => {
  await cleanup();
  userId = (await db.user.create({ data: { email: `tech${MARK}`, name: "SEC28 Tech", userType: "TECHNICIAN", passwordHash: await hashPassword(PASSWORD) } })).id;
});

afterAll(cleanup);

describe("SEC-28: a new password ends every open password link", () => {
  it("resetting with one link ends the account's other links", async () => {
    const first = await link();
    const second = await link();
    expect(await outcome(reset(first, "First-pass-SEC28-1"))).toBe("done");
    expect(await reset(second, "Second-pass-SEC28-1")).toEqual({ error: expect.stringContaining("invalid or has expired") });
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(await verifyPassword("First-pass-SEC28-1", user.passwordHash!)).toBe(true);
  });

  it("two posts of one link at once: only one sets a password", async () => {
    const token = await link();
    const results = await Promise.all([outcome(reset(token, "Race-pass-SEC28-a1")), outcome(reset(token, "Race-pass-SEC28-b1"))]);
    expect(results.filter((r) => r === "done")).toHaveLength(1);
    expect(results.filter((r) => r !== "done")).toEqual([{ error: expect.stringContaining("invalid or has expired") }]);
    expect(await db.auditLog.count({ where: { entityId: userId, action: "password.reset" } })).toBe(2);
  });

  it("Change password ends open links and keeps this session", async () => {
    await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(PASSWORD) } });
    jar.token = `sec28-session-${Date.now()}`;
    await db.session.create({ data: { userId, tokenHash: hashToken(jar.token), expiresAt: new Date(Date.now() + 3600_000) } });
    const open = await link();
    expect(await changePassword(undefined, form({ current: PASSWORD, password: "Changed-pass-SEC28-1", confirm: "Changed-pass-SEC28-1" }))).toEqual({ ok: true });
    expect(await reset(open, "Late-pass-SEC28-1")).toEqual({ error: expect.stringContaining("invalid or has expired") });
    expect(await db.session.count({ where: { userId, tokenHash: hashToken(jar.token) } })).toBe(1);
  });

  it("the server script's helper ends only links not yet used", async () => {
    await link();
    const used = await db.passwordResetToken.count({ where: { userId, usedAt: { not: null } } });
    expect(await revokeResetLinks(userId)).toBe(1);
    expect(await db.passwordResetToken.count({ where: { userId } })).toBe(used);
  });
});
