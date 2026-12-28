// Phase 422: the password vault. The only code that seals, opens or changes a kept password.
// Three rules hold everywhere below:
//  1. A password is opened or changed only from a session whose vault is unlocked (a code from the
//     person's authenticator app, good for a working day in that browser). The pages check the right
//     ("passwords"); this file checks the unlock, so no caller can skip it.
//  2. Every open and every change is written down, in the vault's own list (CredentialEvent), which counts
//     them and knows who knows what, and in the desk's audit log: who, what, when, from where.
//  3. No password, and no note, is ever written anywhere but sealed in its own column: not in the
//     log, not in the audit trail, not in an error.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { checkCode } from "@/lib/auth/two-factor";
import { looksLikeRecoveryCode } from "@/lib/auth/totp";
import { db } from "@/lib/db";
import type { Scope } from "@/lib/permissions";
import { notesPlace, openVault, passwordPlace, sealedPrefix, sealVault, vaultKeyId, VaultKeyError, vaultReady } from "./box";
import { FRESH_CODE_MINUTES, isCredentialKind, KEPT_EARLIER_PASSWORDS, kindLabel, MAX_NOTES_LENGTH, MAX_PASSWORD_LENGTH, UNLOCK_HOURS } from "./kinds";

type Tx = Prisma.TransactionClient;

/** How long a code keeps the vault open in one session. */
const UNLOCK_MS = UNLOCK_HOURS * 3_600_000;
/** More opens than this in the window is not a person at work: the vault locks and the administrators are told. */
export const REVEAL_LIMIT = { max: 30, minutes: 10 } as const;

export class VaultError extends Error {
  constructor(
    message: string,
    public fieldErrors: Record<string, string[]> = {},
    /** "locked": the session's vault must be unlocked first. "off": the server has no vault key. */
    public reason: "locked" | "off" | "refused" | "invalid" = "invalid",
  ) {
    super(message);
  }
}

/** Who is acting: the signed-in person and the session they act from. */
export type VaultActor = { id: string; name: string; sessionId: string; ip: string | null };

export const NOT_READY = "The password vault is not switched on: the server has no vault key (VAULT_KEY). See the deployment guide, Passwords.";
export const LOCKED = "Type the 6-digit code from your phone app first.";

function assertReady() {
  if (!vaultReady()) throw new VaultError(NOT_READY, {}, "off");
}

/** Opens a sealed value; one that cannot be opened is a refusal the page can show, not a crash. */
function opened(sealed: string, place: string): string {
  try {
    return openVault(sealed, place);
  } catch (err) {
    if (err instanceof VaultKeyError) throw new VaultError(err.message);
    throw err;
  }
}

/** Until when this session's vault is open, or null. The session must be the actor's own. */
export async function unlockedUntil(actor: Pick<VaultActor, "id" | "sessionId">, now = new Date()): Promise<Date | null> {
  const s = await db.session.findUnique({ where: { id: actor.sessionId }, select: { userId: true, vaultUnlockedUntil: true, expiresAt: true } });
  if (!s || s.userId !== actor.id || s.expiresAt < now) return null;
  return s.vaultUnlockedUntil && s.vaultUnlockedUntil > now ? s.vaultUnlockedUntil : null;
}

/**
 * Until when the code typed in this session still counts as just typed, or null. For what must not
 * be possible at a computer left open during the day: letting someone else in.
 */
export async function freshUntil(actor: Pick<VaultActor, "id" | "sessionId">, now = new Date()): Promise<Date | null> {
  const until = await unlockedUntil(actor, now);
  if (!until) return null;
  // An unlock always lasts UNLOCK_MS, so its end says when the code was typed.
  const fresh = new Date(until.getTime() - UNLOCK_MS + FRESH_CODE_MINUTES * 60_000);
  return fresh > now ? fresh : null;
}

async function assertUnlocked(actor: VaultActor) {
  assertReady();
  if (!(await unlockedUntil(actor))) throw new VaultError(LOCKED, {}, "locked");
}

