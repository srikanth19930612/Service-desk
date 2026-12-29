// Phase 515: someone who signs in with Microsoft sets up their phone app by signing in at Microsoft
// once more, instead of typing a desk password they never use. Goes through the real routes and the
// form's action, against a stand-in for Microsoft that signs ID tokens with a key made here.
//
// What must hold: only a sign-in that really happened after the start counts (the signed auth_time
// claim; a browser that is still signed in at Microsoft gets a new token without being asked), only
// the Microsoft user linked to the account, only in the session that started it. And a box left
// empty is not a wrong password.
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmSetup, startSetup } from "@/app/account/two-factor-actions";
import { GET as callback } from "@/app/auth/entra/callback/route";
import { GET as confirmStart } from "@/app/auth/entra/confirm/route";
import { GET as signInStart } from "@/app/auth/entra/start/route";
import { forgetEntraKeys } from "@/lib/auth/entra";
import { hashPassword } from "@/lib/auth/password";
import { hashToken } from "@/lib/auth/session-token";
import { base32Decode, totpCode, totpStep } from "@/lib/auth/totp";
import { openSetup } from "@/lib/auth/two-factor";
import { db } from "@/lib/db";
import { sealSecret } from "@/lib/secret-box";
import { getSetting, saveSetting } from "@/lib/settings";

const jar = vi.hoisted(() => ({ cookies: new Map<string, string>(), headers: {} as Record<string, string> }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.cookies.has(name) ? { name, value: jar.cookies.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.cookies.set(name, value),
    delete: (c: string | { name: string }) => void jar.cookies.delete(typeof c === "string" ? c : c.name),
  }),
  headers: async () => new Headers(jar.headers),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@p515.int.test";
const TENANT = "0f0f0f0f-5151-2222-3333-444444444444";
const CLIENT = "c1c1c1c1-5151-bbbb-cccc-dddddddddddd";
const KEY = Buffer.alloc(32, 15).toString("base64");
const PASSWORD = "Desk-pass-P515-1";
const SESSION = "sd_session";
const SETUP = "sd_2fa_setup";
const envBefore = { key: process.env.SETTINGS_SECRET_KEY, login: process.env.MICROSOFT_LOGIN_URL };

let server: Server;
let base = "";
let privateKey: KeyObject;
let jwk: Record<string, unknown>;
let nextToken = "";
let settingsBefore: Awaited<ReturnType<typeof getSetting<"entraSignIn">>>;
let n = 0;

const nowS = () => Math.floor(Date.now() / 1000);
const oid = (i: number) => `51500000-0000-4000-8000-${String(i).padStart(12, "0")}`;

function idToken(claims: Record<string, unknown>) {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  // iat is always fresh, as in a real token given out without asking for anything.
  const body = { iss: `${base}/${TENANT}/v2.0`, aud: CLIENT, tid: TENANT, exp: nowS() + 3600, nbf: nowS() - 10, iat: nowS(), ver: "2.0", ...claims };
  const data = `${enc({ alg: "RS256", kid: "k1", typ: "JWT" })}.${enc(body)}`;
  return `${data}.${sign("RSA-SHA256", Buffer.from(data), privateKey).toString("base64url")}`;
}

/** The claims that say who signed in. */
const as = (u: { entraOid: string | null; email: string }) => ({ oid: u.entraOid, preferred_username: u.email.toUpperCase() });

const redirected = (p: Promise<unknown>) =>
  p.then(
    () => "stayed",
    (e: Error) => (e.message.startsWith("REDIRECT:") ? e.message.slice("REDIRECT:".length) : Promise.reject(e)),
  );

/** A technician linked to a Microsoft user, signed in in this browser. */
async function person(o: { linked?: boolean; password?: boolean } = {}) {
  const i = ++n;
  const user = await db.user.create({
    data: {
      email: `u${i}-${Date.now()}${MARK}`,
      name: "P515 Person",
      userType: "TECHNICIAN",
      entraOid: o.linked === false ? null : oid(i),
      passwordHash: o.password === false ? null : await hashPassword(PASSWORD),
    },
  });
  await signInHere(user.id);
  return user;
}

async function signInHere(userId: string) {
  const token = `p515-${userId}-${Math.random()}`;
  await db.session.create({ data: { tokenHash: hashToken(token), userId, expiresAt: new Date(Date.now() + 3600_000) } });
  jar.cookies.set(SESSION, token);
  return token;
}

/** Presses the button, signs in at the stand-in with these claims, and comes back. */
async function throughMicrosoft(claims: Record<string, unknown>, between: () => Promise<unknown> | unknown = () => undefined) {
  const to = new URL(await redirected(confirmStart()));
  nextToken = idToken({ nonce: to.searchParams.get("nonce"), ...claims });
  await between();
  const back = await redirected(callback(new Request(`https://desk.example/auth/entra/callback?code=the-code&state=${to.searchParams.get("state")}`)));
  return { to, back };
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const codeNow = (userId: string) => totpCode(base32Decode(openSetup(jar.cookies.get(SETUP), userId)!), totpStep());
const isOn = async (userId: string) => Boolean((await db.user.findUniqueOrThrow({ where: { id: userId } })).totpEnabledAt);
const wrongTries = (userId: string) => db.authAttempt.count({ where: { kind: "login-code", ip: userId } });

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.authAttempt.deleteMany({ where: { ip: { in: ids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: ids } } });
  await db.session.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  process.env.SETTINGS_SECRET_KEY = KEY;
  await cleanup();
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  privateKey = pair.privateKey;
  jwk = { ...(pair.publicKey.export({ format: "jwk" }) as Record<string, unknown>), kid: "k1", use: "sig" };
  server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const answer = path.endsWith("/discovery/v2.0/keys") ? { keys: [jwk] } : path.endsWith("/oauth2/v2.0/token") ? { id_token: nextToken, token_type: "Bearer" } : null;
    res.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" }).end(JSON.stringify(answer ?? {}));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.MICROSOFT_LOGIN_URL = base;
  settingsBefore = await getSetting("entraSignIn");
  await saveSetting("entraSignIn", { ...settingsBefore, enabled: true, tenant: TENANT, clientId: CLIENT, secret: sealSecret("the-secret"), createUsers: false, passwordSignIn: "everyone" });
});

