// Security review 2026-12-12, SEC-31: an account a two-factor rule covers, but not yet set up, set
// the app up at its next sign-in with the password alone: whoever had the password first bound
// their own phone, and the owner heard of it afterwards. Now the owner is mailed a code that must
// be typed first; only then is the app's secret made and shown. Setup mails are limited, an older
// half-finished sign-in cannot set up, and without outgoing mail nobody sets up at sign-in.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { login } from "@/app/login/actions";
import { submitCode } from "@/app/login/two-factor/actions";
import TwoFactorPage from "@/app/login/two-factor/page";
import { renderToStaticMarkup } from "react-dom/server";
import { base32Decode, newTotpSecret, totpCode, totpStep } from "@/lib/auth/totp";
import { accountFingerprint, openPending, PENDING_COOKIE, sealPending, SETUP_MAIL_LIMIT, SETUP_MAIL_SUBJECT } from "@/lib/auth/two-factor";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";

const state = vi.hoisted(() => ({ jar: new Map<string, string>(), mail: true }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (state.jar.has(name) ? { name, value: state.jar.get(name)! } : undefined),
    set: (name: string, value: string) => void state.jar.set(name, value),
    delete: (arg: string | { name: string }) => void state.jar.delete(typeof arg === "string" ? arg : arg.name),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.31" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
// Whether outgoing mail is set up is the test's choice; the mails themselves are only queued.
vi.mock("@/lib/mail/config", async (original) => ({
  ...(await original<typeof import("@/lib/mail/config")>()),
  outgoingConfig: async () => (state.mail ? { kind: "smtp", source: "env", host: "mail.test", port: 587, security: "auto", user: null, password: null, from: "sd@test", address: "sd@test" } : null),
}));

const MARK = "@sec31.int.test";
const IP = "198.51.100.31";
const PASSWORD = "Right-pass-SEC31";
const KEY = Buffer.alloc(32, 31).toString("base64");
const keyBefore = process.env.SETTINGS_SECRET_KEY;
const proxyBefore = process.env.TRUSTED_PROXY_COUNT;
let ruleBefore: Awaited<ReturnType<typeof getSetting<"twoFactor">>>;
let n = 0;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.authAttempt.deleteMany({ where: { OR: [{ ip: IP }, { ip: { in: ids } }, ...ids.map((id) => ({ ip: { startsWith: `${id}|` } }))] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: ids } } });
  await db.session.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const tech = async () =>
  db.user.create({ data: { email: `tech${++n}-${Date.now()}${MARK}`, name: "SEC31 Tech", userType: "TECHNICIAN", passwordHash: await bcrypt.hash(PASSWORD, 4) } });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
/** Runs a server action that may end in a redirect; returns its state or "→ <url>". */
const run = <T,>(p: Promise<T>) => p.then((v) => v as T | string, (e: Error) => (e.message.startsWith("REDIRECT:") ? `→ ${e.message.slice(9)}` : Promise.reject(e)));
const signIn = (email: string) => run(login(undefined, form({ email, password: PASSWORD })));
const pending = () => openPending(state.jar.get(PENDING_COOKIE));
const setupMails = (userId: string) => db.emailMessage.findMany({ where: { entityType: "User", entityId: userId, subject: SETUP_MAIL_SUBJECT }, select: { textBody: true }, orderBy: { createdAt: "asc" } });
/** The sign-in page as the browser would get it now. */
const page = async () => renderToStaticMarkup(await TwoFactorPage());
const mailedCode = (text: string | null) => text!.match(/(\d{4}) (\d{4})/)!.slice(1).join("");

beforeAll(async () => {
  process.env.SETTINGS_SECRET_KEY = KEY;
  process.env.TRUSTED_PROXY_COUNT = "1";
  ruleBefore = await getSetting("twoFactor");
  await cleanup();
});

afterAll(async () => {
  await saveSetting("twoFactor", ruleBefore);
  await cleanup();
  process.env.SETTINGS_SECRET_KEY = keyBefore;
  if (proxyBefore === undefined) delete process.env.TRUSTED_PROXY_COUNT;
  else process.env.TRUSTED_PROXY_COUNT = proxyBefore;
});

beforeEach(async () => {
  await saveSetting("twoFactor", { required: "technicians" });
  state.jar.clear();
  state.mail = true;
});

describe("SEC-31: setting the app up at sign-in needs the owner's mail as well as the password", () => {
  it("the password step mails a code and makes no secret; only the mailed code reveals one, and then the app's code turns it on", async () => {
    const user = await tech();
    expect(await signIn(user.email)).toBe("→ /login/two-factor");
    expect(pending()).toMatchObject({ u: user.id });
    expect(pending()?.cand).toBeUndefined();
    expect(pending()?.mc).toMatch(/^[0-9a-f]{64}$/);
    const mails = await setupMails(user.id);
    expect(mails).toHaveLength(1);
    expect(mails[0].textBody).toContain("knows your password");
    // The page asks for the mailed code and shows no key or QR code.
    const asking = await page();
    expect(asking).toContain("we have emailed a code to");
    expect(asking).toContain("Code from the email");
    expect(asking).not.toContain("setup-key");
    expect(asking).not.toContain("QR code");

    // The app's code cannot be typed yet: there is no secret to set up.
    expect(await run(submitCode(undefined, form({ code: "000000" })))).toEqual({ error: expect.stringContaining("That code is not right") });
    expect(pending()?.cand).toBeUndefined();

    const code = mailedCode(mails[0].textBody);
    expect(await run(submitCode(undefined, form({ code: `${code.slice(0, 4)} ${code.slice(4)}` })))).toBe("→ /login/two-factor");
    const proved = pending()!;
    expect(proved).toMatchObject({ mailed: true });
    expect(proved.cand).toMatch(/^[A-Z2-7]+$/);
    // Only now does the page show the key to set the app up.
    const setup = await page();
    expect(setup).toContain('data-testid="setup-key"');
    expect(setup).toContain("Code from the app");

    const result = await run(submitCode(undefined, form({ code: totpCode(base32Decode(proved.cand!), totpStep()) })));
    expect(result).toMatchObject({ codes: expect.any(Array) });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).totpEnabledAt).not.toBeNull();
  });

  it("a half-finished sign-in from before the change, with a secret but no mailed code, cannot set up", async () => {
    const user = await tech();
    const secret = newTotpSecret();
    state.jar.set(PENDING_COOKIE, sealPending({ u: user.id, at: Date.now(), next: null, fp: accountFingerprint(user), cand: secret }));
    await expect(page()).rejects.toThrow("REDIRECT:/login");
    expect(await run(submitCode(undefined, form({ code: totpCode(base32Decode(secret), totpStep()) })))).toMatchObject({ expired: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).totpSecret).toBeNull();
  });

  it(`setup mails stop after ${SETUP_MAIL_LIMIT.max} in ${SETUP_MAIL_LIMIT.minutes} minutes`, async () => {
    const user = await tech();
    for (let i = 0; i < SETUP_MAIL_LIMIT.max; i++) expect(await signIn(user.email)).toBe("→ /login/two-factor");
    state.jar.clear();
    expect(await signIn(user.email)).toEqual({ error: expect.stringContaining("Setup codes were mailed to you") });
    expect(await setupMails(user.id)).toHaveLength(SETUP_MAIL_LIMIT.max);
    expect(state.jar.has(PENDING_COOKIE)).toBe(false);
  });

  it("without outgoing mail nobody sets up at sign-in: the password signs in, and that is audited", async () => {
    state.mail = false;
    const user = await tech();
    expect(await signIn(user.email)).toBe("→ /");
    expect(await setupMails(user.id)).toHaveLength(0);
    const entry = await db.auditLog.findFirst({ where: { entityId: user.id, action: "login.two_factor_unavailable" } });
    expect(entry?.changes).toMatchObject({ reason: "no outgoing mail" });
  });
});