/**
 * Opens the vault for this session with a code from the person's authenticator app. A recovery
 * code does not open it (those are for getting back into an account, and each works once).
 * Wrong codes count towards the account's limit, as everywhere.
 */
export async function unlockVault(actor: VaultActor, typed: string): Promise<{ ok: true; until: Date } | { ok: false; error: string; needsSetup?: boolean }> {
  if (!vaultReady()) return { ok: false, error: NOT_READY };
  const user = await db.user.findUnique({ where: { id: actor.id }, select: { totpEnabledAt: true, totpSecret: true, passwordHash: true } });
  if (!user?.totpEnabledAt || !user.totpSecret) {
    return { ok: false, needsSetup: true, error: "The vault opens with a code from an authenticator app. Set up two-factor sign-in in My account first." };
  }
  // An account with no password (Microsoft sign-in only) sets up its app without typing one, so a
  // session left open, or taken, could bind a stranger's phone and then open the vault with it.
  // Such an account unlocks only from a session started after the app was set up: that sign-in
  // went through Microsoft and the code.
  if (!user.passwordHash) {
    const session = await db.session.findUnique({ where: { id: actor.sessionId }, select: { userId: true, createdAt: true } });
    if (!session || session.userId !== actor.id) return { ok: false, error: "Sign in again, then unlock the vault." };
    if (session.createdAt < user.totpEnabledAt) return { ok: false, error: "Two-factor sign-in was set up after you signed in here. Sign out and sign in again, then unlock the vault." };
  }
  const code = typed.trim();
  if (looksLikeRecoveryCode(code)) return { ok: false, error: "Type the 6-digit code from your authenticator app. Recovery codes do not open the vault." };
  const checked = await checkCode(actor.id, code, actor.ip, "account");
  if (!checked.ok) return { ok: false, error: checked.error };
  const until = new Date(Date.now() + UNLOCK_MS);
  const { count } = await db.session.updateMany({ where: { id: actor.sessionId, userId: actor.id }, data: { vaultUnlockedUntil: until } });
  if (count !== 1) return { ok: false, error: "Sign in again, then unlock the vault." };
  await audit({ actorId: actor.id, action: "vault.unlocked", entityType: "User", entityId: actor.id, ipAddress: actor.ip, changes: { hours: UNLOCK_HOURS } });
  return { ok: true, until };
}

export async function lockVault(actor: Pick<VaultActor, "id" | "sessionId">) {
  await db.session.updateMany({ where: { id: actor.sessionId, userId: actor.id }, data: { vaultUnlockedUntil: null } });
}

/** The logins a person may touch, as a filter. Every function below that names a login takes one. */
export type CredentialScope = Prisma.CredentialWhereInput;

/** The logins a right's scope reaches: all, or those at the person's sites; null for none. */
export function scopeWhere(scope: Scope | null, siteIds: readonly string[]): CredentialScope | null {
  if (scope === "ALL") return {};
  if (scope === "SITE" && siteIds.length) return { siteId: { in: [...siteIds] } };
  return null;
}

export type CredentialInput = {
  systemName: string;
  kind: string;
  customerId?: string | null;
  siteId?: string | null;
  assetId?: string | null;
  hostname?: string | null;
  address?: string | null;
  port?: number | null;
  username?: string | null;
  rotateEveryDays?: number | null;
};

const clean = (v: string | null | undefined) => v?.trim() || null;

/** The sites a scope is limited to, or null when it reaches every login. */
const sitesOf = (scope: CredentialScope): string[] | null => (scope.siteId as { in?: string[] } | undefined)?.in ?? null;

/**
 * Checks and tidies the plain details; throws VaultError with the fields at fault. `reach`: the
 * sites of someone limited to their sites (null when the right reaches all). Such a person names
 * no customer of their own choosing (the site says whose the login is) and no asset from elsewhere.
 */
