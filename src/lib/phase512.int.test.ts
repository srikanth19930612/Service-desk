// Phase 512: who may open Passwords, against the database: a person's own access reaches the sites
// chosen for it and no others, counts at once, ends at once; giving it needs an open vault and is
// written down; someone who left is matched with the passwords they still know; what is done with a password
// is in the desk's audit log; and an upload is taken in the desk's own format only, never saying a password.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { base32Decode, newTotpSecret, totpCode, totpStep } from "@/lib/auth/totp";
import { turnOff, turnOn } from "@/lib/auth/two-factor";
import { accessRows } from "@/lib/access/review-data";
import { personOutOfReach, rolesOutOfReach } from "@/lib/auth/rights-ceiling";
import { toCurrentUser, USER_CONTEXT_INCLUDE } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { leavers, mayGiveAccess, passwordsKnownBy, saveAccess, takeAccess, vaultReach } from "@/lib/vault/access";
import { auditWhere, parseAuditParams } from "@/lib/audit-log";
import { FORMAT_COLUMNS } from "@/lib/vault/format";
import { passwordFormat, previewOf, validateVaultWorkbook } from "@/lib/vault/import";
import { confirmKeySaved, keySavedState } from "@/lib/vault/key-saved";
import { changePassword, createCredential, createMany, differing, freshUntil, reveal, scopeWhere, unlockedUntil, unlockVault, VaultError, type VaultActor } from "@/lib/vault/service";
import { getSetting, saveSetting } from "@/lib/settings";
import { changeToRequester } from "@/lib/users/to-requester";
import { xlsx } from "@/lib/xlsx";
import { readXlsx } from "@/lib/xlsx-read";

vi.mock("server-only", () => ({}));

const MARK = "@p512.int.test";
const can = (user: { grants: Parameters<typeof scopeFor>[0] }, module: string, action: string) => scopeFor(user.grants, module, action) !== null;
const P = "INTP512 ";
const before = { settings: process.env.SETTINGS_SECRET_KEY, vault: process.env.VAULT_KEY };
let keySaved: Awaited<ReturnType<typeof getSetting<"vaultKeySaved">>>;
let n = 0;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.credentialEvent.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { label: { startsWith: P } }] } });
  await db.credential.deleteMany({ where: { systemName: { startsWith: P } } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: ids } } });
  await db.authAttempt.deleteMany({ where: { ip: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
}

/** A technician with a session and a phone app; `open()` unlocks Passwords. */
async function technician(more: object = {}) {
  const user = await db.user.create({ data: { email: `t${++n}-${Date.now()}${MARK}`, name: `P512 Person ${n}`, userType: "TECHNICIAN", passwordHash: "x", ...more } });
  const secret = newTotpSecret();
  await turnOn(user.id, secret, totpStep() - 3, null);
  const session = await db.session.create({ data: { tokenHash: randomBytes(16).toString("hex"), userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) } });
  const actor: VaultActor = { id: user.id, name: user.name, sessionId: session.id, ip: "203.0.113.7" };
  let step = totpStep() - 2;
  return { user, actor, open: async () => expect(await unlockVault(actor, totpCode(base32Decode(secret), ++step))).toMatchObject({ ok: true }) };
}
const signedIn = async (id: string) => toCurrentUser(await db.user.findUniqueOrThrow({ where: { id }, include: USER_CONTEXT_INCLUDE }));
const refusal = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof VaultError ? e : Promise.reject(e)));
const names = (reach: Awaited<ReturnType<typeof vaultReach>>) => (Array.isArray(reach) ? [...reach].sort() : reach);

let mill: { id: string; customerId: string };
let depot: { id: string };
let clinic: { id: string };
let own: { id: string };
let boss: Awaited<ReturnType<typeof technician>>;

beforeAll(async () => {
  process.env.SETTINGS_SECRET_KEY = Buffer.alloc(32, 9).toString("base64");
  process.env.VAULT_KEY = randomBytes(32).toString("base64");
  await cleanup();
  keySaved = await getSetting("vaultKeySaved");
  const textiles = await db.customer.create({ data: { name: `${P}Textiles` } });
  mill = { id: (await db.site.create({ data: { name: `${P}Mill`, customerId: textiles.id } })).id, customerId: textiles.id };
  depot = await db.site.create({ data: { name: `${P}Depot`, customerId: textiles.id } });
  clinic = await db.site.create({ data: { name: `${P}Clinic`, customer: { create: { name: `${P}Hospital` } } } });
  own = await db.site.create({ data: { name: `${P}Own office` } });
  boss = await technician();
  await db.passwordAccess.create({ data: { userId: boss.user.id, level: "CHANGE", allSites: true } });
  await boss.open();
});

