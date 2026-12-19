// Security review 2026-12-12, SEC-29: "Change password" in My account checked the current password
// with no limit, wrote nothing to the audit log when it was wrong, and nobody was told of a new
// password. A session left open, or taken, could guess the password there at will. Now wrong
// passwords count with wrong two-factor codes (5 in 15 minutes), each one is audited, and the
// owner is mailed whenever the password changes (My account, reset link, server script).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { changePassword } from "@/app/account/actions";
import { resetPassword } from "@/app/reset-password/actions";
import { PASSWORD_CHANGED_SUBJECT } from "@/lib/auth/owner-mail";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { hashToken } from "@/lib/auth/session-token";
import { CODE_LIMITS } from "@/lib/auth/throttle";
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

const MARK = "@sec29.int.test";
const PASSWORD = "Start-pass-SEC29-1";
let userId = "";

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.authAttempt.deleteMany({ where: { OR: [{ ip: { in: uids } }, ...uids.map((id) => ({ ip: { startsWith: `${id}|` } }))] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: uids } }, { entityId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: uids } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const change = (current: string, next: string) => changePassword(undefined, form({ current, password: next, confirm: next }));
const audits = (action: string) => db.auditLog.count({ where: { entityId: userId, action } });
const mails = () => db.emailMessage.findMany({ where: { entityType: "User", entityId: userId, subject: PASSWORD_CHANGED_SUBJECT }, select: { textBody: true, toAddresses: true } });

beforeAll(async () => {
  await cleanup();
  userId = (await db.user.create({ data: { email: `tech${MARK}`, name: "SEC29 Tech", userType: "TECHNICIAN", passwordHash: await hashPassword(PASSWORD) } })).id;
  jar.token = `sec29-session-${Date.now()}`;
  await db.session.create({ data: { userId, tokenHash: hashToken(jar.token), expiresAt: new Date(Date.now() + 3600_000) } });
});

afterAll(cleanup);

describe("SEC-29: Change password is limited, audited and mailed", () => {
  it("wrong current passwords are audited and held back after the limit, even before a right one", async () => {
    for (let i = 0; i < CODE_LIMITS.perAccount; i++) {
      expect(await change(`Wrong-pass-SEC29-${i}`, "Never-set-SEC29-1")).toEqual({ fieldErrors: { current: ["Current password is incorrect."] } });
    }
    expect(await audits("password.change_failed")).toBe(CODE_LIMITS.perAccount);
    const held = await change(PASSWORD, "Never-set-SEC29-1");
    expect(held?.fieldErrors?.current?.[0]).toContain("Too many wrong passwords");
    expect(await audits("password.change_held_back")).toBe(1);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(await verifyPassword(PASSWORD, user.passwordHash!)).toBe(true);
    expect(await mails()).toEqual([]);
  });

  it("a change once the wait is over is audited and mailed to the owner, and keeps the count (SEC-30)", async () => {
    // As if 15 minutes had passed.
    await db.authAttempt.updateMany({ where: { ip: userId }, data: { createdAt: new Date(Date.now() - (CODE_LIMITS.minutes + 1) * 60_000) } });
    expect(await change(PASSWORD, "Changed-pass-SEC29-1")).toEqual({ ok: true });
    expect(await audits("password.changed")).toBe(1);
    const sent = await mails();
    expect(sent).toHaveLength(1);
    expect(sent[0].toAddresses).toEqual([`tech${MARK}`]);
    expect(sent[0].textBody).toContain("changed in My account");
    // SEC-30: a new password from a session does not lift holds, or a stolen session could.
    expect(await db.authAttempt.count({ where: { kind: "login-code", ip: userId } })).toBe(CODE_LIMITS.perAccount);
  });

  it("a reset with an emailed link is mailed to the owner too", async () => {
    const token = `sec29-link-${Date.now()}-${"x".repeat(20)}`;
    await db.passwordResetToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
    await expect(resetPassword(undefined, form({ token, password: "Reset-pass-SEC29-1", confirm: "Reset-pass-SEC29-1" }))).rejects.toThrow("REDIRECT:/login?reset=1");
    const sent = await mails();
    expect(sent).toHaveLength(2);
    expect(sent.some((m) => m.textBody?.includes("reset with an emailed link"))).toBe(true);
  });
});