async function checkedInput(tx: Tx, input: CredentialInput, reach: readonly string[] | null) {
  const errors: Record<string, string[]> = {};
  const systemName = input.systemName.trim();
  if (!systemName) errors.systemName = ["Required."];
  else if (systemName.length > 200) errors.systemName = ["At most 200 characters."];
  if (!isCredentialKind(input.kind)) errors.kind = ["Choose a kind from the list."];
  const hostname = clean(input.hostname);
  if (hostname && hostname.length > 255) errors.hostname = ["At most 255 characters."];
  const address = clean(input.address);
  if (address && address.length > 255) errors.address = ["At most 255 characters."];
  const username = clean(input.username);
  if (username && username.length > 200) errors.username = ["At most 200 characters."];
  const port = input.port ?? null;
  if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) errors.port = ["A port is a whole number from 1 to 65535."];
  const rotateEveryDays = input.rotateEveryDays ?? null;
  if (rotateEveryDays !== null && (!Number.isInteger(rotateEveryDays) || rotateEveryDays < 1 || rotateEveryDays > 3650)) errors.rotateEveryDays = ["A whole number of days from 1 to 3650, or empty."];

  let customerId = input.customerId || null;
  const siteId = input.siteId || null;
  const assetId = input.assetId || null;
  if (customerId && !(await tx.customer.findUnique({ where: { id: customerId }, select: { id: true } }))) errors.customerId = ["Choose a customer from the list."];
  if (siteId) {
    const site = await tx.site.findUnique({ where: { id: siteId }, select: { customerId: true } });
    if (!site) errors.siteId = ["Choose a site from the list."];
    else if (site.customerId && customerId && site.customerId !== customerId) errors.siteId = ["This site belongs to another customer."];
    // A site says whose it is.
    else if (site.customerId && !customerId) customerId = site.customerId;
  }
  if (reach && siteId && !errors.siteId) customerId = (await tx.site.findUnique({ where: { id: siteId }, select: { customerId: true } }))?.customerId ?? null;
  if (assetId) {
    const asset = await tx.asset.findUnique({ where: { id: assetId }, select: { siteId: true } });
    if (!asset || (reach && (!asset.siteId || !reach.includes(asset.siteId)))) errors.assetId = ["No asset has this tag."];
  }
  if (Object.keys(errors).length) throw new VaultError("Check the highlighted fields.", errors);
  return { systemName, kind: input.kind, customerId, siteId, assetId, hostname, address, port, username, rotateEveryDays };
}

function checkedPassword(password: string): string {
  if (!password) throw new VaultError("Check the highlighted fields.", { password: ["Required."] });
  if (password.length > MAX_PASSWORD_LENGTH) throw new VaultError("Check the highlighted fields.", { password: [`At most ${MAX_PASSWORD_LENGTH} characters.`] });
  return password;
}

function checkedNotes(notes: string | null | undefined): string | null {
  const n = notes?.trim() || null;
  if (n && n.length > MAX_NOTES_LENGTH) throw new VaultError("Check the highlighted fields.", { notes: [`At most ${MAX_NOTES_LENGTH} characters.`] });
  return n;
}

type EventAction = "CREATED" | "EDITED" | "CHANGED" | "SHOWN" | "COPIED" | "NOTES_SHOWN" | "ARCHIVED" | "RESTORED" | "IMPORTED" | "REFUSED" | "ACCESS_GIVEN" | "ACCESS_CHANGED" | "ACCESS_TAKEN";

/**
 * What each is called in the audit log (its words are in lib/audit-labels.ts). Access is not among them: it has
 * entries of its own (vault.access_given and so on). Not "password.…": those are about someone's own sign-in, and
 * the evidence pack takes them all; it holds only counts of what is done here.
 */
const AUDIT_ACTION: Partial<Record<EventAction, string>> = {
  CREATED: "credential.added",
  IMPORTED: "credential.added",
  EDITED: "credential.details_changed",
  CHANGED: "credential.changed",
  SHOWN: "credential.shown",
  COPIED: "credential.copied",
  NOTES_SHOWN: "credential.notes_shown",
  ARCHIVED: "credential.archived",
  RESTORED: "credential.restored",
  REFUSED: "credential.refused",
};

