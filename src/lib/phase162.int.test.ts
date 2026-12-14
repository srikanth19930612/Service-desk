// Phase 162: signing in with Microsoft Entra ID, against a stand-in for Microsoft's token and
// key endpoints that signs ID tokens with a key pair made here. Covers the token checks, the
// account link by object ID, guests, accounts already linked, turned off or missing, the state
// cookie, and the Setup rules for the client secret. SEC-21: which accounts link by user name, and
// the link from My account.
import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { forgetEntraKeys } from "@/lib/auth/entra";
import { completeEntraSignIn } from "@/lib/auth/entra-flow";
import { entraConfig, saveEntraSignIn } from "@/lib/auth/entra-settings";
import { db } from "@/lib/db";
import { sealSecret } from "@/lib/secret-box";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p162.int.test";
const TENANT = "0f0f0f0f-1111-2222-3333-444444444444";
const CLIENT = "c1c1c1c1-aaaa-bbbb-cccc-dddddddddddd";
const KEY = Buffer.alloc(32, 9).toString("base64");
const envBefore = { key: process.env.SETTINGS_SECRET_KEY, login: process.env.MICROSOFT_LOGIN_URL };

let server: Server;
let base = "";
let privateKey: KeyObject;
let jwk: Record<string, unknown>;
let keyFetches = 0;
/** What the stand-in's token endpoint answers next. */
let tokenAnswer: { status: number; body: Record<string, unknown> } = { status: 200, body: {} };
let lastTokenForm: URLSearchParams | null = null;
let settingsBefore: Awaited<ReturnType<typeof getSetting<"entraSignIn">>>;

const iss = () => `${base}/${TENANT}/v2.0`;
const oid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function idToken(claims: Record<string, unknown>, header: Record<string, unknown> = { alg: "RS256", kid: "k1", typ: "JWT" }, key = privateKey) {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = { iss: iss(), aud: CLIENT, tid: TENANT, exp: now + 3600, nbf: now - 10, iat: now, nonce: "the-nonce", ver: "2.0", ...claims };
  const data = `${enc(header)}.${enc(body)}`;
  return `${data}.${header.alg === "none" ? "" : sign("RSA-SHA256", Buffer.from(data), key).toString("base64url")}`;
}

const cookie = (over: Record<string, unknown> = {}) => sealSecret(JSON.stringify({ state: "the-state", nonce: "the-nonce", verifier: "the-verifier", next: "/requests", at: Date.now(), ...over }));
const query = (over: Record<string, string> = {}) => new URLSearchParams({ state: "the-state", code: "the-code", ...over });

async function attempt(token: string, opts: { createUsers?: boolean; q?: URLSearchParams; c?: string; session?: string | null } = {}) {
  tokenAnswer = { status: 200, body: { id_token: token, token_type: "Bearer" } };
  const config = { tenant: TENANT, clientId: CLIENT, secret: "the-secret", redirectUri: "https://desk.example/auth/entra/callback", createUsers: opts.createUsers ?? false };
  try {
    return { ok: await completeEntraSignIn(opts.q ?? query(), opts.c ?? cookie(), config, "203.0.113.5", opts.session ?? null) };
  } catch (err) {
    return { code: (err as { code?: string }).code ?? String(err), message: (err as Error).message };
  }
}

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: users.map((u) => u.id) } }, { entityId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await db.role.deleteMany({ where: { name: { startsWith: "P162 " } } });
}