beforeEach(() => {
  forgetEntraKeys();
  jar.cookies.clear();
  jar.headers = {};
});

afterAll(async () => {
  await saveSetting("entraSignIn", settingsBefore);
  if (envBefore.key === undefined) delete process.env.SETTINGS_SECRET_KEY;
  else process.env.SETTINGS_SECRET_KEY = envBefore.key;
  if (envBefore.login === undefined) delete process.env.MICROSOFT_LOGIN_URL;
  else process.env.MICROSOFT_LOGIN_URL = envBefore.login;
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  forgetEntraKeys();
  await cleanup();
  await db.$disconnect();
});

describe("confirming with Microsoft instead of a desk password", () => {
  it("asks Microsoft for a new sign-in, and the usual sign-in still only for the account", async () => {
    const me = await person();
    const { to } = await throughMicrosoft({ oid: "none" });
    expect(to.searchParams.get("prompt")).toBe("login");
    // Asked for by name: someone with two accounts would else be offered the one used last.
    expect(to.searchParams.get("login_hint")).toBe(me.email);
    const usual = new URL(await redirected(signInStart(new Request("https://desk.example/auth/entra/start"))));
    expect(usual.searchParams.get("prompt")).toBe("select_account");
    expect(usual.searchParams.has("login_hint")).toBe(false);
  });

  it("then the code from the app is enough: no password is asked", async () => {
    const me = await person();
    const { back } = await throughMicrosoft({ ...as(me), auth_time: nowS() });
    expect(back).toBe("/account#two-factor");
    // Still the same session, not a new sign-in.
    expect(await db.session.count({ where: { userId: me.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: me.id, action: "login.entra" } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: me.id, action: "two_factor.microsoft_confirmed" } })).toBe(1);

    expect((await confirmSetup(undefined, form({ code: codeNow(me.id) })))?.codes).toHaveLength(10);
    expect(await isOn(me.id)).toBe(true);
    // Used up: it does not stay behind in the browser.
    expect(jar.cookies.has(SETUP)).toBe(false);
  });

  it("a wrong code is still refused and counted", async () => {
    const me = await person();
    await throughMicrosoft({ ...as(me), auth_time: nowS() });
    const right = codeNow(me.id);
    const wrong = right === "000000" ? "000001" : "000000";
    expect((await confirmSetup(undefined, form({ code: wrong })))?.error).toContain("That code is not right.");
    expect(await wrongTries(me.id)).toBe(1);
    expect(await isOn(me.id)).toBe(false);
  });
});