/** Writes one line in the vault's own list and, in the same step, in the audit log: names only, never a password. */
async function logEvent(tx: Tx | typeof db, actor: VaultActor, credential: { id: string; systemName: string }, action: EventAction, detail?: string) {
  await tx.credentialEvent.create({
    data: { credentialId: credential.id, label: credential.systemName.slice(0, 200), actorId: actor.id, actorName: actor.name.slice(0, 200), action, detail: detail?.slice(0, 500) ?? null, ipAddress: actor.ip },
  });
  const said = AUDIT_ACTION[action];
  if (!said) return;
  const at = await tx.credential.findUnique({ where: { id: credential.id }, select: { site: { select: { name: true } }, customer: { select: { name: true } } } });
  await audit(
    {
      actorId: actor.id, action: said, entityType: "Credential", entityId: credential.id, ipAddress: actor.ip,
      changes: { name: credential.systemName.slice(0, 200), ...(at?.site ? { site: at.site.name } : {}), ...(at?.customer ? { customer: at.customer.name } : {}), ...(detail ? { detail: detail.slice(0, 500) } : {}) },
    },
    tx,
  );
}

/** Writes password version `version` of a login and drops the versions too old to keep. */
async function writeSecret(tx: Tx, credentialId: string, version: number, password: string, actorId: string) {
  await tx.credentialSecret.create({ data: { credentialId, version, sealed: sealVault(password, passwordPlace(credentialId, version)), createdById: actorId } });
  await tx.credentialSecret.deleteMany({ where: { credentialId, version: { lt: version - KEPT_EARLIER_PASSWORDS } } });
}

/** Adds a login with its first password. `how` is IMPORTED when it comes from a file. */
/** `siteIds`: for someone whose right reaches only their sites, those sites; null when it reaches all. */
export async function createCredential(actor: VaultActor, input: CredentialInput & { password: string; notes?: string | null }, siteIds: readonly string[] | null, how: "CREATED" | "IMPORTED" = "CREATED"): Promise<{ id: string }> {
  await assertUnlocked(actor);
  return db.$transaction((tx) => createIn(tx, actor, input, siteIds, how));
}

type NewCredential = CredentialInput & { password: string; notes?: string | null };

async function createIn(tx: Tx, actor: VaultActor, input: NewCredential, siteIds: readonly string[] | null, how: "CREATED" | "IMPORTED"): Promise<{ id: string }> {
  const password = checkedPassword(input.password);
  const notes = checkedNotes(input.notes);
  const data = await checkedInput(tx, input, siteIds);
  // Someone limited to their sites adds logins there only.
  if (siteIds && (!data.siteId || !siteIds.includes(data.siteId))) throw new VaultError("Check the highlighted fields.", { siteId: ["Choose one of your own sites."] });
  const made = await tx.credential.create({ data: { ...data, createdById: actor.id, currentVersion: 1, passwordChangedAt: new Date() }, select: { id: true, systemName: true } });
  if (notes) await tx.credential.update({ where: { id: made.id }, data: { notesSealed: sealVault(notes, notesPlace(made.id)) } });
  await writeSecret(tx, made.id, 1, password, actor.id);
  await logEvent(tx, actor, made, how, how === "IMPORTED" ? `${kindLabel(data.kind)}, from Excel` : kindLabel(data.kind));
  return { id: made.id };
}

/**
 * Adds many logins from a file, all or none. The rows were checked first (lib/vault/import.ts).
 * `changes` (Phase 512): logins already kept whose password in the file is the one to use from now on;
 * the one before stays among the previous ones.
 */