beforeAll(async () => {
  await cleanup();
  settingsBefore = await getSetting("entraSignIn");
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  privateKey = pair.privateKey;
  jwk = { ...(pair.publicKey.export({ format: "jwk" }) as Record<string, unknown>), kid: "k1", use: "sig" };
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === `/${TENANT}/discovery/v2.0/keys`) {
      keyFetches++;
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    if (url.pathname === `/${TENANT}/oauth2/v2.0/token` && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        lastTokenForm = new URLSearchParams(body);
        res.writeHead(tokenAnswer.status, { "Content-Type": "application/json" }).end(JSON.stringify(tokenAnswer.body));
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.MICROSOFT_LOGIN_URL = base;
  process.env.SETTINGS_SECRET_KEY = KEY;
});

beforeEach(() => forgetEntraKeys());

afterAll(async () => {
  await saveSetting("entraSignIn", settingsBefore);
  process.env.SETTINGS_SECRET_KEY = envBefore.key;
  if (envBefore.login === undefined) delete process.env.MICROSOFT_LOGIN_URL;
  else process.env.MICROSOFT_LOGIN_URL = envBefore.login;
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  forgetEntraKeys();
  await cleanup();
  await db.$disconnect();
});

describe("a sign-in that checks out", () => {
  it("links the account by its Entra user name once, then knows it by object ID alone", async () => {
    // A requester: technicians and administrators are not linked by user name (SEC-21, below).
    const user = await db.user.create({ data: { email: `ana${MARK}`, name: "P162 Ana", userType: "REQUESTER" } });
    const first = await attempt(idToken({ oid: oid(1), preferred_username: `ANA${MARK}`, name: "Ana" }));
    expect(first.ok).toMatchObject({ id: user.id, userType: "REQUESTER", linked: true, link: false, next: "/requests" });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).entraOid).toBe(oid(1));
    // The code went back with the PKCE verifier and the secret.
    expect(Object.fromEntries(lastTokenForm!)).toMatchObject({ grant_type: "authorization_code", code: "the-code", code_verifier: "the-verifier", client_id: CLIENT, client_secret: "the-secret" });

    // Renamed in Entra: still the same account, by object ID.
    const again = await attempt(idToken({ oid: oid(1), preferred_username: `ana.renamed${MARK}` }));
    expect(again.ok).toMatchObject({ id: user.id, linked: false });
    expect(await db.auditLog.count({ where: { entityId: user.id, action: { in: ["login.entra", "user.entra_linked"] } } })).toBe(3);
  });

  it("creates a requester only when Setup allows it, and never links by the email claim", async () => {
    const off = await attempt(idToken({ oid: oid(2), preferred_username: `newcomer${MARK}` }));
    expect(off.code).toBe("no_account");
    // A user whose email claim names an existing account, but whose user name does not.
    await db.user.create({ data: { email: `boss${MARK}`, name: "P162 Boss", userType: "TECHNICIAN" } });
    const byEmail = await attempt(idToken({ oid: oid(3), preferred_username: `someone.else${MARK}`, email: `boss${MARK}` }));
    expect(byEmail.code).toBe("no_account");

    const on = await attempt(idToken({ oid: oid(2), preferred_username: `newcomer${MARK}`, name: "New Comer" }), { createUsers: true });
    const made = await db.user.findUniqueOrThrow({ where: { email: `newcomer${MARK}` }, include: { roles: { include: { role: true } } } });
    expect(on.ok).toMatchObject({ id: made.id, userType: "REQUESTER", created: true });
    expect([made.userType, made.entraOid, made.name, made.passwordHash]).toEqual(["REQUESTER", oid(2), "New Comer", null]);
    expect(made.roles.map((r) => r.role.name)).toEqual(["Requester"]);
  });
});