afterAll(async () => {
  await cleanup();
  await saveSetting("vaultKeySaved", keySaved);
  process.env.SETTINGS_SECRET_KEY = before.settings;
  process.env.VAULT_KEY = before.vault;
  await db.$disconnect();
});

describe("a person's own access", () => {
  it("opens the sites chosen for it and nothing else, not even their own site", async () => {
    const t = await technician({ siteId: own.id });
    expect(can(await signedIn(t.user.id), "passwords", "view")).toBe(false);
    expect(await vaultReach(await signedIn(t.user.id), "view")).toBeNull();

    // A whole customer, and one site of another. A site of the customer chosen whole is not kept twice.
    await saveAccess(boss.actor, { userId: t.user.id, level: "USE", allSites: false, customerIds: [mill.customerId, "no-such-customer"], siteIds: [clinic.id, mill.id] });
    expect(await db.passwordAccess.findUniqueOrThrow({ where: { userId: t.user.id } })).toMatchObject({ level: "USE", allSites: false, customerIds: [mill.customerId], siteIds: [clinic.id], givenById: boss.user.id });
    const user = await signedIn(t.user.id);
    expect(names(await vaultReach(user, "view"))).toEqual([mill.id, depot.id, clinic.id].sort());
    expect(names(await vaultReach(user, "reveal"))).toEqual([mill.id, depot.id, clinic.id].sort());
    expect(await vaultReach(user, "edit")).toBeNull();
    expect(can(user, "passwords", "edit")).toBe(false);
    expect(mayGiveAccess(user)).toBe(false);
    // It gives nothing else in the desk.
    expect(user.grants.filter((g) => g.module !== "passwords")).toEqual([]);

    // A site the customer opens later comes along by itself.
    const later = await db.site.create({ data: { name: `${P}New shop`, customerId: mill.customerId } });
    expect(await vaultReach(user, "view")).toContain(later.id);
    await db.site.delete({ where: { id: later.id } });

    // What they may open is what the vault itself gives them.
    const there = await createCredential(boss.actor, { systemName: `${P}clinic server`, kind: "server", siteId: clinic.id, username: "root", password: "Clinic-1!" }, null);
    const not = await createCredential(boss.actor, { systemName: `${P}own office switch`, kind: "switch", siteId: own.id, username: "admin", password: "Own-1!" }, null);
    await t.open();
    const scope = scopeWhere("SITE", (await vaultReach(user, "reveal")) as string[])!;
    expect(await reveal(t.actor, there.id, { what: "password" }, "SHOWN", scope)).toBe("Clinic-1!");
    expect((await refusal(reveal(t.actor, not.id, { what: "password" }, "SHOWN", scope)))?.message).toBe("This login no longer exists.");

    // Taken away: gone at once, and what they had open is shut.
    await takeAccess(boss.actor, t.user.id);
    expect(await unlockedUntil(t.actor)).toBeNull();
    expect(await vaultReach(await signedIn(t.user.id), "view")).toBeNull();
  });

  it("adds to what a role gives, each with its own reach", async () => {
    const role = await db.role.create({ data: { name: `${P}Site keeper ${Date.now()}`, permissions: { create: (["view", "reveal", "edit"] as const).map((action) => ({ module: "passwords", action, scope: "SITE" as const })) } } });
    const t = await technician({ siteId: own.id, roles: { create: { roleId: role.id } } });
    await saveAccess(boss.actor, { userId: t.user.id, level: "USE", allSites: false, customerIds: [], siteIds: [clinic.id] });
    const user = await signedIn(t.user.id);
    expect(names(await vaultReach(user, "view"))).toEqual([clinic.id, own.id].sort());
    // To change: only where the role reaches.
    expect(await vaultReach(user, "edit")).toEqual([own.id]);
    await db.userRole.deleteMany({ where: { userId: t.user.id } });
    await db.role.delete({ where: { id: role.id } });
  });

  it("is a technician's: someone made a requester again has no way in", async () => {
    const t = await technician();
    await saveAccess(boss.actor, { userId: t.user.id, level: "CHANGE", allSites: true, customerIds: [], siteIds: [] });
    expect(await vaultReach(await signedIn(t.user.id), "edit")).toBe("all");
    // Changing every password is not giving access: that stays with an administrator.
    expect(mayGiveAccess(await signedIn(t.user.id))).toBe(false);
    // The access review names it beside the roles.
    expect((await accessRows()).find((r) => r.id === t.user.id)?.roles).toContain("Passwords: See, copy and change (All sites)");
    await changeToRequester(t.user.id, boss.user);
    // Not only out of use: gone, so it is not back when they are a technician again.
    expect(await db.passwordAccess.count({ where: { userId: t.user.id } })).toBe(0);
    await db.passwordAccess.create({ data: { userId: t.user.id, level: "CHANGE", allSites: true } });
    const now = await signedIn(t.user.id);
    expect(can(now, "passwords", "view")).toBe(false);
    expect(await vaultReach(now, "view")).toBeNull();
    expect(mayGiveAccess(now)).toBe(false);
  });

  it("is given only from an open vault, to a technician, with a level and a site; it is written down and told", async () => {
    const t = await technician();
    const shut = await technician();
    const give = { userId: t.user.id, level: "CHANGE" as const, allSites: false, customerIds: [], siteIds: [clinic.id] };
    expect((await refusal(saveAccess(shut.actor, give)))?.reason).toBe("locked");
    expect((await refusal(takeAccess(shut.actor, boss.user.id)))?.reason).toBe("locked");
    expect((await refusal(saveAccess(boss.actor, { ...give, siteIds: [] })))?.fieldErrors.places).toBeTruthy();
    expect((await refusal(saveAccess(boss.actor, { ...give, siteIds: ["no-such-site"] })))?.fieldErrors.places).toBeTruthy();
    expect((await refusal(saveAccess(boss.actor, { ...give, level: "OWNER" as "USE" })))?.fieldErrors.level).toBeTruthy();
    expect((await refusal(saveAccess(boss.actor, { ...give, level: "constructor" as "USE" })))?.fieldErrors.level).toBeTruthy();
    const customer = await db.user.create({ data: { email: `c-${Date.now()}${MARK}`, name: "P512 Customer", userType: "REQUESTER" } });
    expect((await refusal(saveAccess(boss.actor, { ...give, userId: customer.id })))?.fieldErrors.userId).toBeTruthy();
    expect(await db.passwordAccess.count({ where: { userId: { in: [t.user.id, customer.id] } } })).toBe(0);

    await saveAccess(boss.actor, give);
    await saveAccess(boss.actor, { ...give, level: "USE" });
    const events = await db.credentialEvent.findMany({ where: { label: t.user.name }, orderBy: { at: "asc" } });
    expect(events.map((e) => [e.action, e.detail])).toEqual([
      ["ACCESS_GIVEN", `See, copy and change. ${P}Clinic`],
      ["ACCESS_CHANGED", `See and copy. ${P}Clinic`],
    ]);
    expect(await db.auditLog.count({ where: { entityId: t.user.id, action: { in: ["vault.access_given", "vault.access_changed"] } } })).toBe(2);
    expect(await db.notification.count({ where: { userId: t.user.id, title: "You can now open Passwords" } })).toBe(1);
  });
});