export async function createMany(actor: VaultActor, inputs: NewCredential[], siteIds: readonly string[] | null, changes: { id: string; password: string }[] = []): Promise<number> {
  await assertUnlocked(actor);
  const scope = siteIds ? { siteId: { in: [...siteIds] } } : {};
  await db.$transaction(
    async (tx) => {
      for (const input of inputs) await createIn(tx, actor, input, siteIds, "IMPORTED");
      for (const c of changes) await changeIn(tx, actor, c.id, checkedPassword(c.password), scope);
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  if (inputs.length || changes.length) await audit({ actorId: actor.id, action: "vault.imported", entityType: "User", entityId: actor.id, ipAddress: actor.ip, changes: { added: inputs.length, changed: changes.length } });
  return inputs.length;
}

/**
 * Phase 512: which of these logins have another password than the one given: a file whose sheet
 * disagrees with what is kept. Says only that they differ, from an unlocked session, and leaves a line
 * in the audit trail. One that cannot be opened counts as the same: it is left alone.
 */
export async function differing(actor: VaultActor, given: { id: string; password: string }[], scope: CredentialScope): Promise<Set<string>> {
  await assertUnlocked(actor);
  if (!given.length) return new Set();
  const rows = await db.credential.findMany({ where: { AND: [{ id: { in: given.map((g) => g.id) } }, scope] }, select: { id: true, currentVersion: true, secrets: { select: { version: true, sealed: true } } } });
  const out = new Set<string>();
  for (const g of given) {
    const row = rows.find((r) => r.id === g.id);
    const secret = row?.secrets.find((s) => s.version === row.currentVersion);
    if (!row || !secret) continue;
    try {
      if (openVault(secret.sealed, passwordPlace(row.id, row.currentVersion)) !== g.password) out.add(row.id);
    } catch (err) {
      if (!(err instanceof VaultKeyError)) throw err;
    }
  }
  await audit({ actorId: actor.id, action: "vault.compared", entityType: "User", entityId: actor.id, ipAddress: actor.ip, changes: { compared: rows.length, different: out.size } });
  return out;
}

const FIELD_LABELS: Record<string, string> = {
  systemName: "System name", kind: "Kind", customerId: "Customer", siteId: "Site", assetId: "Asset", hostname: "Host name", address: "Address", port: "Port", username: "User name", rotateEveryDays: "Change every",
};

/** Whether a login at `siteId` would be inside `scope` (which is all logins, or those at some sites). */
function stillInScope(siteId: string | null, scope: CredentialScope): boolean {
  const sites = sitesOf(scope);
  return !sites || (siteId !== null && sites.includes(siteId));
}

/** Changes a login's plain details, and its notes when `notes` is given (null clears them). */
export async function updateCredential(actor: VaultActor, id: string, input: CredentialInput & { notes?: string | null }, scope: CredentialScope): Promise<void> {
  await assertUnlocked(actor);
  const notes = input.notes === undefined ? undefined : checkedNotes(input.notes);
  await db.$transaction(async (tx) => {
    const before = await tx.credential.findFirst({ where: { AND: [{ id }, scope] } });
    if (!before) throw new VaultError("This login no longer exists.");
    // Still within reach after the change: a login is not moved to where its editor cannot see it.
    if (input.siteId && !stillInScope(input.siteId, scope)) throw new VaultError("Check the highlighted fields.", { siteId: ["Choose one of your own sites."] });
    const data = await checkedInput(tx, input, sitesOf(scope));
    if (!stillInScope(data.siteId, scope)) throw new VaultError("Check the highlighted fields.", { siteId: ["Choose one of your own sites."] });
    const changed = Object.keys(FIELD_LABELS).filter((k) => (before as Record<string, unknown>)[k] !== (data as Record<string, unknown>)[k]).map((k) => FIELD_LABELS[k]);
    let notesSealed: string | null | undefined;
    if (notes !== undefined) {
      const had = before.notesSealed ? opened(before.notesSealed, notesPlace(id)) : null;
      if (had !== notes) {
        notesSealed = notes ? sealVault(notes, notesPlace(id)) : null;
        changed.push("Notes");
      }
    }
    if (!changed.length) return;
    await tx.credential.update({ where: { id }, data: { ...data, ...(notesSealed !== undefined ? { notesSealed } : {}) } });
    // The names of what changed, never the values.
    await logEvent(tx, actor, { id, systemName: data.systemName }, "EDITED", changed.join(", "));
  });
}

/** Replaces a login's notes (empty clears them). */
export async function setNotes(actor: VaultActor, id: string, text: string | null, scope: CredentialScope): Promise<void> {
  await assertUnlocked(actor);
  const notes = checkedNotes(text);
  await db.$transaction(async (tx) => {
    const before = await tx.credential.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true, systemName: true, notesSealed: true } });
    if (!before) throw new VaultError("This login no longer exists.");
    let had: string | null = null;
    try {
      had = before.notesSealed ? openVault(before.notesSealed, notesPlace(id)) : null;
    } catch (err) {
      // Notes sealed with a lost key cannot be read, but can be replaced.
      if (!(err instanceof VaultKeyError)) throw err;
      had = "\u0000unreadable";
    }
    if (had === notes) return;
    await tx.credential.update({ where: { id }, data: { notesSealed: notes ? sealVault(notes, notesPlace(id)) : null } });
    await logEvent(tx, actor, before, "EDITED", "Notes");
  });
}

