// Phase 164: two-factor sign-in against the database. Covers codes working once (also when sent
// twice at once), recovery codes used up, the per-account limit on wrong codes, turning it on
// and off, the half-finished sign-in tied to the account as it was, and who the Setup rule asks.
// The rule is changed only here, and put back: e2e runs never change it.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearCodeFailures, CODE_LIMITS } from "@/lib/auth/throttle";
import { base32Decode, newTotpSecret, totpCode, totpStep } from "@/lib/auth/totp";
import {
  accountFingerprint,
  checkCode,
  checkSetupCode,
  CODE_TEXT,
  heldText,
  openPending,
  openSetup,
  replaceRecoveryCodes,
  requiredForUser,
  sealPending,
  sealSetup,
  stageFor,
  turnOff,
  turnOn,
} from "@/lib/auth/two-factor";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p164.int.test";
const KEY = Buffer.alloc(32, 7).toString("base64");
const keyBefore = process.env.SETTINGS_SECRET_KEY;
let ruleBefore: Awaited<ReturnType<typeof getSetting<"twoFactor">>>;
let n = 0;

async function person(userType: "TECHNICIAN" | "REQUESTER" = "REQUESTER", roleName = userType === "REQUESTER" ? "Requester" : null) {
  const role = roleName ? await db.role.findUnique({ where: { name: roleName } }) : null;
  return db.user.create({
    data: { email: `u${++n}-${Date.now()}${MARK}`, name: "Two-factor test", userType, passwordHash: "x", ...(role ? { roles: { create: { roleId: role.id } } } : {}) },
  });
}

/** Sets a person's two-factor up as if done in My account; returns the secret and codes. */
async function enrolled(userType: "TECHNICIAN" | "REQUESTER" = "REQUESTER") {
  const user = await person(userType);
  const secret = newTotpSecret();
  // Turned on with the step before last, so the codes of the current window are all unused.
  const codes = (await turnOn(user.id, secret, totpStep() - 2, null))!;
  return { user, secret, codes };
}

const codeAt = (secret: string, step: number) => totpCode(base32Decode(secret), step);