describe("refused", () => {
  it("a token for another application, issuer or tenant, an old one, or one for another sign-in", async () => {
    const u = { oid: oid(9), preferred_username: `ana${MARK}` };
    for (const [why, claims] of [
      ["audience", { aud: "99999999-9999-9999-9999-999999999999" }],
      ["issuer", { iss: `${base}/common/v2.0` }],
      ["tenant", { tid: "22222222-2222-2222-2222-222222222222" }],
      ["expired", { exp: Math.floor(Date.now() / 1000) - 3600 }],
      ["nonce", { nonce: "another" }],
      ["no oid", { oid: undefined }],
    ] as const) {
      const r = await attempt(idToken({ ...u, ...claims }));
      expect(r.code, why).toBe("token");
    }
  });

  it("an unsigned token, one signed by another key, and one naming an unknown key (fetched once more)", async () => {
    const u = { oid: oid(1), preferred_username: `ana${MARK}` };
    expect((await attempt(idToken(u, { alg: "none", kid: "k1" }))).code).toBe("token");
    expect((await attempt(idToken(u, { alg: "HS256", kid: "k1" }))).code).toBe("token");
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    expect((await attempt(idToken(u, undefined, other))).message).toMatch(/signature/);
    const before = keyFetches;
    expect((await attempt(idToken(u, { alg: "RS256", kid: "rotated" }))).message).toMatch(/unknown key/);
    // The keys were cached by the attempts above: an unknown key fetches them once more, no more.
    expect(keyFetches - before).toBe(1);
  });

  it("guests, accounts turned off, and accounts linked to another Microsoft user", async () => {
    expect((await attempt(idToken({ oid: oid(4), preferred_username: `ana${MARK}`, idp: "https://sts.windows.net/33333333-3333-3333-3333-333333333333/" }))).code).toBe("guest");

    await db.user.create({ data: { email: `off${MARK}`, name: "P162 Off", userType: "REQUESTER", isActive: false } });
    expect((await attempt(idToken({ oid: oid(5), preferred_username: `off${MARK}` }))).code).toBe("disabled");

    // ana is linked to oid(1): another Entra user with her old user name cannot take the account.
    const taken = await attempt(idToken({ oid: oid(6), preferred_username: `ana${MARK}` }));
    expect(taken.code).toBe("linked_elsewhere");
    expect((await db.user.findUniqueOrThrow({ where: { email: `ana${MARK}` } })).entraOid).toBe(oid(1));
  });

  it("an answer that does not belong to a sign-in started here, a cancelled one, and a refused secret", async () => {
    const token = idToken({ oid: oid(1), preferred_username: `ana${MARK}` });
    expect((await attempt(token, { q: query({ state: "forged" }) })).code).toBe("state");
    expect((await attempt(token, { c: "v1:garbage" })).code).toBe("state");
    expect((await attempt(token, { c: cookie({ at: Date.now() - 11 * 60_000 }) })).code).toBe("state");
    expect((await attempt(token, { q: new URLSearchParams({ state: "the-state", error: "access_denied", error_description: "AADSTS65004: declined" }) })).code).toBe("cancelled");
    tokenAnswer = { status: 401, body: { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided." } };
    const config = { tenant: TENANT, clientId: CLIENT, secret: "wrong", redirectUri: "https://desk.example/auth/entra/callback", createUsers: false };
    await expect(completeEntraSignIn(query(), cookie(), config, null)).rejects.toMatchObject({ code: "config", message: expect.stringContaining("AADSTS7000215") });
  });
});

describe("SEC-21: who is linked by user name", () => {
  const mails = (userId: string) => db.emailMessage.count({ where: { entityType: "User", entityId: userId, subject: "Your account is linked to Microsoft" } });
  const setPasswords = async (passwordSignIn: "everyone" | "admins") => saveSetting("entraSignIn", { ...(await getSetting("entraSignIn")), passwordSignIn });

  it("never an administrator, nor a technician while passwords are for everyone; told apart in the audit trail", async () => {
    const role = await db.role.create({ data: { name: "P162 Setup", permissions: { create: [{ module: "admin.users", action: "manage" }] } } });
    const boss = await db.user.create({ data: { email: `breakglass${MARK}`, name: "P162 Break Glass", userType: "TECHNICIAN", passwordHash: "x", roles: { create: { roleId: role.id } } } });
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P162 Tech", userType: "TECHNICIAN" } });
    for (const mode of ["everyone", "admins"] as const) {
      await setPasswords(mode);
      // A tenant user made with the administrator's email as user name: refused, nothing linked.
      expect((await attempt(idToken({ oid: oid(20), preferred_username: `breakglass${MARK}` }))).code, mode).toBe("link_needed");
      expect((await db.user.findUniqueOrThrow({ where: { id: boss.id } })).entraOid, mode).toBeNull();
    }
    expect(await db.auditLog.count({ where: { entityId: boss.id, action: "login.entra_refused" } })).toBe(2);
    expect(await mails(boss.id)).toBe(0);

    await setPasswords("everyone");
    expect((await attempt(idToken({ oid: oid(21), preferred_username: `tech${MARK}` }))).code).toBe("link_needed");
    expect((await db.user.findUniqueOrThrow({ where: { id: tech.id } })).entraOid).toBeNull();
    // Passwords for administrators only: a plain technician could not sign in to link, so links, and is told.
    await setPasswords("admins");
    expect((await attempt(idToken({ oid: oid(21), preferred_username: `tech${MARK}` }))).ok).toMatchObject({ id: tech.id, linked: true });
    expect(await mails(tech.id)).toBe(1);
  });

  it("a requester is linked, and told by mail", async () => {
    await setPasswords("everyone");
    const req = await db.user.create({ data: { email: `req${MARK}`, name: "P162 Req", userType: "REQUESTER" } });
    expect((await attempt(idToken({ oid: oid(22), preferred_username: `req${MARK}` }))).ok).toMatchObject({ id: req.id, linked: true });
    expect(await mails(req.id)).toBe(1);
    // Signing in again links nothing and mails nothing.
    expect((await attempt(idToken({ oid: oid(22), preferred_username: `req${MARK}` }))).ok).toMatchObject({ id: req.id, linked: false });
    expect(await mails(req.id)).toBe(1);
  });

  it("links from My account: only the account that started it, still signed in, to a Microsoft user no one else has", async () => {
    const role = await db.role.findUniqueOrThrow({ where: { name: "P162 Setup" } });
    const owner = await db.user.create({ data: { email: `owner${MARK}`, name: "P162 Owner", userType: "TECHNICIAN", passwordHash: "x", roles: { create: { roleId: role.id } } } });
    const other = await db.user.create({ data: { email: `other${MARK}`, name: "P162 Other", userType: "TECHNICIAN" } });
    const linkCookie = (id: string) => cookie({ link: id, next: null });
    const token = idToken({ oid: oid(30), preferred_username: `owner.work${MARK}` });

    // Signed out, or signed in as someone else: refused.
    expect((await attempt(token, { c: linkCookie(owner.id), session: null })).code).toBe("state");
    expect((await attempt(token, { c: linkCookie(owner.id), session: other.id })).code).toBe("state");
    // A link cookie with a wrong field type is no cookie at all.
    expect((await attempt(token, { c: cookie({ link: 7 }), session: owner.id })).code).toBe("state");
    // A Microsoft user already linked to another desk account.
    expect((await attempt(idToken({ oid: oid(22), preferred_username: `owner${MARK}` }), { c: linkCookie(owner.id), session: owner.id })).code).toBe("oid_taken");
    expect((await db.user.findUniqueOrThrow({ where: { id: owner.id } })).entraOid).toBeNull();

    // The owner, signed in: linked (whatever the Microsoft user name), mailed, back to My account.
    expect((await attempt(token, { c: linkCookie(owner.id), session: owner.id })).ok).toMatchObject({ id: owner.id, linked: true, link: true, next: "/account" });
    expect((await db.user.findUniqueOrThrow({ where: { id: owner.id } })).entraOid).toBe(oid(30));
    expect(await mails(owner.id)).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: owner.id, action: "user.entra_linked" } })).toBe(1);
    // Then Microsoft sign-in opens it by object ID; and it cannot be moved to another Microsoft user.
    expect((await attempt(token)).ok).toMatchObject({ id: owner.id, linked: false });
    expect((await attempt(idToken({ oid: oid(31), preferred_username: `x${MARK}` }), { c: linkCookie(owner.id), session: owner.id })).code).toBe("linked_elsewhere");
  });
});