/** The change itself, or the login as it is when the password given is the one it already has. */
async function changeIn(tx: Tx, actor: VaultActor, id: string, password: string, scope: CredentialScope): Promise<{ version: number; same?: undefined } | { same: { id: string; systemName: string } }> {
  if (!(await tx.credential.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true } }))) throw new VaultError("This login no longer exists.");
  // The row is locked so two changes at once get two versions, not one.
  const [row] = await tx.$queryRaw<{ id: string; systemName: string; currentVersion: number }[]>`SELECT id, "systemName", "currentVersion" FROM "Credential" WHERE id = ${id} FOR UPDATE`;
  if (!row) throw new VaultError("This login no longer exists.");
  const current = await tx.credentialSecret.findUnique({ where: { credentialId_version: { credentialId: id, version: row.currentVersion } }, select: { sealed: true } });
  // A current password that cannot be opened (sealed with a lost key) can still be replaced.
  let same = false;
  try {
    same = !!current && openVault(current.sealed, passwordPlace(id, row.currentVersion)) === password;
  } catch (err) {
    if (!(err instanceof VaultKeyError)) throw err;
  }
  if (same) return { same: row };
  const version = row.currentVersion + 1;
  await writeSecret(tx, id, version, password, actor.id);
  await tx.credential.update({ where: { id }, data: { currentVersion: version, passwordChangedAt: new Date() } });
  await logEvent(tx, actor, row, "CHANGED", `Version ${version}`);
  return { version };
}

/** Gives a login a new password. The one before stays readable, up to the number kept. */
export async function changePassword(actor: VaultActor, id: string, newPassword: string, scope: CredentialScope): Promise<{ version: number }> {
  await assertUnlocked(actor);
  const password = checkedPassword(newPassword);
  const done = await db.$transaction((tx) => changeIn(tx, actor, id, password, scope));
  if (done.same) {
    // Written down: typing a password here says whether it is the current one, and someone who
    // may change passwords but not show them could try guesses that way.
    await db.$transaction((tx) => logEvent(tx, actor, done.same, "REFUSED", "The new password typed was the one it already has"));
    throw new VaultError("Check the highlighted fields.", { password: ["This is the password it already has."] });
  }
  return { version: done.version };
}

/**
 * Takes one of this person's opens in the window and writes it to the log, or refuses. The count
 * and the entry are one step, one person at a time: a burst of requests sent together cannot each
 * see room under the limit. The entry is written BEFORE the value is opened, so nothing is ever
 * opened unrecorded. Past the limit the person's vault locks, in every browser, and administrators
 * are told.
 */
const LIMIT_TEXT = `More than ${REVEAL_LIMIT.max} passwords opened in ${REVEAL_LIMIT.minutes} minutes`;

