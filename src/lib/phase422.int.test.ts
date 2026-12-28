// Phase 422: the password vault against the database. A password is opened or changed only from a
// session unlocked with a fresh authenticator code; every open and change is written down; the
// current password and the five before it are kept; nothing sealed ever reaches a log.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { base32Decode, newTotpSecret, totpCode, totpStep } from "@/lib/auth/totp";
import { replaceRecoveryCodes, turnOn } from "@/lib/auth/two-factor";
import { db } from "@/lib/db";
import { FORMAT_COLUMNS } from "@/lib/vault/format";
import { passwordFormat, previewOf, validateVaultWorkbook } from "@/lib/vault/import";
import { ensureVaultRights } from "@/lib/vault/rights";
import { xlsx } from "@/lib/xlsx";
import { UNLOCK_HOURS } from "@/lib/vault/kinds";
import { changeDue, changePassword, createCredential, createMany, LOCKED, NOT_READY, reveal, REVEAL_LIMIT, scopeWhere, setArchived, setNotes, unlockedUntil, unlockVault, updateCredential, VaultError, type VaultActor } from "@/lib/vault/service";

const MARK = "@p422.int.test";
const P = "INTP422 ";
const SETTINGS = Buffer.alloc(32, 9).toString("base64");
const VAULT = randomBytes(32).toString("base64");
const before = { settings: process.env.SETTINGS_SECRET_KEY, vault: process.env.VAULT_KEY };
const ALL = {};
let n = 0;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.credentialEvent.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { label: { startsWith: P } }] } });
  await db.credential.deleteMany({ where: { systemName: { startsWith: P } } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: ids } } });
  await db.authAttempt.deleteMany({ where: { ip: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.asset.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
}

/** A technician with an authenticator set up and a session; `code()` is a code not used yet. */
async function keeper(withApp = true) {
  const user = await db.user.create({ data: { email: `k${++n}-${Date.now()}${MARK}`, name: `P422 Keeper ${n}`, userType: "TECHNICIAN", passwordHash: "x" } });
  const secret = newTotpSecret();
  if (withApp) await turnOn(user.id, secret, totpStep() - 3, null);
  const session = await db.session.create({ data: { tokenHash: randomBytes(16).toString("hex"), userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) } });
  const actor: VaultActor = { id: user.id, name: user.name, sessionId: session.id, ip: "203.0.113.7" };
  let step = totpStep() - 2;
  // Each call gives the next code of the accepted window (a code works once).
  const code = () => totpCode(base32Decode(secret), ++step);
  return { user, actor, code, secret };
}

async function unlocked() {
  const k = await keeper();
  expect(await unlockVault(k.actor, k.code())).toMatchObject({ ok: true });
  return k;
}

const login = (name: string, extra: object = {}) => ({ systemName: `${P}${name}`, kind: "firewall", address: "10.0.0.1", port: 443, username: "admin", password: "First-Pass-1!", ...extra });
const refusal = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof VaultError ? e : Promise.reject(e)));

beforeAll(async () => {
  process.env.SETTINGS_SECRET_KEY = SETTINGS;
  process.env.VAULT_KEY = VAULT;
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  process.env.SETTINGS_SECRET_KEY = before.settings;
  process.env.VAULT_KEY = before.vault;
  await db.$disconnect();
});