describe("one code a working day", () => {
  /** As if the code had been typed this many minutes ago. */
  const typed = (actor: VaultActor, minutesAgo: number) => db.session.update({ where: { id: actor.sessionId }, data: { vaultUnlockedUntil: new Date(Date.now() + 12 * 3_600_000 - minutesAgo * 60_000) } });

  it("opens passwords all day, but lets nobody else in without a code typed just now", async () => {
    const admin = await technician();
    const t = await technician();
    const { id } = await createCredential(boss.actor, { systemName: `${P}all day`, kind: "server", siteId: clinic.id, username: "root", password: "Day-1!" }, null);
    const give = { userId: t.user.id, level: "USE" as const, allSites: false, customerIds: [], siteIds: [clinic.id] };
    await admin.open();
    expect((await freshUntil(admin.actor))!.getTime() - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    await saveAccess(admin.actor, give);

    // Eleven minutes, and most of a day, after the code: passwords open and change, access does neither.
    for (const minutes of [11, 11 * 60]) {
      await typed(admin.actor, minutes);
      expect(await unlockedUntil(admin.actor)).not.toBeNull();
      expect(await reveal(admin.actor, id, { what: "password" }, "SHOWN", {})).toMatch(/^Day-/);
      await changePassword(admin.actor, id, `Day-${minutes}!`, {});
      expect(await freshUntil(admin.actor)).toBeNull();
      expect((await refusal(saveAccess(admin.actor, { ...give, level: "CHANGE" })))?.reason).toBe("locked");
      expect((await refusal(takeAccess(admin.actor, t.user.id)))?.reason).toBe("locked");
    }
    expect(await db.passwordAccess.findUniqueOrThrow({ where: { userId: t.user.id } })).toMatchObject({ level: "USE" });
    // Nor from an unlock that is over.
    await typed(admin.actor, 12 * 60 + 1);
    expect(await freshUntil(admin.actor)).toBeNull();
    expect((await refusal(reveal(admin.actor, id, { what: "password" }, "SHOWN", {})))?.reason).toBe("locked");
    // A new code: both again.
    await admin.open();
    await takeAccess(admin.actor, t.user.id);
    expect(await db.passwordAccess.count({ where: { userId: t.user.id } })).toBe(0);
  });

  it("ends at once in every browser when the phone app is turned off or reset", async () => {
    const own1 = await technician();
    await own1.open();
    const second = await db.session.create({ data: { tokenHash: randomBytes(16).toString("hex"), userId: own1.user.id, expiresAt: new Date(Date.now() + 3_600_000), vaultUnlockedUntil: new Date(Date.now() + 3_600_000) } });
    await turnOff(own1.user.id, { actorId: own1.user.id, ip: null });
    // Still signed in, but Passwords are shut.
    expect(await db.session.count({ where: { userId: own1.user.id } })).toBe(2);
    expect(await unlockedUntil(own1.actor)).toBeNull();
    expect(await unlockedUntil({ id: own1.user.id, sessionId: second.id })).toBeNull();

    const lost = await technician();
    await lost.open();
    await turnOff(lost.user.id, { actorId: boss.user.id, ip: null });
    expect(await unlockedUntil(lost.actor)).toBeNull();
  });
});

describe("someone who manages users", () => {
  it("cannot reach a password they may not open: not through an account, a role, or by letting themself in", async () => {
    const make = (name: string, permissions: { module: string; action: string; scope: "ALL" | "SITE" }[]) => db.role.create({ data: { name: `${P}${name} ${Date.now()}`, permissions: { create: permissions } } });
    const [people, siteKeeper, full] = await Promise.all([
      make("People office", [{ module: "admin.users", action: "manage", scope: "ALL" }]),
      make("Site keeper", (["view", "reveal"] as const).map((action) => ({ module: "passwords", action, scope: "SITE" as const }))),
      make("Whole desk", [{ module: "admin.users", action: "manage", scope: "ALL" }, ...(["view", "reveal", "edit"] as const).map((action) => ({ module: "passwords", action, scope: "ALL" as const }))]),
    ]);
    const office = await technician({ roles: { create: { roleId: people.id } } });
    const keeper = await technician();
    const colleague = await technician();
    await saveAccess(boss.actor, { userId: keeper.user.id, level: "USE", allSites: false, customerIds: [], siteIds: [clinic.id] });
    const grants = async () => (await signedIn(office.user.id)).grants;
    // Changing that person's address or phone app would open what they may open.
    expect(await personOutOfReach(colleague.user.id, await grants())).toBeNull();
    expect(await personOutOfReach(keeper.user.id, await grants())).toMatch(/rights you do not have \(passwords: view/);
    expect(await personOutOfReach(boss.user.id, await grants())).toMatch(/passwords/);
    // Let in to one site themself, they still hand nothing on: no role with passwords, no account of a keeper, no access.
    await saveAccess(boss.actor, { userId: office.user.id, level: "CHANGE", allSites: true, customerIds: [], siteIds: [] });
    expect(await rolesOutOfReach([siteKeeper.id], await grants())).toMatch(/passwords/);
    expect(await personOutOfReach(keeper.user.id, await grants())).toMatch(/passwords/);
    expect(mayGiveAccess(await signedIn(office.user.id))).toBe(false);
    // An administrator whose own role opens every password may do all of it.
    const admin = await technician({ roles: { create: { roleId: full.id } } });
    const user = await signedIn(admin.user.id);
    expect(mayGiveAccess(user)).toBe(true);
    expect(await personOutOfReach(boss.user.id, user.grants)).toBeNull();
    expect(await rolesOutOfReach([siteKeeper.id], user.grants)).toBeNull();
    const roleIds = [people.id, siteKeeper.id, full.id];
    await db.userRole.deleteMany({ where: { roleId: { in: roleIds } } });
    await db.role.deleteMany({ where: { id: { in: roleIds } } });
  });
});

describe("someone who left", () => {
  it("is matched with the passwords they still know, until each is changed", async () => {
    const t = await technician();
    await db.passwordAccess.create({ data: { userId: t.user.id, level: "CHANGE", allSites: true } });
    await t.open();
    const make = async (name: string, by = boss.actor) => (await createCredential(by, { systemName: P + name, kind: "server", siteId: clinic.id, username: "root", password: "First-1!" }, null)).id;
    const [seen, set, changedSince, never, old] = [await make("seen"), await make("set by them", t.actor), await make("changed since"), await make("never opened"), await make("only an old one")];
    await reveal(t.actor, seen, { what: "password" }, "COPIED", {});
    await reveal(t.actor, changedSince, { what: "password" }, "SHOWN", {});
    await changePassword(boss.actor, changedSince, "Second-2!", {});
    await changePassword(boss.actor, old, "Second-2!", {});
    await reveal(t.actor, old, { what: "password", version: 1 }, "SHOWN", {});
    const known = await passwordsKnownBy(t.user.id);
    expect(known.toChange.map((c) => c.id).sort()).toEqual([seen, set].sort());
    expect(known.toChange.every((c) => c.site === `${P}Clinic`)).toBe(true);
    expect(JSON.stringify(known)).not.toContain("First-1!");
    expect(never).toBeTruthy();

    // Not on the list of leavers while they work here; on it once their sign-in is off, and their access with it.
    expect((await leavers()).some((l) => l.id === t.user.id)).toBe(false);
    await db.user.update({ where: { id: t.user.id }, data: { isActive: false } });
    expect((await leavers()).find((l) => l.id === t.user.id)?.toChange).toHaveLength(2);
    await changePassword(boss.actor, seen, "Third-3!", {});
    await changePassword(boss.actor, set, "Third-3!", {});
    expect((await leavers()).find((l) => l.id === t.user.id)).toMatchObject({ toChange: [], changed: known.opened });
    // The passwords themselves stay.
    expect(await reveal(boss.actor, set, { what: "password" }, "SHOWN", {})).toBe("Third-3!");
  });
});

describe("an upload", () => {
  const HEAD = FORMAT_COLUMNS.map((c) => c.label);
  /** Site, Type, Name, IP address, User name, Password: the format filled in, in a sheet of that name. */
  const sheet = (rows: [string, string, string, string, string, string][], name = "Passwords") => ({ name, headers: HEAD, rows: rows.map(([site, type, system, address, user, password]) => [site, type, system, "", address, user, password, ""]) });

  it("starts from the desk's own workbook: the columns, and the sites and types to choose from", async () => {
    const [fill, lists] = readXlsx(passwordFormat([`${P}Mill`, `${P}R&D "East"`]));
    expect([fill.name, fill.rows.map((r) => r.cells)]).toEqual(["Passwords", [HEAD]]);
    expect(lists.name).toBe("Sites and types");
    expect(lists.rows.map((r) => r.cells[0]).slice(0, 3)).toEqual(["Sites", `${P}Mill`, `${P}R&D "East"`]);
    // Every type on the list is one the desk takes back.
    const types = lists.rows.slice(1).map((r) => r.cells[1]).filter(Boolean);
    const { rows } = await validateVaultWorkbook(xlsx([sheet(types.map((type, i) => [`${P}Mill`, type, `${P}type ${i}`, "", "admin", "x-1"]))]), null);
    expect(rows).toHaveLength(types.length);
    expect(rows.flatMap((r) => r.errors)).toEqual([]);
    expect(new Set(rows.map((r) => r.input.kind)).size).toBe(types.length);
  });

  it("is read in that format only; a sheet that is not in it is named, and no password is ever said", async () => {
    const bytes = xlsx([
      sheet([[`${P}Mill`, "Server", `${P}book mail`, "10.9.0.5", "administrator", "Bk-Mail-1!"], [`${P}Clinic`, "Switch", `${P}book core`, "10.9.1.1", "admin", "Bk-Core-1!"], [`${P}Clinic`, "Switch", `${P}book empty`, "10.9.1.2", "admin", ""]]),
      { name: "Old list", headers: ["Server name", "IP", "User ID", "Pwd"], rows: [[`${P}book file`, "10.9.0.6", "administrator", "Bk-File-1!"]] },
      { name: "Phone numbers", headers: ["Person", "Number"], rows: [["Priya Nair", "100"]] },
    ]);
    const checked = await validateVaultWorkbook(bytes, null);
    expect(checked.error).toBeUndefined();
    expect(checked.rows.map((r) => [r.input.systemName, r.input.kind, r.site, r.errors])).toEqual([
      [`${P}book mail`, "server", `${P}Mill`, []],
      [`${P}book core`, "switch", `${P}Clinic`, []],
      [`${P}book empty`, "switch", `${P}Clinic`, ["Password is missing."]],
    ]);
    expect(checked.notes).toEqual([expect.stringMatching(/^Sheet "Old list" is not in the format: not read\./), expect.stringMatching(/^Sheet "Phone numbers" is not in the format: not read\./)]);
    const shown = JSON.stringify([checked.rows.map(previewOf), checked.notes]);
    for (const secret of ["Bk-Mail-1!", "Bk-File-1!", "Bk-Core-1!"]) expect(shown).not.toContain(secret);
    // Someone who reaches other sites only learns nothing of this one.
    const far = await validateVaultWorkbook(bytes, [own.id]);
    expect(far.rows.every((r) => r.errors.some((e) => /is not one of your sites/.test(e)))).toBe(true);
  });

  it("with another password for one already kept: asked first; the one before stays among the previous", async () => {
    const id = (await createCredential(boss.actor, { systemName: `${P}book twice`, kind: "server", siteId: mill.id, address: "10.9.0.9", username: "root", password: "Kept-1!" }, null)).id;
    const same = (await createCredential(boss.actor, { systemName: `${P}book same`, kind: "server", siteId: mill.id, address: "10.9.0.10", username: "root", password: "Same-1!" }, null)).id;
    const checked = await validateVaultWorkbook(xlsx([sheet([[`${P}Mill`, "Server", `${P}book twice`, "10.9.0.9", "root", "Sheet-2!"], [`${P}Mill`, "Server", `${P}book same`, "10.9.0.10", "root", "Same-1!"]])]), null);
    expect(checked.rows.map((r) => [r.kept, r.keptId, r.errors])).toEqual([[true, id, []], [true, same, []]]);
    const given = checked.rows.map((r) => ({ id: r.keptId!, password: r.input.password }));
    expect([...(await differing(boss.actor, given, {}))]).toEqual([id]);
    // Nothing is said of a login outside the reach.
    expect([...(await differing(boss.actor, given, { siteId: { in: [clinic.id] } }))]).toEqual([]);
    // Archived, a login is out of use: the same one in a file is new, and the archived one is not touched.
    await db.credential.update({ where: { id: same }, data: { isArchived: true } });
    const later = await validateVaultWorkbook(xlsx([sheet([[`${P}Mill`, "Server", `${P}book same`, "10.9.0.10", "root", "Same-2!"]])]), null);
    expect(later.rows.map((r) => [r.kept, r.errors])).toEqual([[false, []]]);
    await createMany(boss.actor, [], null, [given[0]]);
    expect(await reveal(boss.actor, id, { what: "password" }, "SHOWN", {})).toBe("Sheet-2!");
    expect(await reveal(boss.actor, id, { what: "password", version: 1 }, "SHOWN", {})).toBe("Kept-1!");
  });

  it("of any other file is refused in words", async () => {
    expect((await validateVaultWorkbook(xlsx([{ name: "Sheet1", headers: ["Person", "Number"], rows: [["Arjun Rao", "101"]] }]), null)).error).toMatch(/not in the desk's format/);
    expect((await validateVaultWorkbook(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 1, 2]), null)).error).toBeTruthy();
    expect((await validateVaultWorkbook(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0, 0]), null)).error).toMatch(/xlsx/i);
  });
});