async function takeReveal(actor: VaultActor, credential: { id: string; systemName: string }, action: "SHOWN" | "COPIED" | "NOTES_SHOWN", detail?: string): Promise<boolean> {
  const since = new Date(Date.now() - REVEAL_LIMIT.minutes * 60_000);
  const { opens, told } = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`vault-reveal:${actor.id}`}, 0))`;
    const count = await tx.credentialEvent.count({ where: { actorId: actor.id, action: { in: ["SHOWN", "COPIED", "NOTES_SHOWN"] }, at: { gte: since } } });
    if (count < REVEAL_LIMIT.max) {
      await logEvent(tx, actor, credential, action, detail);
      return { opens: count, told: true };
    }
    // Refused, and written down. The first refusal of a burst also tells the administrators; it is
    // found here, under the same lock, so a burst of refusals tells them once.
    const before = await tx.credentialEvent.count({ where: { actorId: actor.id, action: "REFUSED", detail: LIMIT_TEXT, at: { gte: since } } });
    await logEvent(tx, actor, credential, "REFUSED", LIMIT_TEXT);
    await tx.session.updateMany({ where: { userId: actor.id }, data: { vaultUnlockedUntil: null } });
    return { opens: count, told: before > 0 };
  });
  if (opens < REVEAL_LIMIT.max) return true;
  if (!told) {
    // Once per burst: an audit entry and a note under the bell of everyone who manages users.
    await audit({ actorId: actor.id, action: "vault.limit_reached", entityType: "User", entityId: actor.id, ipAddress: actor.ip, changes: { opens, minutes: REVEAL_LIMIT.minutes } });
    const admins = await db.user.findMany({
      where: { isActive: true, userType: "TECHNICIAN", id: { not: actor.id }, roles: { some: { role: { permissions: { some: { module: "admin.users", action: "manage" } } } } } },
      select: { id: true },
    });
    if (admins.length) {
      await db.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          title: `Passwords: ${actor.name} opened more than ${REVEAL_LIMIT.max} in ${REVEAL_LIMIT.minutes} minutes`,
          body: "Their vault was locked. If this was not expected, switch off their sign-in and change the passwords they opened: the audit log lists them.",
          link: "/admin/audit-log?entity=Credential",
          entityType: "User",
          entityId: actor.id,
        })),
      });
    }
  }
  return false;
}

export type Reveal = { what: "password"; version?: number } | { what: "notes" };

/**
 * Opens a kept password (the current one, or an earlier version) or a login's notes, and writes
 * down that it was shown or copied. The only way a sealed value leaves this file.
 */
export async function reveal(actor: VaultActor, id: string, which: Reveal, how: "SHOWN" | "COPIED", scope: CredentialScope): Promise<string> {
  await assertUnlocked(actor);
  const credential = await db.credential.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true, systemName: true, currentVersion: true, notesSealed: true } });
  if (!credential) throw new VaultError("This login no longer exists.");
  const over = () => new VaultError(`You have opened more than ${REVEAL_LIMIT.max} passwords in ${REVEAL_LIMIT.minutes} minutes. The vault is locked for now and your administrators have been told.`, {}, "refused");
  if (which.what === "notes") {
    if (!(await takeReveal(actor, credential, "NOTES_SHOWN"))) throw over();
    return credential.notesSealed ? opened(credential.notesSealed, notesPlace(id)) : "";
  }
  const version = which.version ?? credential.currentVersion;
  const secret = await db.credentialSecret.findUnique({ where: { credentialId_version: { credentialId: id, version } }, select: { sealed: true } });
  if (!secret) throw new VaultError("That earlier password is no longer kept.");
  if (!(await takeReveal(actor, credential, how, version === credential.currentVersion ? "Current password" : `Earlier password (version ${version})`))) throw over();
  return opened(secret.sealed, passwordPlace(id, version));
}

/** Hides a login from the list, or brings it back. Nothing is deleted. */
export async function setArchived(actor: VaultActor, id: string, isArchived: boolean, scope: CredentialScope): Promise<void> {
  await assertUnlocked(actor);
  const credential = await db.credential.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true, systemName: true, isArchived: true } });
  if (!credential) throw new VaultError("This login no longer exists.");
  if (credential.isArchived === isArchived) return;
  await db.$transaction(async (tx) => {
    await tx.credential.update({ where: { id }, data: { isArchived } });
    await logEvent(tx, actor, credential, isArchived ? "ARCHIVED" : "RESTORED");
  });
}

/** Whether a password is past its "change every" day. */
export function changeDue(c: { rotateEveryDays: number | null; passwordChangedAt: Date | null }, now = new Date()): boolean {
  if (!c.rotateEveryDays || !c.passwordChangedAt) return false;
  return now.getTime() - c.passwordChangedAt.getTime() > c.rotateEveryDays * 86_400_000;
}
// Phase 431: changing the vault key -----------------------------------------------------------

export type ResealResult = {
  /** Values now sealed with the key in use that another key had sealed. */
  resealed: number;
  /** Values no key this server holds can open: left exactly as they were. */
  unreadable: number;
  /** Values someone changed, or removed, while this ran: left untouched. Running it again takes what is still to do. */
  changedMeanwhile: number;
};

const RESEAL_BATCH = 200;

/**
 * Seals again, with the key in use, every kept value that another key sealed: each version of each password and
 * each login's notes, archived logins too. This is the middle step of a change of key (docs/DEPLOYMENT.md,
 * Passwords): the server holds the new key and the previous one, and after this nothing needs the previous one.
 *
 * Safe to stop and to run again: each value is one small write, and one already sealed with the key in use is
 * skipped. A value is written only after the key in use, alone, has opened the new text back to the same
 * password, and only if the row still holds what was read, so a change made meanwhile is never overwritten.
 * A value that cannot be opened is counted and left alone. No password changes, so no login gets an entry of its
 * own; the audit log gets one, with the counts, also when a run breaks off part-way.
 */
export async function resealVault(actor: VaultActor): Promise<ResealResult> {
  await assertUnlocked(actor);
  const keyId = vaultKeyId()!;
  const mine = sealedPrefix(keyId);
  // Named, so the check below cannot fall back on the previous key.
  const keyInUse = process.env.VAULT_KEY ?? "";
  const result: ResealResult = { resealed: 0, unreadable: 0, changedMeanwhile: 0 };

  const again = (sealed: string, place: string): string | null => {
    let plain: string;
    try {
      plain = openVault(sealed, place);
    } catch (err) {
      if (err instanceof VaultKeyError) return null;
      throw err;
    }
    const fresh = sealVault(plain, place);
    if (!fresh.startsWith(mine) || openVault(fresh, place, keyInUse) !== plain) throw new Error("The vault could not read back what it had just sealed. Nothing more was changed.");
    return fresh;
  };

  let complete = false;
  try {
    for (let after = ""; ; ) {
      const rows = await db.credentialSecret.findMany({
        where: { id: { gt: after }, NOT: { sealed: { startsWith: mine } } },
        orderBy: { id: "asc" },
        take: RESEAL_BATCH,
        select: { id: true, credentialId: true, version: true, sealed: true },
      });
      if (!rows.length) break;
      for (const row of rows) {
        const fresh = again(row.sealed, passwordPlace(row.credentialId, row.version));
        if (!fresh) result.unreadable += 1;
        else if ((await db.credentialSecret.updateMany({ where: { id: row.id, sealed: row.sealed }, data: { sealed: fresh } })).count) result.resealed += 1;
        else result.changedMeanwhile += 1;
      }
      after = rows[rows.length - 1].id;
    }

    for (let after = ""; ; ) {
      const rows = await db.credential.findMany({
        where: { id: { gt: after }, notesSealed: { not: null }, NOT: { notesSealed: { startsWith: mine } } },
        orderBy: { id: "asc" },
        take: RESEAL_BATCH,
        select: { id: true, notesSealed: true, updatedAt: true },
      });
      if (!rows.length) break;
      for (const row of rows) {
        const fresh = again(row.notesSealed!, notesPlace(row.id));
        if (!fresh) result.unreadable += 1;
        // "Last changed" stays what it was: nobody changed this login. The row must be exactly the one read (its
        // notes and its date): had anything on it changed since, putting the old date back would hide that change.
        else if ((await db.credential.updateMany({ where: { id: row.id, notesSealed: row.notesSealed, updatedAt: row.updatedAt }, data: { notesSealed: fresh, updatedAt: row.updatedAt } })).count) result.resealed += 1;
        else result.changedMeanwhile += 1;
      }
      after = rows[rows.length - 1].id;
    }
    complete = true;
  } finally {
    await audit({ actorId: actor.id, action: "vault.resealed", entityType: "Vault", ipAddress: actor.ip, changes: { ...result, keyId, complete } });
  }
  return result;
}