describe("Setup > Sign in with Microsoft", () => {
  it("keeps the secret sealed, only for the same tenant and application, and refuses to turn on half set up", async () => {
    const admin = await db.user.create({ data: { email: `admin${MARK}`, name: "P162 Admin", userType: "TECHNICIAN" } });
    await expect(saveEntraSignIn({ enabled: true, tenant: "contoso.onmicrosoft.com", clientId: CLIENT, secret: "x", createUsers: false, passwordSignIn: "everyone" }, admin.id)).rejects.toMatchObject({ fieldErrors: { tenant: [expect.stringContaining("GUID")] } });
    await expect(saveEntraSignIn({ enabled: true, tenant: TENANT, clientId: CLIENT, secret: "", createUsers: false, passwordSignIn: "everyone" }, admin.id)).rejects.toMatchObject({ fieldErrors: { secret: expect.any(Array) } });

    await saveEntraSignIn({ enabled: true, tenant: TENANT.toUpperCase(), clientId: CLIENT, secret: "the-secret", createUsers: true, passwordSignIn: "admins" }, admin.id);
    const saved = await getSetting("entraSignIn");
    expect(saved.secret?.startsWith("v1:")).toBe(true);
    expect(JSON.stringify(saved)).not.toContain("the-secret");
    expect(await entraConfig()).toMatchObject({ tenant: TENANT, clientId: CLIENT, secret: "the-secret", createUsers: true });

    // Kept when left empty for the same app; dropped for another one.
    await saveEntraSignIn({ enabled: true, tenant: TENANT, clientId: CLIENT, secret: "", createUsers: true, passwordSignIn: "admins" }, admin.id);
    expect((await entraConfig())?.secret).toBe("the-secret");
    await expect(saveEntraSignIn({ enabled: true, tenant: TENANT, clientId: "d2d2d2d2-aaaa-bbbb-cccc-dddddddddddd", secret: "", createUsers: true, passwordSignIn: "admins" }, admin.id)).rejects.toMatchObject({
      fieldErrors: { secret: [expect.stringContaining("changed")] },
    });
    const audit = await db.auditLog.findFirstOrThrow({ where: { entityType: "Setting.entraSignIn", actorId: admin.id }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(audit.changes)).not.toContain("the-secret");
  });
});