/** A six-digit code that is none of the codes the window around now accepts. */
function wrongCode(secret: string) {
  const now = totpStep();
  const taken = new Set([now - 1, now, now + 1].map((s) => codeAt(secret, s)));
  for (let i = 0; ; i++) {
    const c = String(i).padStart(6, "0");
    if (!taken.has(c)) return c;
  }
}

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: ids } } });
  await db.authAttempt.deleteMany({ where: { kind: { in: ["login-code", "login-code-hold"] }, ip: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  process.env.SETTINGS_SECRET_KEY = KEY;
  ruleBefore = await getSetting("twoFactor");
  await cleanup();
});

afterAll(async () => {
  await saveSetting("twoFactor", ruleBefore);
  await cleanup();
  process.env.SETTINGS_SECRET_KEY = keyBefore;
});

beforeEach(async () => {
  await saveSetting("twoFactor", { required: "none" });
});

describe("codes from the app", () => {
  it("accepts a code once, and never a code older than the last one accepted", async () => {
    const { user, secret } = await enrolled();
    const now = totpStep();
    expect(await checkCode(user.id, codeAt(secret, now), null, "sign-in")).toMatchObject({ ok: true, method: "app" });
    // The same code again, then the one before it: both refused.
    expect(await checkCode(user.id, codeAt(secret, now), null, "sign-in")).toEqual({ ok: false, error: CODE_TEXT.wrong });
    expect(await checkCode(user.id, codeAt(secret, now - 1), null, "sign-in")).toEqual({ ok: false, error: CODE_TEXT.wrong });
    // The next step's code (a phone clock a little ahead) still works.
    expect(await checkCode(user.id, codeAt(secret, now + 1), null, "sign-in")).toMatchObject({ ok: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).totpLastStep).toBe(now + 1);
    await clearCodeFailures(user.id);
  });

  it("lets only one of two sign-ins sent at once with the same code through", async () => {
    const { user, secret } = await enrolled();
    const code = codeAt(secret, totpStep());
    const results = await Promise.all([checkCode(user.id, code, null, "sign-in"), checkCode(user.id, code, null, "sign-in"), checkCode(user.id, code, null, "sign-in")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    await clearCodeFailures(user.id);
  });

  it("stops checking after five wrong codes, even the right one, and records each", async () => {
    const { user, secret } = await enrolled();
    for (let i = 0; i < CODE_LIMITS.perAccount; i++) expect((await checkCode(user.id, wrongCode(secret), "198.51.100.7", "sign-in")).ok).toBe(false);
    expect(await checkCode(user.id, codeAt(secret, totpStep()), null, "sign-in")).toEqual({ ok: false, error: heldText(CODE_LIMITS.minutes) });
    expect(await db.auditLog.count({ where: { action: "two_factor.code_failed", entityId: user.id } })).toBe(CODE_LIMITS.perAccount);
    await clearCodeFailures(user.id);
    expect(await checkCode(user.id, codeAt(secret, totpStep()), null, "sign-in")).toMatchObject({ ok: true });
  });

  it("points to the recovery codes when the secret cannot be opened (the server key changed)", async () => {
    const { user, secret, codes } = await enrolled();
    process.env.SETTINGS_SECRET_KEY = Buffer.alloc(32, 8).toString("base64");
    try {
      expect(await checkCode(user.id, codeAt(secret, totpStep()), null, "sign-in")).toEqual({ ok: false, error: CODE_TEXT.unreadable });
      // Recovery codes are hashes, not sealed: they still work.
      expect(await checkCode(user.id, codes[0], null, "sign-in")).toMatchObject({ ok: true, method: "recovery" });
    } finally {
      process.env.SETTINGS_SECRET_KEY = KEY;
    }
  });
});

describe("recovery codes", () => {
  it("works once each, typed in any case, and only one of two at once", async () => {
    const { user, codes } = await enrolled();
    expect(await checkCode(user.id, codes[0].toUpperCase(), null, "sign-in")).toEqual({ ok: true, method: "recovery", left: 9 });
    expect((await checkCode(user.id, codes[0], null, "sign-in")).ok).toBe(false);
    const both = await Promise.all([checkCode(user.id, codes[1], null, "sign-in"), checkCode(user.id, codes[1], null, "sign-in")]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).recoveryCodes).toHaveLength(8);
    await clearCodeFailures(user.id);
  });

  it("are replaced by new ones, and the old ones stop working", async () => {
    const { user, codes } = await enrolled();
    const fresh = await replaceRecoveryCodes(user.id, null);
    expect(fresh).toHaveLength(10);
    expect((await checkCode(user.id, codes[2], null, "sign-in")).ok).toBe(false);
    expect((await checkCode(user.id, fresh[0], null, "sign-in")).ok).toBe(true);
    // Only hashes are kept.
    const kept = (await db.user.findUniqueOrThrow({ where: { id: user.id } })).recoveryCodes;
    expect(kept.some((h) => fresh.includes(h))).toBe(false);
    await clearCodeFailures(user.id);
  });
});

describe("turning it on and off", () => {
  it("turns on only with a code from the new secret, and seals the secret", async () => {
    const user = await person();
    const secret = newTotpSecret();
    expect((await checkSetupCode(user.id, secret, wrongCode(secret), null, "sign-in")).ok).toBe(false);
    const ok = await checkSetupCode(user.id, secret, codeAt(secret, totpStep()), null, "sign-in");
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const codes = await turnOn(user.id, secret, ok.step, null);
    const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.totpSecret).toMatch(/^v1:/);
    expect(row.totpSecret).not.toContain(secret);
    expect(row.totpLastStep).toBe(ok.step);
    expect(codes).toHaveLength(10);
    // A second submit of the same setup (another tab) changes nothing: the codes shown stay valid.
    expect(await turnOn(user.id, newTotpSecret(), ok.step, null)).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).totpSecret).toBe(row.totpSecret);
    // The code used to turn it on does not sign in afterwards.
    expect((await checkCode(user.id, codeAt(secret, ok.step), null, "sign-in")).ok).toBe(false);
    expect(await db.emailMessage.count({ where: { entityType: "User", entityId: user.id, subject: "Two-factor sign-in is on" } })).toBe(1);
    await clearCodeFailures(user.id);
  });

  it("is reset by an administrator: everything cleared, the person signed out and told", async () => {
    const { user } = await enrolled();
    const admin = await person("TECHNICIAN");
    await db.session.create({ data: { userId: user.id, tokenHash: `p164-${user.id}`, expiresAt: new Date(Date.now() + 3600_000) } });
    await turnOff(user.id, { actorId: admin.id, ip: null });
    const row = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row).toMatchObject({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] });
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "two_factor.reset", entityId: user.id, actorId: admin.id } })).toBe(1);
    expect(await db.emailMessage.count({ where: { entityType: "User", entityId: user.id, subject: "Two-factor sign-in was reset" } })).toBe(1);
  });
});