describe("what does not count as confirming", () => {
  it.each([
    ["no auth_time in the token", () => ({}), "no_auth_time"],
    ["a sign-in from before the button was pressed", () => ({ auth_time: nowS() - 3600 }), "not_fresh"],
    ["a sign-in two minutes before", () => ({ auth_time: nowS() - 120 }), "not_fresh"],
    ["an auth_time that is not a number", () => ({ auth_time: String(nowS()) }), "no_auth_time"],
    ["an auth_time in the future", () => ({ auth_time: nowS() + 3600 }), "not_fresh"],
  ])("%s", async (_why, claims, code) => {
    const me = await person();
    const { back } = await throughMicrosoft({ ...as(me), ...claims() });
    expect(back).toBe(`/account?confirm=${code}#two-factor`);
    expect(jar.cookies.has(SETUP)).toBe(false);
  });

  it("another Microsoft account: nothing is linked and nobody is signed in", async () => {
    const other = await person();
    const me = await person();
    const { back } = await throughMicrosoft({ ...as(other), auth_time: nowS() });
    expect(back).toBe("/account?confirm=other_account#two-factor");
    expect(jar.cookies.has(SETUP)).toBe(false);
    expect((await db.user.findUniqueOrThrow({ where: { id: me.id } })).entraOid).toBe(me.entraOid);
    expect(await db.session.count({ where: { userId: other.id } })).toBe(1);
  });

  // An email address can be given to someone else later; the object ID never is.
  it("another Microsoft user who has this account's email address now", async () => {
    const me = await person();
    const { back } = await throughMicrosoft({ ...as(me), oid: oid(999_999), auth_time: nowS() });
    expect(back).toBe("/account?confirm=other_account#two-factor");
    expect(jar.cookies.has(SETUP)).toBe(false);
  });

  // A session left open can link any Microsoft account (SEC-21 mails the owner, but does not stop it).
  // Such a link must not be enough to put another phone on the account.
  it("the linked Microsoft account, when it is not the one with this account's email", async () => {
    const me = await person();
    const { back } = await throughMicrosoft({ ...as(me), preferred_username: `stranger${MARK}`, auth_time: nowS() });
    expect(back).toBe("/account?confirm=other_account#two-factor");
    expect(jar.cookies.has(SETUP)).toBe(false);
  });

  it("an answer that comes back while someone else is signed in here", async () => {
    const other = await person();
    const me = await person();
    const { back } = await throughMicrosoft({ ...as(me), auth_time: nowS() }, () => signInHere(other.id));
    expect(back).toBe("/account?confirm=state#two-factor");
    expect(jar.cookies.has(SETUP)).toBe(false);
  });

  it("a confirmation carried to another session of the same person: the password is asked", async () => {
    const me = await person();
    await throughMicrosoft({ ...as(me), auth_time: nowS() });
    const code = codeNow(me.id);
    await signInHere(me.id);
    expect((await confirmSetup(undefined, form({ code })))?.error).toContain("service desk password");
    expect(await isOn(me.id)).toBe(false);
  });

  it("a set-up started the usual way, even if the form claims otherwise", async () => {
    const me = await person();
    await startSetup();
    expect((await confirmSetup(undefined, form({ code: codeNow(me.id), confirmed: "true", ms: "1" })))?.error).toContain("service desk password");
    expect(await isOn(me.id)).toBe(false);
  });

  it("an ordinary sign-in with Microsoft", async () => {
    const me = await person();
    const to = new URL(await redirected(signInStart(new Request("https://desk.example/auth/entra/start"))));
    nextToken = idToken({ nonce: to.searchParams.get("nonce"), ...as(me), auth_time: nowS() });
    expect(await redirected(callback(new Request(`https://desk.example/auth/entra/callback?code=c&state=${to.searchParams.get("state")}`)))).toBe("/");
    expect(jar.cookies.has(SETUP)).toBe(false);
  });
});

describe("who can start it", () => {
  it("not from another site, not signed out, not an account without a Microsoft link", async () => {
    expect(await redirected(confirmStart())).toBe("/login");
    await person();
    jar.headers = { "sec-fetch-site": "cross-site" };
    expect(await redirected(confirmStart())).toBe("/account?confirm=state#two-factor");
    jar.headers = {};
    await person({ linked: false });
    expect(await redirected(confirmStart())).toBe("/account#microsoft");
  });
});

describe("the password way", () => {
  it("still works, and an empty box is not a wrong try", async () => {
    const me = await person();
    await startSetup();
    expect((await confirmSetup(undefined, form({ password: "", code: codeNow(me.id) })))?.error).toBe("Enter your service desk password. It is not your Microsoft password.");
    expect((await confirmSetup(undefined, form({ password: PASSWORD, code: " " })))?.error).toBe("Enter the code from the app.");
    expect(await wrongTries(me.id)).toBe(0);

    expect((await confirmSetup(undefined, form({ password: "not-it", code: codeNow(me.id) })))?.error).toContain("password is not right");
    expect(await wrongTries(me.id)).toBe(1);
    expect((await confirmSetup(undefined, form({ password: PASSWORD, code: codeNow(me.id) })))?.codes).toHaveLength(10);
    expect(await isOn(me.id)).toBe(true);
  });

  it("an account without a password sets it up with the code alone, as before", async () => {
    const me = await person({ password: false });
    await startSetup();
    expect((await confirmSetup(undefined, form({ code: codeNow(me.id) })))?.codes).toHaveLength(10);
  });
});
