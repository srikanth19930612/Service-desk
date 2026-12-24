// Phase 431: changing the vault key, against the database. With the new key in VAULT_KEY and the
// old one in VAULT_KEY_PREVIOUS everything keeps opening; "seal again" moves every kept value to
// the new key without changing a password; after that the old key is not needed; and a server
// holding the wrong key says so and destroys nothing.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { base32Decode, newTotpSecret, totpCode, totpStep } from "@/lib/auth/totp";
import { turnOn } from "@/lib/auth/two-factor";
import { db } from "@/lib/db";
import { vaultKeyCheck } from "@/lib/monitoring/checks";
import { sealedKeyId, vaultKeyId } from "@/lib/vault/box";
import { previousKeyFree, sealFailed, vaultKeyState } from "@/lib/vault/key-state";
import { changePassword, createCredential, LOCKED, resealVault, reveal, setNotes, unlockVault, VaultError, type VaultActor } from "@/lib/vault/service";

const MARK = "@p431.int.test";
const P = "INTP431 ";
const SETTINGS = Buffer.alloc(32, 9).toString("base64");
const OLD = randomBytes(32).toString("base64");
const NEW = randomBytes(32).toString("base64");
const WRONG = randomBytes(32).toString("base64");
const before = { settings: process.env.SETTINGS_SECRET_KEY, vault: process.env.VAULT_KEY, previous: process.env.VAULT_KEY_PREVIOUS };
const ALL = {};
const IMAGE = "node:24-bookworm-slim";
const haveImage = spawnSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" }).status === 0;
const facts = (over: Partial<Parameters<typeof vaultKeyCheck>[0]> = {}) => ({ on: true, previousHeld: false, waiting: 0, unverified: 0, unreadable: 0, sealFailed: 0, ...over });
let n = 0;