describe("unlocking the vault", () => {
  it("takes a fresh code from the app, for this session only, and never a recovery code", async () => {
    const k = await keeper();
    expect(await unlockedUntil(k.actor)).toBeNull();
    // Locked: nothing is added, changed or opened.
    expect((await refusal(createCredential(k.actor, login("locked"), null)))?.reason).toBe("locked");

    const recovery = (await replaceRecoveryCodes(k.user.id, null))![0];
    expect(await unlockVault(k.actor, recovery)).toMatchObject({ ok: false, error: expect.stringContaining("Recovery codes do not open the vault") });
    expect(await unlockVault(k.actor, "000000")).toMatchObject({ ok: false });
    expect(await unlockedUntil(k.actor)).toBeNull();

    const opened = await unlockVault(k.actor, k.code());
    expect(opened).toMatchObject({ ok: true });
    const until = await unlockedUntil(k.actor);
    // One code for a working day: open until the twelve hours are over, and not a minute longer.
    expect(UNLOCK_HOURS).toBe(12);
    expect(until!.getTime() - Date.now()).toBeGreaterThan(12 * 3_600_000 - 60_000);
    expect(until!.getTime() - Date.now()).toBeLessThanOrEqual(12 * 3_600_000);
    await db.session.update({ where: { id: k.actor.sessionId }, data: { expiresAt: new Date(Date.now() + 24 * 3_600_000) } });
    const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
    expect(await unlockedUntil(k.actor, later(11))).toEqual(until);
    expect(await unlockedUntil(k.actor, later(12 * 60 - 2))).toEqual(until);
    expect(await unlockedUntil(k.actor, later(12 * 60 + 1))).toBeNull();
    expect(await db.auditLog.findMany({ where: { actorId: k.user.id, action: "vault.unlocked" }, select: { changes: true } })).toEqual([{ changes: { hours: 12 } }]);

    // Another session of the same person is still locked, and so is someone else's use of this one.
    const second = await db.session.create({ data: { tokenHash: randomBytes(16).toString("hex"), userId: k.user.id, expiresAt: new Date(Date.now() + 3_600_000) } });
    expect(await unlockedUntil({ id: k.user.id, sessionId: second.id })).toBeNull();
    const other = await keeper();
    expect(await unlockedUntil({ id: other.user.id, sessionId: k.actor.sessionId })).toBeNull();
    // An unlock that has run out counts for nothing.
    await db.session.update({ where: { id: k.actor.sessionId }, data: { vaultUnlockedUntil: new Date(Date.now() - 1000) } });
    expect((await refusal(reveal(k.actor, "nothing", { what: "password" }, "SHOWN", ALL)))?.message).toBe(LOCKED);
  });

  it("needs an authenticator app, and a vault key on the server", async () => {
    const bare = await keeper(false);
    expect(await unlockVault(bare.actor, "123456")).toMatchObject({ ok: false, needsSetup: true });
    const k = await keeper();
    process.env.VAULT_KEY = "";
    try {
      expect(await unlockVault(k.actor, k.code())).toEqual({ ok: false, error: NOT_READY });
      expect((await refusal(createCredential(k.actor, login("off"), null)))?.reason).toBe("off");
      // The settings key cannot double as the vault key.
      process.env.VAULT_KEY = SETTINGS;
      expect(await unlockVault(k.actor, k.code())).toEqual({ ok: false, error: NOT_READY });
    } finally {
      process.env.VAULT_KEY = VAULT;
    }
  });
});