describe("the desk's audit log", () => {
  it("has everything done with a password, found by its name, site or customer, and never the password", async () => {
    const id = (await createCredential(boss.actor, { systemName: `${P}audited NAS`, kind: "storage", siteId: clinic.id, username: "root", password: "Audit-First-1!", notes: "Audit-Pin-7788" }, null)).id;
    await reveal(boss.actor, id, { what: "password" }, "SHOWN", {});
    await reveal(boss.actor, id, { what: "password" }, "COPIED", {});
    await reveal(boss.actor, id, { what: "notes" }, "SHOWN", {});
    await changePassword(boss.actor, id, "Audit-Second-2!", {});
    // Refused, and still written down although nothing was changed.
    expect(await refusal(changePassword(boss.actor, id, "Audit-Second-2!", {}))).toBeTruthy();
    const rows = await db.auditLog.findMany({ where: { entityType: "Credential", entityId: id }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => r.action)).toEqual(["credential.added", "credential.shown", "credential.copied", "credential.notes_shown", "credential.changed", "credential.refused"]);
    expect(rows.every((r) => r.actorId === boss.user.id && r.ipAddress === "203.0.113.7")).toBe(true);
    expect(rows[1].changes).toMatchObject({ name: `${P}audited NAS`, site: `${P}Clinic`, customer: `${P}Hospital` });
    // What Passwords itself counts by says the same.
    expect(await db.credentialEvent.count({ where: { credentialId: id } })).toBe(rows.length);
    for (const secret of ["Audit-First-1!", "Audit-Second-2!", "Audit-Pin-7788"]) expect(JSON.stringify(await db.auditLog.findMany({ where: { actorId: boss.user.id } }))).not.toContain(secret);

    const found = async (sp: Record<string, string>) => (await db.auditLog.findMany({ where: { AND: [auditWhere(parseAuditParams(sp)), { actorId: boss.user.id }] } })).map((r) => r.id);
    const ids = rows.map((r) => r.id).sort();
    expect((await found({ q: "AUDITED nas" })).sort()).toEqual(ids);
    expect((await found({ q: id })).sort()).toEqual(ids);
    expect(await found({ q: `${P}Hospital` })).toEqual(expect.arrayContaining(ids));
    // The evidence pack for an auditor counts all this and names none of it.
    const { buildEvidencePack, evidencePeriod } = await import("@/lib/evidence/pack");
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    // Its files are stored in the ZIP as they are, so their text can be read off it.
    const files = Buffer.from((await buildEvidencePack({ id: boss.user.id, name: boss.user.name }, evidencePeriod({ from: day, to: day }, "UTC", now), now)).data).toString("utf8");
    expect(files).toContain("COPIED");
    expect(files).not.toContain("audited NAS");
    expect(files).not.toContain("credential.shown");
    // "Password" has what was done with each and who was let in; the person let in is found by name.
    const t = await technician();
    await saveAccess(boss.actor, { userId: t.user.id, level: "USE", allSites: false, customerIds: [], siteIds: [clinic.id] });
    const given = await db.auditLog.findFirstOrThrow({ where: { entityId: t.user.id, action: "vault.access_given" } });
    expect(await found({ entity: "Credential" })).toEqual(expect.arrayContaining([...ids, given.id]));
    expect(await found({ q: t.user.name })).toContain(given.id);
  });
});

describe("the safety copy of the key", () => {
  it("is asked for until someone says it is kept, and again after a change of key", async () => {
    await confirmKeySaved(boss.user);
    expect(await keySavedState()).toMatchObject({ saved: true, by: boss.user.name });
    const kept = JSON.stringify([await getSetting("vaultKeySaved"), await db.auditLog.findMany({ where: { actorId: boss.user.id, action: "vault.key_copy_confirmed" } })]);
    expect(kept).not.toContain(process.env.VAULT_KEY!);
    const was = process.env.VAULT_KEY;
    process.env.VAULT_KEY = randomBytes(32).toString("base64");
    expect(await keySavedState()).toMatchObject({ saved: false });
    process.env.VAULT_KEY = was;
    expect(await keySavedState()).toMatchObject({ saved: true });
  });
});