describe("the half-finished sign-in", () => {
  it("opens only while fresh, and its fingerprint changes with the password or two-factor", async () => {
    const { user: created } = await enrolled();
    const user = await db.user.findUniqueOrThrow({ where: { id: created.id } });
    const fp = accountFingerprint(user);
    const at = Date.now();
    const cookie = sealPending({ u: user.id, at, next: "/requests", fp });
    expect(openPending(cookie)).toMatchObject({ u: user.id, next: "/requests" });
    expect(openPending(cookie, at + 11 * 60_000)).toBeNull();
    expect(openPending("v1:forged")).toBeNull();
    expect(openPending(undefined)).toBeNull();

    // Before two-factor was on, the account had another fingerprint.
    expect(accountFingerprint(created)).not.toBe(fp);
    await db.user.update({ where: { id: user.id }, data: { passwordHash: "y" } });
    const newPassword = accountFingerprint(await db.user.findUniqueOrThrow({ where: { id: user.id } }));
    expect(newPassword).not.toBe(fp);
    await turnOff(user.id, { actorId: user.id, ip: null });
    expect(accountFingerprint(await db.user.findUniqueOrThrow({ where: { id: user.id } }))).not.toBe(newPassword);
  });

  it("keeps a secret being set up for its owner only, for 15 minutes", () => {
    const at = Date.now();
    const sealed = sealSetup({ u: "me", at, secret: "JBSWY3DPEHPK3PXP" });
    expect(openSetup(sealed, "me")).toBe("JBSWY3DPEHPK3PXP");
    expect(openSetup(sealed, "someone-else")).toBeNull();
    expect(openSetup(sealed, "me", at + 16 * 60_000)).toBeNull();
  });
});

describe("the Setup rule", () => {
  it("asks those it covers to set it up, and those who use it for a code", async () => {
    const requester = await person("REQUESTER");
    const technician = await person("TECHNICIAN", "Technician");
    const admin = await person("TECHNICIAN", "Administrator");
    const stages = async () => [await stageFor(requester), await stageFor(technician), await stageFor(admin)];

    expect(await stages()).toEqual(["none", "none", "none"]);
    await saveSetting("twoFactor", { required: "admins" });
    expect(await stages()).toEqual(["none", "none", "enrol"]);
    await saveSetting("twoFactor", { required: "technicians" });
    expect(await stages()).toEqual(["none", "enrol", "enrol"]);
    await saveSetting("twoFactor", { required: "everyone" });
    expect(await stages()).toEqual(["enrol", "enrol", "enrol"]);
    expect(await requiredForUser(requester.id, "REQUESTER")).toBe(true);

    // Someone who uses it is asked for a code whatever the rule.
    await saveSetting("twoFactor", { required: "none" });
    await turnOn(requester.id, newTotpSecret(), totpStep(), null);
    expect(await stageFor(await db.user.findUniqueOrThrow({ where: { id: requester.id } }))).toBe("verify");
  });
});
