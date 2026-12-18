// Security review 2026-12-12, SEC-30: wrong two-factor codes were held back (5 in 15 minutes) but
// nobody was told, and someone who has the password could keep the owner's codes held back for
// ever, 15 minutes at a time. Now the owner is mailed once per hold, worded for where the codes
// were typed; holds within a day grow (15 minutes, 1 hour, 4 hours, ...); and a password reset by
// emailed link, which shuts out whoever knows the old password, lifts the hold.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { changePassword } from "@/app/account/actions";
import { resetPassword } from "@/app/reset-password/actions";
import { hashPassword } from "@/lib/auth/password";
import { hashToken } from "@/lib/auth/session-token";
import { CODE_LIMITS, codeHoldMinutes, holdMinutes } from "@/lib/auth/throttle";
import { base32Decode, newTotpSecret, totpCode, totpStep } from "@/lib/auth/totp";
import { checkCode, heldText, HELD_SUBJECT, turnOn } from "@/lib/auth/two-factor";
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

const MARK = "@sec30.int.test";
const KEY = Buffer.alloc(32, 9).toString("base64");
const keyBefore = process.env.SETTINGS_SECRET_KEY;
const PASSWORD = "Start-pass-SEC30-1";
let n = 0;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.authAttempt.deleteMany({ where: { OR: [{ ip: { in: ids } }, ...ids.map((id) => ({ ip: { startsWith: `${id}|` } }))] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: ids } } });
  await db.session.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

/** A person with two-factor on, as if set up in My account. */
async function enrolled() {
  const user = await db.user.create({ data: { email: `u${++n}-${Date.now()}${MARK}`, name: "SEC30 Person", userType: "TECHNICIAN", passwordHash: await hashPassword(PASSWORD) } });
  const secret = newTotpSecret();
  await turnOn(user.id, secret, totpStep() - 2, null);
  return { user, secret };
}
const codeAt = (secret: string, step: number) => totpCode(base32Decode(secret), step);
function wrongCode(secret: string) {
  const now = totpStep();
  const taken = new Set([now - 1, now, now + 1].map((s) => codeAt(secret, s)));
  for (let i = 0; ; i++) {
    const c = String(i).padStart(6, "0");
    if (!taken.has(c)) return c;
  }
}
const heldMails = (userId: string) => db.emailMessage.findMany({ where: { entityType: "User", entityId: userId, subject: HELD_SUBJECT }, select: { textBody: true }, orderBy: { createdAt: "asc" } });
/** As if `minutes` had passed for the account's counted codes and holds. */
const age = (userId: string, minutes: number) =>
  db.$executeRaw`UPDATE "AuthAttempt" SET "createdAt" = "createdAt" - make_interval(mins => ${minutes}) WHERE ip = ${userId}`;
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeAll(async () => {
  process.env.SETTINGS_SECRET_KEY = KEY;
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  process.env.SETTINGS_SECRET_KEY = keyBefore;
});

describe("SEC-30: wrong two-factor codes are told to the owner, and the hold grows", () => {
  it("holds grow within a day: 15 minutes, 1 hour, 4 hours, 16 hours, then a day", () => {
    expect([1, 2, 3, 4, 5, 6].map(holdMinutes)).toEqual([15, 60, 240, 960, 1440, 1440]);
  });

  it("at sign-in: one mail per hold, saying the password is known, however many codes are typed", async () => {
    const { user, secret } = await enrolled();
    for (let i = 0; i < CODE_LIMITS.perAccount + 2; i++) await checkCode(user.id, wrongCode(secret), "198.51.100.30", "sign-in");
    const mails = await heldMails(user.id);
    expect(mails).toHaveLength(1);
    expect(mails[0].textBody).toContain("knows your password");
    expect(mails[0].textBody).toContain("15 minutes");
    expect(mails[0].textBody).toContain("Forgot password");
    expect(await db.auditLog.count({ where: { entityId: user.id, action: "two_factor.held_back" } })).toBe(1);
    // Even the right code waits.
    expect(await checkCode(user.id, codeAt(secret, totpStep()), null, "sign-in")).toEqual({ ok: false, error: heldText(15) });
  });

  it("a second hold the same day lasts an hour and is mailed again", async () => {
    const { user, secret } = await enrolled();
    for (let i = 0; i < CODE_LIMITS.perAccount; i++) await checkCode(user.id, wrongCode(secret), null, "sign-in");
    await age(user.id, 16);
    expect(await codeHoldMinutes(user.id)).toBe(0);
    // Only codes typed after the first hold began count towards the next.
    for (let i = 0; i < CODE_LIMITS.perAccount - 1; i++) await checkCode(user.id, wrongCode(secret), null, "sign-in");
    expect(await codeHoldMinutes(user.id)).toBe(0);
    await checkCode(user.id, wrongCode(secret), null, "sign-in");
    expect(await codeHoldMinutes(user.id)).toBe(60);
    expect(await checkCode(user.id, codeAt(secret, totpStep()), null, "sign-in")).toEqual({ ok: false, error: "Too many wrong codes. Wait 1 hour, then try again." });
    const mails = await heldMails(user.id);
    expect(mails).toHaveLength(2);
    expect(mails[1].textBody).toContain("1 hour");
  });

  it("a password reset by emailed link lifts the hold, and the right code works again", async () => {
    const { user, secret } = await enrolled();
    for (let i = 0; i < CODE_LIMITS.perAccount; i++) await checkCode(user.id, wrongCode(secret), null, "sign-in");
    expect(await codeHoldMinutes(user.id)).toBe(15);
    const token = `sec30-link-${Date.now()}-${"x".repeat(20)}`;
    await db.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
    await expect(resetPassword(undefined, form({ token, password: "Reset-pass-SEC30-1", confirm: "Reset-pass-SEC30-1" }))).rejects.toThrow("REDIRECT:/login?reset=1");
    expect(await codeHoldMinutes(user.id)).toBe(0);
    expect(await checkCode(user.id, codeAt(secret, totpStep()), null, "sign-in")).toMatchObject({ ok: true });
  });

  it("in My account: the mail speaks of a session left signed in, and a new password there does not lift the hold", async () => {
    const { user } = await enrolled();
    jar.token = `sec30-session-${Date.now()}`;
    await db.session.create({ data: { userId: user.id, tokenHash: hashToken(jar.token), expiresAt: new Date(Date.now() + 3600_000) } });
    for (let i = 0; i < CODE_LIMITS.perAccount; i++) {
      await changePassword(undefined, form({ current: `Wrong-pass-SEC30-${i}`, password: "Never-set-SEC30-1", confirm: "Never-set-SEC30-1" }));
    }
    const mails = await heldMails(user.id);
    expect(mails).toHaveLength(1);
    expect(mails[0].textBody).toContain("session");
    expect(mails[0].textBody).not.toContain("knows your password");
    const held = await changePassword(undefined, form({ current: PASSWORD, password: "Never-set-SEC30-1", confirm: "Never-set-SEC30-1" }));
    expect(held?.fieldErrors?.current?.[0]).toBe("Too many wrong passwords. Wait 15 minutes, then try again.");
  });
});