describe("a kept login", () => {
  it("is sealed, opens only through the vault, and every open is written down", async () => {
    const k = await unlocked();
    const site = await db.site.create({ data: { name: `${P}Plant` } });
    const customer = await db.customer.create({ data: { name: `${P}Acme`, sites: { connect: { id: site.id } } } });
    const { id } = await createCredential(k.actor, login("core firewall", { siteId: site.id, notes: "Enable secret: Zebra-42", rotateEveryDays: 90 }), null);

    const row = await db.credential.findUniqueOrThrow({ where: { id }, include: { secrets: true } });
    // A site says whose it is.
    expect(row.customerId).toBe(customer.id);
    expect(row.currentVersion).toBe(1);
    expect(row.secrets).toHaveLength(1);
    // Nothing readable in the database.
    expect(JSON.stringify(row)).not.toContain("First-Pass-1!");
    expect(JSON.stringify(row)).not.toContain("Zebra-42");
    expect(row.secrets[0].sealed.startsWith("vk2:")).toBe(true);
    expect(row.notesSealed!.startsWith("vk2:")).toBe(true);

    expect(await reveal(k.actor, id, { what: "password" }, "SHOWN", ALL)).toBe("First-Pass-1!");
    expect(await reveal(k.actor, id, { what: "password" }, "COPIED", ALL)).toBe("First-Pass-1!");
    expect(await reveal(k.actor, id, { what: "notes" }, "SHOWN", ALL)).toBe("Enable secret: Zebra-42");
    const events = await db.credentialEvent.findMany({ where: { credentialId: id }, orderBy: { at: "asc" } });
    expect(events.map((e) => e.action)).toEqual(["CREATED", "SHOWN", "COPIED", "NOTES_SHOWN"]);
    expect(events.every((e) => e.actorId === k.user.id && e.actorName === k.actor.name && e.ipAddress === "203.0.113.7")).toBe(true);
    expect(events[1].detail).toBe("Current password");
    // The log and the audit trail never carry a password or a note.
    const written = JSON.stringify([events, await db.auditLog.findMany({ where: { actorId: k.user.id } })]);
    expect(written).not.toContain("First-Pass-1!");
    expect(written).not.toContain("Zebra-42");

    // A sealed password moved onto another login does not open there.
    const other = await createCredential(k.actor, login("other firewall"), null);
    await db.credentialSecret.updateMany({ where: { credentialId: other.id }, data: { sealed: row.secrets[0].sealed } });
    expect((await refusal(reveal(k.actor, other.id, { what: "password" }, "SHOWN", ALL)))?.message).toMatch(/does not belong here/);
  });

  it("keeps the current password and the five before it", async () => {
    const k = await unlocked();
    const { id } = await createCredential(k.actor, login("switch"), null);
    expect((await refusal(changePassword(k.actor, id, "First-Pass-1!", ALL)))?.fieldErrors.password).toEqual(["This is the password it already has."]);
    // Typing the current password is written down: it must not be a quiet way to test a guess.
    const guess = await db.credentialEvent.findFirstOrThrow({ where: { credentialId: id, action: "REFUSED" } });
    expect(guess.detail).toBe("The new password typed was the one it already has");
    expect((await db.credential.findUniqueOrThrow({ where: { id } })).currentVersion).toBe(1);
    for (let v = 2; v <= 8; v++) expect(await changePassword(k.actor, id, `Pass-${v}`, ALL)).toEqual({ version: v });

    const row = await db.credential.findUniqueOrThrow({ where: { id }, include: { secrets: { orderBy: { version: "asc" } } } });
    expect(row.currentVersion).toBe(8);
    expect(row.secrets.map((s) => s.version)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(await reveal(k.actor, id, { what: "password" }, "SHOWN", ALL)).toBe("Pass-8");
    expect(await reveal(k.actor, id, { what: "password", version: 3 }, "SHOWN", ALL)).toBe("Pass-3");
    expect((await refusal(reveal(k.actor, id, { what: "password", version: 2 }, "SHOWN", ALL)))?.message).toBe("That earlier password is no longer kept.");
    const last = await db.credentialEvent.findFirstOrThrow({ where: { credentialId: id, action: "SHOWN" }, orderBy: { at: "desc" } });
    expect(last.detail).toBe("Earlier password (version 3)");
    expect(await db.credentialEvent.count({ where: { credentialId: id, action: "CHANGED" } })).toBe(7);

    // Two changes at once get two versions.
    const both = await Promise.all([changePassword(k.actor, id, "Race-A", ALL), changePassword(k.actor, id, "Race-B", ALL)]);
    expect(both.map((b) => b.version).sort((a, b) => a - b)).toEqual([9, 10]);
    // A password sealed with a lost key cannot be read, but can be replaced.
    await db.credentialSecret.updateMany({ where: { credentialId: id, version: 10 }, data: { sealed: "vk1:" + randomBytes(40).toString("base64") } });
    expect((await refusal(reveal(k.actor, id, { what: "password" }, "SHOWN", ALL)))?.message).toMatch(/another key/);
    expect(await changePassword(k.actor, id, "After-loss", ALL)).toEqual({ version: 11 });
    expect(await reveal(k.actor, id, { what: "password" }, "SHOWN", ALL)).toBe("After-loss");
  });

  it("has its details checked, and the log names what changed, never the values", async () => {
    const k = await unlocked();
    const bad = await refusal(createCredential(k.actor, { systemName: " ", kind: "toaster", port: 70000, rotateEveryDays: 0, password: "" }, null));
    expect(bad?.fieldErrors).toMatchObject({ password: ["Required."] });
    const bad2 = await refusal(createCredential(k.actor, { systemName: " ", kind: "toaster", port: 70000, rotateEveryDays: 0, customerId: "nobody", password: "x" }, null));
    expect(Object.keys(bad2!.fieldErrors).sort()).toEqual(["customerId", "kind", "port", "rotateEveryDays", "systemName"]);

    const { id } = await createCredential(k.actor, login("recorder", { kind: "camera", notes: "PIN 1234" }), null);
    await updateCredential(k.actor, id, { systemName: `${P}recorder`, kind: "camera", address: "10.0.0.9", port: 8443, username: "admin", notes: "PIN 9876" }, ALL);
    const edited = await db.credentialEvent.findFirstOrThrow({ where: { credentialId: id, action: "EDITED" } });
    expect(edited.detail).toBe("Address, Port, Notes");
    expect(await reveal(k.actor, id, { what: "notes" }, "SHOWN", ALL)).toBe("PIN 9876");
    // Saved again with nothing different: no entry.
    await updateCredential(k.actor, id, { systemName: `${P}recorder`, kind: "camera", address: "10.0.0.9", port: 8443, username: "admin", notes: "PIN 9876" }, ALL);
    expect(await db.credentialEvent.count({ where: { credentialId: id, action: "EDITED" } })).toBe(1);

    await setArchived(k.actor, id, true, ALL);
    await setArchived(k.actor, id, true, ALL);
    await setArchived(k.actor, id, false, ALL);
    expect((await db.credentialEvent.findMany({ where: { credentialId: id, action: { in: ["ARCHIVED", "RESTORED"] } }, orderBy: { at: "asc" } })).map((e) => e.action)).toEqual(["ARCHIVED", "RESTORED"]);

    expect(changeDue({ rotateEveryDays: 90, passwordChangedAt: new Date(Date.now() - 91 * 86_400_000) })).toBe(true);
    expect(changeDue({ rotateEveryDays: 90, passwordChangedAt: new Date(Date.now() - 89 * 86_400_000) })).toBe(false);
    expect(changeDue({ rotateEveryDays: null, passwordChangedAt: new Date(0) })).toBe(false);
  });
});

describe("how far a right reaches", () => {
  it("someone limited to their sites sees, opens and adds only there", async () => {
    const k = await unlocked();
    const mine = await db.site.create({ data: { name: `${P}Mine` } });
    const theirs = await db.site.create({ data: { name: `${P}Theirs` } });
    const near = await createCredential(k.actor, login("near", { siteId: mine.id }), null);
    const far = await createCredential(k.actor, login("far", { siteId: theirs.id }), null);
    const nowhere = await createCredential(k.actor, login("nowhere"), null);

    expect(scopeWhere("ALL", [])).toEqual({});
    expect(scopeWhere("SITE", [])).toBeNull();
    expect(scopeWhere("GROUP", [mine.id])).toBeNull();
    expect(scopeWhere("OWN", [mine.id])).toBeNull();
    expect(scopeWhere(null, [mine.id])).toBeNull();
    const scope = scopeWhere("SITE", [mine.id])!;
    expect((await db.credential.findMany({ where: { AND: [{ systemName: { startsWith: P } }, scope] } })).map((c) => c.id)).toEqual([near.id]);

    expect(await reveal(k.actor, near.id, { what: "password" }, "SHOWN", scope)).toBe("First-Pass-1!");
    for (const id of [far.id, nowhere.id]) {
      expect((await refusal(reveal(k.actor, id, { what: "password" }, "SHOWN", scope)))?.message).toBe("This login no longer exists.");
      expect((await refusal(changePassword(k.actor, id, "Other-2", scope)))?.message).toBe("This login no longer exists.");
      expect((await refusal(setArchived(k.actor, id, true, scope)))?.message).toBe("This login no longer exists.");
    }
    // Not added elsewhere, and not moved out of reach.
    expect((await refusal(createCredential(k.actor, login("elsewhere", { siteId: theirs.id }), [mine.id])))?.fieldErrors.siteId).toEqual(["Choose one of your own sites."]);
    expect((await refusal(createCredential(k.actor, login("unplaced"), [mine.id])))?.fieldErrors.siteId).toEqual(["Choose one of your own sites."]);
    expect((await refusal(updateCredential(k.actor, near.id, { systemName: `${P}near`, kind: "firewall", siteId: theirs.id }, scope)))?.fieldErrors.siteId).toEqual(["Choose one of your own sites."]);
    expect((await db.credential.findUniqueOrThrow({ where: { id: near.id } })).siteId).toBe(mine.id);
  });
});

describe("logins from a file", () => {
  /** The desk's format, filled in: Site, Type, Name, Host name, IP address, User name, Password, Notes. */
  const filled = (...rows: string[][]) => xlsx([{ name: "Passwords", headers: FORMAT_COLUMNS.map((c) => c.label), rows }]);

  it("checks every row, shows no password, and adds all or none", async () => {
    const k = await unlocked();
    const plant = await db.site.create({ data: { name: `${P}File Plant` } });
    const acme = await db.customer.create({ data: { name: `${P}File Acme`, code: "INTP422FA", sites: { connect: { id: plant.id } } } });
    const loose = await db.site.create({ data: { name: `${P}File Office` } });

    // As a person would fill it in: mixed case, a note with a comma and a new line.
    const file = filled(
      [`${P}File Plant`, "Firewall", `${P}Core firewall`, "", "10.1.0.1", "admin", "  Fw-Secret 1 ", "Console: rack 2, port 4\nPIN 4411"],
      [`${P}file plant`, "firewall", `${P}Core firewall`, "", "10.1.0.1", "readonly", "Ro-Secret-2", ""],
      [`${P}File Plant`, "Cloud or web account", `${P}Mail portal`, "", "https://mail.example.test", "postmaster", "Pm-Secret-3", ""],
      [`${P}File Office`, "Other", `${P}Loose NVR`, "", "", "", "=Nvr-Secret-4", ""],
    );
    const checked = await validateVaultWorkbook(file, null);
    expect(checked.error).toBeUndefined();
    expect(checked.rows.map((r) => r.errors)).toEqual([[], [], [], []]);
    expect(checked.rows.map((r) => r.input.kind)).toEqual(["firewall", "firewall", "cloud", "other"]);
    // The site says whose it is.
    expect(checked.rows.map((r) => r.input.customerId)).toEqual([acme.id, acme.id, acme.id, null]);
    expect(checked.rows.map((r) => r.input.siteId)).toEqual([plant.id, plant.id, plant.id, loose.id]);
    // What the page is given has no password and no note in it.
    const shown = JSON.stringify(checked.rows.map(previewOf));
    for (const secret of ["Fw-Secret", "Ro-Secret-2", "Pm-Secret-3", "Nvr-Secret-4", "PIN 4411", "rack 2"]) expect(shown).not.toContain(secret);
    expect(checked.rows.map(previewOf)[0]).toMatchObject({ line: 2, action: "Add", address: "10.1.0.1", username: "admin", customer: `${P}File Acme`, site: `${P}File Plant` });

    expect(await createMany(k.actor, checked.rows.map((r) => r.input), null)).toBe(4);
    const made = await db.credential.findMany({ where: { systemName: { startsWith: P }, createdById: k.user.id }, orderBy: [{ systemName: "asc" }, { username: "asc" }] });
    expect(made.map((c) => [c.systemName, c.username])).toEqual([
      [`${P}Core firewall`, "admin"],
      [`${P}Core firewall`, "readonly"],
      [`${P}Loose NVR`, null],
      [`${P}Mail portal`, "postmaster"],
    ]);
    // The password as written, spaces and all; the note with its line break; and one that begins like a formula.
    expect(await reveal(k.actor, made[0].id, { what: "password" }, "SHOWN", ALL)).toBe("  Fw-Secret 1 ");
    expect(await reveal(k.actor, made[0].id, { what: "notes" }, "SHOWN", ALL)).toBe("Console: rack 2, port 4\nPIN 4411");
    expect(await reveal(k.actor, made[2].id, { what: "password" }, "SHOWN", ALL)).toBe("=Nvr-Secret-4");
    expect(await db.credentialEvent.count({ where: { actorId: k.user.id, action: "IMPORTED" } })).toBe(4);
    const audit = await db.auditLog.findFirstOrThrow({ where: { actorId: k.user.id, action: "vault.imported" } });
    expect(audit.changes).toEqual({ added: 4, changed: 0 });
    // Each line has an entry of its own too, so that it is found by its name (Phase 512).
    const lines = await db.auditLog.findMany({ where: { actorId: k.user.id, action: "credential.added" } });
    expect(lines.map((l) => l.entityId).sort()).toEqual(made.map((m) => m.id).sort());
    expect(lines.find((l) => l.entityId === made[3].id)?.changes).toEqual({ name: `${P}Mail portal`, site: `${P}File Plant`, customer: `${P}File Acme`, detail: "Cloud or web account, from Excel" });
    expect(JSON.stringify(await db.auditLog.findMany({ where: { actorId: k.user.id } }))).not.toContain("Secret");

    // The same file again: everything is already kept, nothing is doubled.
    const again = await validateVaultWorkbook(file, null);
    expect(again.rows.map((r) => r.kept)).toEqual([true, true, true, true]);
    expect(again.rows.map(previewOf).every((r) => r.action === "Already kept")).toBe(true);

    // Each problem names its line and says what to do.
    const bad = await validateVaultWorkbook(
      filled(
        [`${P}File Plant`, "Server", `${P}Good one`, "", "", "root", "Ok-1", ""],
        [`${P}File Plan`, "", `${P}A`, "", "", "root", "Ok-2", ""],
        ["", "Toaster", `${P}B`, "", "", "root", "Ok-3", ""],
        [`${P}File Plant`, "Server", "", "", "", "root", "", ""],
        [`${P}File Plant`, "Server", `${P}Good one`, "", "", "ROOT", "Ok-5", ""],
      ),
      null,
    );
    expect(bad.rows.map((r) => [r.line, r.errors.length])).toEqual([[2, 0], [3, 2], [4, 2], [5, 2], [6, 1]]);
    expect(bad.rows[1].errors).toEqual([expect.stringMatching(/^No site is named "INTP422 File Plan"\. Do you mean "INTP422 File Plant"\?$/), "Type is missing."]);
    expect(bad.rows[2].errors).toEqual(["Site is missing.", 'Type "Toaster" is not on the list.']);
    expect(bad.rows[3].errors).toEqual(["Name is missing.", "Password is missing."]);
    expect(bad.rows[4].errors).toEqual(["Line 2 has another password for this one. Keep the line that is right."]);
    // If a row slips past the check, the vault refuses it and nothing of the batch stays.
    const before = await db.credential.count({ where: { systemName: { startsWith: P } } });
    expect((await refusal(createMany(k.actor, [login("batch one"), { systemName: `${P}batch two`, kind: "server", siteId: "no-such-site", password: "x" }], null)))?.fieldErrors.siteId).toBeTruthy();
    expect(await db.credential.count({ where: { systemName: { startsWith: P } } })).toBe(before);
  });

  it("refuses files it cannot read, and rows outside the reach of whoever adds them", async () => {
    // Anything but the workbook the desk gives, a CSV file too.
    for (const other of ["", "Site,Type,Name,Password\r\nPlant,Server,S1,x"]) expect((await validateVaultWorkbook(Buffer.from(other), null)).error).toMatch(/^This is not an Excel workbook \(\.xlsx\)\. Download the format/);
    expect((await validateVaultWorkbook(passwordFormat([`${P}Any`]), null)).error).toMatch(/^The format is still empty\./);
    const missing = await validateVaultWorkbook(xlsx([{ name: "Passwords", headers: ["Name", "Password", "Port"], rows: [["x", "y", "1"]] }]), null);
    expect(missing.error).toMatch(/^This file is not in the desk's format\. Download the format/);
    expect(missing.notes).toEqual(['Sheet "Passwords" is not in the format: not read. It has no column "Site", "Type". The format has no column "Port".']);
    // A sheet with no line of column names has a login on its first line: none of it comes back.
    const headless = await validateVaultWorkbook(xlsx([{ name: "Passwords", headers: ["Core firewall", "admin", "S3cret-Pass!", "enable secret in the safe"], rows: [["x", "y", "z", "w"]] }]), null);
    for (const cell of ["Core firewall", "admin", "S3cret-Pass!", "enable secret"]) expect(JSON.stringify(headless)).not.toContain(cell);

    const mine = await db.site.create({ data: { name: `${P}Reach Mine` } });
    const theirs = await db.site.create({ data: { name: `${P}Reach Theirs` } });
    // Someone limited to their sites learns nothing of what lies outside them: another site and a
    // login kept there both read as unknown.
    const far = await db.customer.create({ data: { name: `${P}Reach Far Ltd`, sites: { connect: { id: theirs.id } } } });
    const product = await db.product.findFirstOrThrow();
    const state = await db.assetState.findFirstOrThrow();
    const farAsset = await db.asset.create({ data: { name: `${P}far asset`, tag: `INTP422-FAR-${Date.now()}`, productId: product.id, stateId: state.id, siteId: theirs.id } });
    const nearAsset = await db.asset.create({ data: { name: `${P}near asset`, tag: `INTP422-NEAR-${Date.now()}`, productId: product.id, stateId: state.id, siteId: mine.id } });
    const owner = await unlocked();
    await createCredential(owner.actor, login("R2", { siteId: theirs.id, kind: "server", username: "root" }), null);
    const lines = filled([`${P}Reach Mine`, "Server", `${P}R1`, "", "", "root", "a", ""], [`${P}Reach Theirs`, "Server", `${P}R2`, "", "", "root", "b", ""], ["", "Server", `${P}R3`, "", "", "root", "c", ""]);
    const rows = await validateVaultWorkbook(lines, [mine.id]);
    expect(rows.rows.map((r) => r.errors)).toEqual([[], [`"${P}Reach Theirs" is not one of your sites.`], ["Site is missing."]]);
    expect(rows.rows[1].kept).toBe(false);
    expect(JSON.stringify(rows.rows.map(previewOf))).not.toContain("Already kept");
    expect(JSON.stringify(rows.rows.map(previewOf))).not.toContain("Reach Far");
    // Someone who sees all is told what is really there.
    expect((await validateVaultWorkbook(lines, null)).rows[1]).toMatchObject({ kept: true, errors: [] });
    // Added by hand, the same holds: the site says whose the login is, and an asset elsewhere is unknown.
    const k2 = await unlocked();
    const made = await createCredential(k2.actor, login("R5", { siteId: mine.id, customerId: far.id }), [mine.id]);
    expect((await db.credential.findUniqueOrThrow({ where: { id: made.id } })).customerId).toBeNull();
    expect((await refusal(createCredential(k2.actor, login("R6", { siteId: mine.id, assetId: farAsset.id }), [mine.id])))?.fieldErrors.assetId).toEqual(["No asset has this tag."]);
    expect((await refusal(updateCredential(k2.actor, made.id, { systemName: `${P}R5`, kind: "firewall", siteId: mine.id, assetId: farAsset.id }, scopeWhere("SITE", [mine.id])!)))?.fieldErrors.assetId).toEqual(["No asset has this tag."]);
    await updateCredential(k2.actor, made.id, { systemName: `${P}R5`, kind: "firewall", siteId: mine.id, assetId: nearAsset.id }, scopeWhere("SITE", [mine.id])!);
    expect((await db.credential.findUniqueOrThrow({ where: { id: made.id } })).assetId).toBe(nearAsset.id);
    // A locked vault adds nothing from a file either.
    const k = await keeper();
    expect((await refusal(createMany(k.actor, [login("locked batch")], null)))?.reason).toBe("locked");
  });

  it("notes are replaced on their own, and the log says only that they changed", async () => {
    const k = await unlocked();
    const { id } = await createCredential(k.actor, login("notes"), null);
    await setNotes(k.actor, id, "Door code 7788", ALL);
    await setNotes(k.actor, id, "Door code 7788", ALL);
    expect(await reveal(k.actor, id, { what: "notes" }, "SHOWN", ALL)).toBe("Door code 7788");
    await setNotes(k.actor, id, "", ALL);
    expect((await db.credential.findUniqueOrThrow({ where: { id } })).notesSealed).toBeNull();
    const edits = await db.credentialEvent.findMany({ where: { credentialId: id, action: "EDITED" } });
    expect(edits.map((e) => e.detail)).toEqual(["Notes", "Notes"]);
    expect(JSON.stringify(edits)).not.toContain("7788");
  });
});

describe("a desk that was running before the vault", () => {
  it("gets the vault's role and rights when it starts with a vault key, and only then", async () => {
    // Everything is in place here (the seed made it): nothing to add.
    expect(await ensureVaultRights()).toBe(0);
    class Undo extends Error {}
    // Inside a transaction that is undone: the desk as it was before the vault.
    await db
      .$transaction(async (tx) => {
        await tx.role.deleteMany({ where: { name: "Password keeper" } });
        await tx.rolePermission.deleteMany({ where: { module: "passwords" } });
        // No key: nothing is written.
        expect(await ensureVaultRights(tx, false)).toBe(0);
        expect(await tx.role.count({ where: { name: "Password keeper" } })).toBe(0);
        // With a key: the role with its three rights, and the same three for Administrator.
        expect(await ensureVaultRights(tx, true)).toBe(7);
        const held = await tx.rolePermission.findMany({ where: { module: "passwords" }, select: { action: true, scope: true, role: { select: { name: true, isSystem: true } } } });
        expect(held.map((h) => `${h.role.name}:${h.action}:${h.scope}`).sort()).toEqual(
          ["Administrator", "Password keeper"].flatMap((r) => ["edit", "reveal", "view"].map((a) => `${r}:${a}:ALL`)),
        );
        expect(held.every((h) => h.role.isSystem)).toBe(true);
        expect(await tx.auditLog.count({ where: { action: "vault.rights_added" } })).toBeGreaterThan(0);
        // A second start adds nothing.
        expect(await ensureVaultRights(tx, true)).toBe(0);
        throw new Undo();
      })
      .catch((err) => {
        if (!(err instanceof Undo)) throw err;
      });
    expect(await db.role.count({ where: { name: "Password keeper" } })).toBe(1);
  });
});

describe("an account with no password of its own", () => {
  it("unlocks only from a session started after its authenticator app was set up", async () => {
    // Signs in with Microsoft only: setting up the app asked for no password.
    const user = await db.user.create({ data: { email: `ms-${Date.now()}${MARK}`, name: "P422 Microsoft", userType: "TECHNICIAN" } });
    const old = await db.session.create({ data: { tokenHash: randomBytes(16).toString("hex"), userId: user.id, expiresAt: new Date(Date.now() + 3_600_000), createdAt: new Date(Date.now() - 60_000) } });
    const secret = newTotpSecret();
    await turnOn(user.id, secret, totpStep() - 3, null);
    let step = totpStep() - 2;
    const code = () => totpCode(base32Decode(secret), ++step);
    const from = (sessionId: string): VaultActor => ({ id: user.id, name: user.name, sessionId, ip: "203.0.113.9" });
    // The session the app was set up in (left open, or taken) does not open the vault.
    expect(await unlockVault(from(old.id), code())).toMatchObject({ ok: false, error: expect.stringContaining("Sign out and sign in again") });
    expect(await unlockedUntil(from(old.id))).toBeNull();
    // A sign-in after it does.
    const fresh = await db.session.create({ data: { tokenHash: randomBytes(16).toString("hex"), userId: user.id, expiresAt: new Date(Date.now() + 3_600_000), createdAt: new Date(Date.now() + 1000) } });
    expect(await unlockVault(from(fresh.id), code())).toMatchObject({ ok: true });
  });
});

describe("opening too many", () => {
  it("a burst sent all at once gets no more than the limit, and nothing is opened unrecorded", async () => {
    const admin = await db.user.create({
      data: { email: `burst-admin-${Date.now()}${MARK}`, name: "P422 Burst Admin", userType: "TECHNICIAN", roles: { create: { role: { connect: { name: "Administrator" } } } } },
    });
    const k = await unlocked();
    // The same person in a second browser, unlocked too.
    const second = await db.session.create({ data: { tokenHash: randomBytes(16).toString("hex"), userId: k.user.id, expiresAt: new Date(Date.now() + 3_600_000), vaultUnlockedUntil: new Date(Date.now() + 600_000) } });
    const { id } = await createCredential(k.actor, login("burst"), null);
    const tries = REVEAL_LIMIT.max + 15;
    const results = await Promise.allSettled(Array.from({ length: tries }, () => reveal(k.actor, id, { what: "password" }, "COPIED", ALL)));
    const given = results.filter((r) => r.status === "fulfilled");
    expect(given).toHaveLength(REVEAL_LIMIT.max);
    expect(given.every((r) => r.status === "fulfilled" && r.value === "First-Pass-1!")).toBe(true);
    // Every refusal is the vault's own (too many, or locked by then), never a fault.
    expect(results.filter((r) => r.status === "rejected").every((r) => r.status === "rejected" && r.reason instanceof VaultError)).toBe(true);
    // As many entries as passwords handed out.
    expect(await db.credentialEvent.count({ where: { actorId: k.user.id, action: "COPIED" } })).toBe(REVEAL_LIMIT.max);
    // Locked in every browser of that person; the administrators told once.
    expect(await unlockedUntil(k.actor)).toBeNull();
    expect(await unlockedUntil({ id: k.user.id, sessionId: second.id })).toBeNull();
    expect(await db.auditLog.count({ where: { actorId: k.user.id, action: "vault.limit_reached" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: admin.id, entityId: k.user.id } })).toBe(1);
  });

  it("locks the vault, writes it down once and tells the administrators", async () => {
    const admin = await db.user.create({
      data: { email: `admin-${Date.now()}${MARK}`, name: "P422 Admin", userType: "TECHNICIAN", roles: { create: { role: { connect: { name: "Administrator" } } } } },
    });
    const k = await unlocked();
    const { id } = await createCredential(k.actor, login("busy"), null);
    // As if this person had opened passwords all through the last minutes.
    await db.credentialEvent.createMany({ data: Array.from({ length: REVEAL_LIMIT.max }, () => ({ credentialId: id, label: `${P}busy`, actorId: k.user.id, actorName: k.actor.name, action: "COPIED" })) });

    const stopped = await refusal(reveal(k.actor, id, { what: "password" }, "SHOWN", ALL));
    expect(stopped?.reason).toBe("refused");
    expect(await unlockedUntil(k.actor)).toBeNull();
    // Locked now, so the next try is told to unlock; one note, not one per try.
    expect((await refusal(reveal(k.actor, id, { what: "password" }, "SHOWN", ALL)))?.reason).toBe("locked");
    expect(await unlockVault(k.actor, k.code())).toMatchObject({ ok: true });
    expect((await refusal(reveal(k.actor, id, { what: "password" }, "SHOWN", ALL)))?.reason).toBe("refused");
    expect(await db.credentialEvent.count({ where: { actorId: k.user.id, action: "REFUSED" } })).toBe(2);
    expect(await db.auditLog.count({ where: { actorId: k.user.id, action: "vault.limit_reached" } })).toBe(1);
    const notes = await db.notification.findMany({ where: { userId: admin.id } });
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toContain(k.actor.name);
    // The person themself gets no such note.
    expect(await db.notification.count({ where: { userId: k.user.id } })).toBe(0);
  });
});