const keys = (current: string, previous?: string) => {
  process.env.VAULT_KEY = current;
  if (previous) process.env.VAULT_KEY_PREVIOUS = previous;
  else delete process.env.VAULT_KEY_PREVIOUS;
};
const put = (name: "SETTINGS_SECRET_KEY" | "VAULT_KEY" | "VAULT_KEY_PREVIOUS", value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.credentialEvent.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { label: { startsWith: P } }] } });
  await db.credential.deleteMany({ where: { systemName: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.authAttempt.deleteMany({ where: { ip: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

/** A technician with an authenticator set up and a session; `code()` is a code not used yet. */
async function keeper() {
  const user = await db.user.create({ data: { email: `k${++n}-${Date.now()}${MARK}`, name: `P431 Keeper ${n}`, userType: "TECHNICIAN", passwordHash: "x" } });
  const secret = newTotpSecret();
  await turnOn(user.id, secret, totpStep() - 3, null);
  const session = await db.session.create({ data: { tokenHash: randomBytes(16).toString("hex"), userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) } });
  const actor: VaultActor = { id: user.id, name: user.name, sessionId: session.id, ip: "203.0.113.9" };
  let step = totpStep() - 2;
  const code = () => totpCode(base32Decode(secret), ++step);
  return { user, actor, code };
}

const refusal = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof VaultError ? e : Promise.reject(e)));
/** Every sealed value of this test's logins, by where it is. */
async function mine() {
  const rows = await db.credential.findMany({ where: { systemName: { startsWith: P } }, select: { id: true, systemName: true, notesSealed: true, updatedAt: true, secrets: { select: { version: true, sealed: true } } } });
  const sealed = rows.flatMap((r) => [...r.secrets.map((s) => s.sealed), ...(r.notesSealed ? [r.notesSealed] : [])]);
  return { rows, sealed };
}

let k: Awaited<ReturnType<typeof keeper>>;
let firewall = "";
let recorder = "";

beforeAll(async () => {
  process.env.SETTINGS_SECRET_KEY = SETTINGS;
  keys(OLD);
  await cleanup();
  k = await keeper();
  expect(await unlockVault(k.actor, k.code())).toMatchObject({ ok: true });
  // Under the old key: two logins, one with notes and three passwords, one with a value from before values named their key.
  firewall = (await createCredential(k.actor, { systemName: `${P}firewall`, kind: "firewall", username: "admin", password: "First-Pass-1!", notes: "Enable password: 4711" }, null)).id;
  await changePassword(k.actor, firewall, "Second-Pass-2!", ALL);
  await changePassword(k.actor, firewall, "Third-Pass-3!", ALL);
  recorder = (await createCredential(k.actor, { systemName: `${P}recorder`, kind: "other", username: "root", password: "Recorder-Pass-9!" }, null)).id;
  const first = await db.credentialSecret.findFirstOrThrow({ where: { credentialId: recorder } });
  await db.credentialSecret.update({ where: { id: first.id }, data: { sealed: `vk1:${first.sealed.slice(`vk2:${vaultKeyId(OLD)}:`.length)}` } });
});

afterAll(async () => {
  await cleanup();
  put("SETTINGS_SECRET_KEY", before.settings);
  put("VAULT_KEY", before.vault);
  put("VAULT_KEY_PREVIOUS", before.previous);
  await db.$disconnect();
});

describe("changing the vault key", () => {
  it("keeps everything opening once the new key is in use and the old one is kept beside it", async () => {
    keys(NEW, OLD);
    expect(await reveal(k.actor, firewall, { what: "password" }, "SHOWN", ALL)).toBe("Third-Pass-3!");
    expect(await reveal(k.actor, firewall, { what: "password", version: 1 }, "SHOWN", ALL)).toBe("First-Pass-1!");
    expect(await reveal(k.actor, firewall, { what: "notes" }, "SHOWN", ALL)).toBe("Enable password: 4711");
    expect(await reveal(k.actor, recorder, { what: "password" }, "SHOWN", ALL)).toBe("Recorder-Pass-9!");
    // What is written from now on is sealed with the new key.
    await changePassword(k.actor, recorder, "Recorder-Pass-10!", ALL);
    const { sealed } = await mine();
    const by = (id: string) => sealed.filter((s) => sealedKeyId(s) === id).length;
    expect([by(vaultKeyId(NEW)!), by(vaultKeyId(OLD)!), by("")]).toEqual([1, 4, 1]);
    const state = (await vaultKeyState())!;
    expect(state).toMatchObject({ keyId: vaultKeyId(NEW), previousId: vaultKeyId(OLD) });
    expect(state.previous).toBe(4);
    expect(state.older).toBeGreaterThanOrEqual(1);
    // The previous key is not free to go while anything may still need it.
    expect(previousKeyFree(state)).toMatchObject({ free: false, why: expect.stringContaining("sealing again") });
  });

  it("seals every value again with the key in use, changing no password and no date, and only when unlocked", async () => {
    keys(NEW, OLD);
    const locked = await keeper();
    expect((await refusal(resealVault(locked.actor)))?.message).toBe(LOCKED);

    const was = await mine();
    const events = () => db.credentialEvent.count({ where: { label: { startsWith: P } } });
    const eventsBefore = await events();
    const done = await resealVault(k.actor);
    // Four the old key sealed and one from before keys were named; the one already under the new key is left.
    expect(done.resealed).toBe(5);
    expect(done.changedMeanwhile).toBe(0);
    const now = await mine();
    expect(now.sealed).toHaveLength(6);
    expect(now.sealed.every((s) => sealedKeyId(s) === vaultKeyId(NEW))).toBe(true);
    // Nobody changed these logins: their dates and their versions are what they were.
    expect(now.rows.map((r) => [r.systemName, r.updatedAt.getTime(), r.secrets.length]).sort()).toEqual(was.rows.map((r) => [r.systemName, r.updatedAt.getTime(), r.secrets.length]).sort());
    expect(await events()).toBe(eventsBefore);
    const logged = await db.auditLog.findFirst({ where: { actorId: k.user.id, action: "vault.resealed" }, orderBy: { createdAt: "desc" } });
    expect(logged?.changes).toMatchObject({ resealed: 5, keyId: vaultKeyId(NEW), complete: true });
    // The audit entry holds counts and the key's short name: no key and no password.
    expect(JSON.stringify(logged)).not.toMatch(/Pass-|4711/);
    const after = (await vaultKeyState())!;
    expect(after.previous).toBe(0);
    expect(after.lastSeal).toMatchObject({ unreadable: done.unreadable });

    // Again: nothing left to do.
    expect((await resealVault(k.actor)).resealed).toBe(0);
  });

  it("needs the old key no longer, and every password and note is what it was", async () => {
    keys(NEW);
    expect(await reveal(k.actor, firewall, { what: "password" }, "SHOWN", ALL)).toBe("Third-Pass-3!");
    expect(await reveal(k.actor, firewall, { what: "password", version: 2 }, "SHOWN", ALL)).toBe("Second-Pass-2!");
    expect(await reveal(k.actor, firewall, { what: "password", version: 1 }, "SHOWN", ALL)).toBe("First-Pass-1!");
    expect(await reveal(k.actor, firewall, { what: "notes" }, "SHOWN", ALL)).toBe("Enable password: 4711");
    expect(await reveal(k.actor, recorder, { what: "password", version: 1 }, "SHOWN", ALL)).toBe("Recorder-Pass-9!");
    expect(await reveal(k.actor, recorder, { what: "password" }, "SHOWN", ALL)).toBe("Recorder-Pass-10!");
    // The old key alone opens none of it now.
    keys(OLD);
    expect((await refusal(reveal(k.actor, firewall, { what: "password" }, "SHOWN", ALL)))?.message).toContain("sealed with another key");
  });

  it("says so, and leaves every value as it was, on a server that holds the wrong key", async () => {
    keys(WRONG);
    const was = await mine();
    const state = (await vaultKeyState())!;
    expect(state.unreadable).toBeGreaterThanOrEqual(6);
    expect(state.missingKeys).toContain(vaultKeyId(NEW));
    expect(vaultKeyCheck(facts({ unreadable: state.unreadable }))).toMatchObject({ key: "vaultKey", state: "problem", alert: "bell+mail" });
    expect((await refusal(reveal(k.actor, firewall, { what: "password" }, "SHOWN", ALL)))?.message).toContain("sealed with another key");
    const done = await resealVault(k.actor);
    expect(done.resealed).toBe(0);
    expect(done.unreadable).toBeGreaterThanOrEqual(6);
    expect((await mine()).sealed.sort()).toEqual(was.sealed.sort());

    // The same for a value from before values named their key: nothing says which key it needs, so the count
    // cannot call it unreadable, but a sealing that could not open it is remembered and shown as a problem.
    const one = await db.credentialSecret.findFirstOrThrow({ where: { credentialId: recorder, version: 1 } });
    await db.credentialSecret.update({ where: { id: one.id }, data: { sealed: one.sealed.replace(/^vk2:[0-9a-f]{8}:/, "vk1:") } });
    expect((await vaultKeyState())!.older).toBeGreaterThanOrEqual(1);
    expect((await resealVault(k.actor)).unreadable).toBeGreaterThanOrEqual(6);
    const stuck = (await vaultKeyState())!;
    expect(sealFailed(stuck)).toBeGreaterThanOrEqual(6);
    expect((await db.credentialSecret.findUniqueOrThrow({ where: { id: one.id } })).sealed.startsWith("vk1:")).toBe(true);

    // The missing key put back as the previous one: everything opens, and can be sealed with the key in use.
    keys(WRONG, NEW);
    expect(await reveal(k.actor, firewall, { what: "notes" }, "SHOWN", ALL)).toBe("Enable password: 4711");
    expect((await resealVault(k.actor)).resealed).toBe(6);
    keys(WRONG);
    expect(await reveal(k.actor, recorder, { what: "password" }, "SHOWN", ALL)).toBe("Recorder-Pass-10!");
    await setNotes(k.actor, recorder, "Kept under the newest key.", ALL);
    expect(await reveal(k.actor, recorder, { what: "notes" }, "SHOWN", ALL)).toBe("Kept under the newest key.");
  });

  it("shows on System status: off, under way, done, and a problem only for what cannot be opened", () => {
    expect(vaultKeyCheck(facts({ on: false })).state).toBe("off");
    expect(vaultKeyCheck(facts())).toMatchObject({ state: "ok", detail: "Every kept value opens with the key in use." });
    expect(vaultKeyCheck(facts({ previousHeld: true, waiting: 3, unverified: 1 }))).toMatchObject({ state: "ok", detail: expect.stringContaining("4 kept values still need sealing again") });
    expect(vaultKeyCheck(facts({ previousHeld: true })).detail).toContain("scripts/vault-key.sh finish");
    expect(vaultKeyCheck(facts({ previousHeld: true, waiting: 3, unreadable: 1 }))).toMatchObject({ state: "problem", detail: expect.stringContaining("1 kept value was sealed with a key this server does not hold") });
    // Kept before values named their key, and no change under way: "everything opens" is not claimed until sealed again once.
    expect(vaultKeyCheck(facts({ unverified: 2 }))).toMatchObject({ state: "unknown", detail: expect.stringContaining("cannot tell whether the key in use opens them") });
    // A sealing that could not open what it found: the keys held are not the right ones.
    expect(vaultKeyCheck(facts({ unverified: 2, sealFailed: 2 }))).toMatchObject({ state: "problem", detail: expect.stringContaining("Sealing again could not open 2 kept values: the key in use did not seal them") });
    expect(vaultKeyCheck(facts({ previousHeld: true, waiting: 1, sealFailed: 1 })).detail).toContain("the keys this server holds did not seal it");
  });
});

describe("the server's script for a change of key, in a container", () => {
  it.skipIf(!haveImage)("never loses a key and stops before writing whenever it cannot be sure", { timeout: 180_000 }, () => {
    const out = execFileSync(
      "docker",
      ["run", "--rm", "--network", "none", "-v", `${path.resolve("scripts").replace(/\\/g, "/")}:/in:ro`, IMAGE, "bash", "-c", "tr -d '\\r' < /in/test/vault-key.sh > /t.sh; bash /t.sh /in"],
      { encoding: "utf8" },
    );
    const lines = out.split("\n").filter((l) => /^(not )?ok /.test(l));
    expect(lines.filter((l) => l.startsWith("not ok"))).toEqual([]);
    expect(lines).toHaveLength(19);
  });
});
