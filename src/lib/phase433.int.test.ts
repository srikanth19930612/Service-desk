// Phase 433: the evidence pack. What an auditor is handed holds the records it says it does, for
// the period asked for, with a list of its files that matches them; making it is written to the
// audit log with the pack's SHA-256; and no secret the desk keeps reaches it, whatever is seeded.
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PasswordSchema } from "@/lib/auth/password";
import { db } from "@/lib/db";
import { auditDetails, buildEvidencePack, earlierPacks, EVIDENCE_MAX_DAYS, EvidenceError, evidencePeriod, passwordRule, shownError } from "@/lib/evidence/pack";
import { crc32 } from "@/lib/zip";

const RUN = randomBytes(4).toString("hex");
const MARK = `@p433-${RUN}.int.test`;
const ROLE = `P433 auditor ${RUN}`;
const ZONE = "Asia/Kolkata";
const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

// Things the desk keeps that a pack must never hold. Each is seeded below, where a careless query would find it.
const NEEDLES = {
  passwordHash: `$2b$12$P433${RUN}NeedleHashNeedleHashNeedleHashNeedleHashNeedle`,
  totpSecret: `P433TOTP${RUN.toUpperCase()}NEEDLESECRET`,
  recoveryCode: `p433-${RUN}-recovery-needle`,
  sessionToken: `p433-${RUN}-session-token-hash-needle`,
  resetToken: `p433-${RUN}-reset-token-hash-needle`,
  keyHash: `p433-${RUN}-api-key-hash-needle`,
  sealedPassword: `vk2:00000000:P433${RUN}SealedPasswordNeedle`,
  sealedNotes: `vk2:00000000:P433${RUN}SealedNotesNeedle`,
  vaultSystem: `P433 ${RUN} needle firewall`,
  smtpPassword: `P433-${RUN}-smtp-password-needle`,
  channelUrl: `https://hooks.example/p433-${RUN}-needle`,
  // Personal details of a saved account, and what an error text can carry.
  phone: `+91 p433 ${RUN} phone`,
  costPerHour: `4337${parseInt(RUN.slice(0, 4), 16)}.25`,
  errorAddress: `victim@p433-${RUN}.example`,
  errorQuery: `p433-${RUN}-query-token`,
};

/** The entries of a stored ZIP, by name, as bytes: read from its central directory, each checked against its CRC. */
function unzip(buf: Uint8Array) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = buf.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(buf.subarray(at + 46, at + 46 + nameLen));
    const localNameLen = v.getUint16(local + 26, true);
    const data = buf.subarray(local + 30 + localNameLen, local + 30 + localNameLen + size);
    expect(crc32(data)).toBe(crc);
    out.set(name, data);
    at += 46 + nameLen;
  }
  return out;
}
const textOf = (files: Map<string, Uint8Array>, name: string) => new TextDecoder().decode(files.get(name)!);

const now = new Date();
const hoursAgo = (n: number) => new Date(now.getTime() - n * 3_600_000);
let actor = { id: "", name: "" };
let subjectId = "";
let credentialId = "";
let reviewId = "";
let drillId = 0;
let roleId = "";
let backupId = 0;
const backupName = `p433-${RUN}-20261224-0215`;

beforeAll(async () => {
  const auditor = await db.user.create({ data: { email: `auditor${MARK}`, name: `P433 Auditor ${RUN}`, userType: "TECHNICIAN", passwordHash: NEEDLES.passwordHash, lastLoginAt: hoursAgo(2) } });
  actor = { id: auditor.id, name: auditor.name };
  roleId = (await db.role.create({ data: { name: ROLE, permissions: { create: [{ module: "admin.data", action: "manage" }, { module: "admin.users", action: "manage" }] }, users: { create: [{ userId: auditor.id }] } } })).id;
  // A technician with every kind of secret on their row.
  const subject = await db.user.create({
    data: { email: `subject${MARK}`, name: `P433 Subject ${RUN}`, userType: "TECHNICIAN", passwordHash: NEEDLES.passwordHash, totpSecret: NEEDLES.totpSecret, totpEnabledAt: hoursAgo(50), recoveryCodes: [NEEDLES.recoveryCode], lastLoginAt: hoursAgo(3) },
  });
  subjectId = subject.id;
  await db.session.create({ data: { tokenHash: NEEDLES.sessionToken, userId: subject.id, expiresAt: new Date(now.getTime() + 3_600_000) } });
  await db.passwordResetToken.create({ data: { tokenHash: NEEDLES.resetToken, userId: subject.id, expiresAt: new Date(now.getTime() + 3_600_000) } });
  await db.apiKey.create({ data: { name: `P433 ${RUN} monitoring`, prefix: `sdk_p433${RUN}`, hash: NEEDLES.keyHash, scopes: ["requests.read"], userId: subject.id, createdById: auditor.id, expiresAt: null } });
  const credential = await db.credential.create({ data: { systemName: NEEDLES.vaultSystem, username: "admin", notesSealed: NEEDLES.sealedNotes, currentVersion: 1, createdById: auditor.id, secrets: { create: [{ version: 1, sealed: NEEDLES.sealedPassword, createdById: auditor.id }] } } });
  credentialId = credential.id;
  await db.credentialEvent.createMany({
    data: [
      { credentialId: credential.id, label: NEEDLES.vaultSystem, actorId: subject.id, actorName: subject.name, action: `P433${RUN}SHOWN`, at: hoursAgo(5) },
      { credentialId: credential.id, label: NEEDLES.vaultSystem, actorId: subject.id, actorName: subject.name, action: `P433${RUN}SHOWN`, at: hoursAgo(4) },
    ],
  });

  // The audit trail of the period, and one entry from long before it.
  await db.auditLog.createMany({
    data: [
      { actorId: subject.id, action: "login", entityType: "User", entityId: subject.id, ipAddress: "203.0.113.5", createdAt: hoursAgo(3) },
      { actorId: null, actorType: "system", action: "login.held_back", entityType: "User", entityId: subject.id, ipAddress: "198.51.100.77", changes: { address: `subject${MARK}` }, createdAt: hoursAgo(6) },
      { actorId: subject.id, action: "two_factor.enabled", entityType: "User", entityId: subject.id, createdAt: hoursAgo(50) },
      { actorId: auditor.id, action: "update", entityType: "Setting.mail", changes: { host: "smtp.example", password: NEEDLES.smtpPassword }, createdAt: hoursAgo(7) },
      { actorId: auditor.id, action: "update", entityType: "Setting.alertChannel", changes: { enabled: true, url: NEEDLES.channelUrl }, createdAt: hoursAgo(7) },
      // A saved account, as the form writes it: what it says about access, and personal details beside it.
      { actorId: auditor.id, action: "update", entityType: "User", entityId: subject.id, changes: { name: subject.name, email: subject.email, phone: NEEDLES.phone, costPerHour: NEEDLES.costPerHour, description: `p433-${RUN} private remark`, userType: "TECHNICIAN", isActive: true, loginEnabled: true, roles: [roleId, "a-role-that-is-gone"] }, createdAt: hoursAgo(8) },
      // Roles taken away without the form.
      { actorId: auditor.id, action: "user.changed_to_requester", entityType: "User", entityId: subject.id, changes: { requests: 3, tasks: 1 }, createdAt: hoursAgo(8) },
      { actorId: subject.id, action: "malware.found", entityType: "Upload", changes: { fileName: `p433-${RUN}-bad.pdf`, signature: "Eicar-Test-Signature" }, createdAt: hoursAgo(9) },
      // A change to a request is not evidence of how the desk is run: it stays in the audit log.
      { actorId: subject.id, action: "update", entityType: "Request", entityId: `p433-${RUN}-request`, changes: { subject: "x" }, createdAt: hoursAgo(9) },
      { actorId: subject.id, action: "login", entityType: "User", entityId: subject.id, ipAddress: "192.0.2.200", changes: { marker: `p433-${RUN}-long-ago` }, createdAt: new Date("2020-01-01T10:00:00Z") },
    ],
  });
  reviewId = (await db.accessReview.create({ data: { reviewedById: auditor.id, reviewerName: auditor.name, note: `p433-${RUN} quarterly review`, summary: { accounts: 12, technicians: 9, withSetupRights: 3, flagged: 2, byFlag: {}, keys: { total: 4, flagged: 1, byFlag: {} } }, createdAt: hoursAgo(10) } })).id;
  backupId = (await db.backupRun.create({ data: { name: backupName, at: hoursAgo(11), dbBytes: BigInt(123_456_789), filesBytes: BigInt(9_876_543_210), encrypted: true, dbSha256: "a".repeat(64), filesSha256: "b".repeat(64) } })).id;
  await db.systemLog.create({ data: { type: "ERROR", module: "Mail", subModule: `P433 ${RUN}`, action: "Run", message: `p433-${RUN} delivery to ${NEEDLES.errorAddress} failed.`, probableCause: `POST https://hooks.example/in?token=${NEEDLES.errorQuery} answered 500 for ${NEEDLES.errorAddress}`, createdAt: hoursAgo(9) } });
  drillId = (await db.restoreDrill.create({ data: { at: hoursAgo(12), backupName, ok: true, seconds: 84, summary: `p433-${RUN} drill passed` } })).id;
});

afterAll(async () => {
  const ids = [actor.id, subjectId];
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: subjectId }] } });
  await db.systemLog.deleteMany({ where: { subModule: `P433 ${RUN}` } });
  await db.credentialEvent.deleteMany({ where: { credentialId } });
  await db.credential.deleteMany({ where: { id: credentialId } });
  await db.accessReview.deleteMany({ where: { id: reviewId } });
  await db.backupRun.deleteMany({ where: { id: backupId } });
  await db.restoreDrill.deleteMany({ where: { id: drillId } });
  await db.apiKey.deleteMany({ where: { userId: { in: ids } } });
  await db.role.deleteMany({ where: { name: ROLE } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
});

describe("the period of a pack", () => {
  const at = new Date("2026-12-24T09:00:00Z");

  it("is whole days in the desk's time zone, and the last 90 days when nothing is given", () => {
    expect(evidencePeriod({ from: "2026-10-01", to: "2026-12-24" }, ZONE, at)).toEqual({ from: new Date("2026-09-30T18:30:00Z"), until: new Date("2026-12-24T18:30:00Z"), fromDay: "2026-10-01", toDay: "2026-12-24" });
    expect(evidencePeriod({}, ZONE, at)).toMatchObject({ fromDay: "2026-09-26", toDay: "2026-12-24" });
    expect(evidencePeriod({ from: "2026-12-24", to: "2026-12-24" }, ZONE, at)).toMatchObject({ fromDay: "2026-12-24", toDay: "2026-12-24" });
  });

  it("refuses what is not a period, in plain words", () => {
    const refused = (given: { from?: string; to?: string }) => {
      try {
        evidencePeriod(given, ZONE, at);
      } catch (err) {
        expect(err).toBeInstanceOf(EvidenceError);
        return (err as Error).message;
      }
      return "accepted";
    };
    expect(refused({ from: "01/10/2026", to: "2026-12-24" })).toContain("year-month-day");
    expect(refused({ from: "2026-02-30", to: "2026-12-24" })).toContain("year-month-day");
    expect(refused({ from: "2026-12-24'; DROP", to: "2026-12-24" })).toContain("year-month-day");
    expect(refused({ from: "2026-12-10", to: "2026-12-01" })).toBe("The period ends before it starts.");
    expect(refused({ from: "2026-12-01", to: "2026-12-25" })).toBe("The period cannot end after today.");
    expect(refused({ from: "2025-01-01", to: "2026-12-24" })).toContain(`at most ${EVIDENCE_MAX_DAYS} days`);
    // Exactly the longest period is a period.
    expect(refused({ from: "2025-11-20", to: "2026-12-24" })).toBe("accepted");
  });
});

describe("what the pack says of the desk's rules", () => {
  it("shows a setting by the names of what was saved, never its values", () => {
    expect(auditDetails("Setting.mail", { password: "secret", host: "smtp" })).toBe("Saved: host, password");
    expect(auditDetails("Setting", { key: "twoFactor", value: "x" })).toBe("Saved: key, value");
    expect(auditDetails("Setting.alertChannel", "a text")).toBe("Saved");
    expect(auditDetails("User", { roles: ["SDAdmin"] })).toBe('{"roles":["SDAdmin"]}');
    expect(auditDetails("User", null)).toBe("");
    // A saved account: what it says about access, roles by name where known, and only the names of the rest.
    const roles = new Map([["r1", "SDAdmin"]]);
    expect(auditDetails("User", { phone: "555", roles: ["r1", "r9"], isActive: false, name: "A" }, "update", roles)).toBe('{"roles":["SDAdmin","r9"],"isActive":false}. Also saved: name, phone');
    expect(auditDetails("User", { phone: "555" }, "create")).toBe("Also saved: phone");
    expect(auditDetails("User", { profilePicture: "removed" }, "update")).toBe('{"profilePicture":"removed"}');
    // Other entries about an account are the desk's own short facts.
    expect(auditDetails("User", { requests: 3 }, "user.changed_to_requester")).toBe('{"requests":3}');
  });

  it("takes mail addresses and what follows a question mark out of error texts", () => {
    expect(shownError("Could not send to a.b@example.com, c@d.org: refused")).toBe("Could not send to (address), (address): refused");
    expect(shownError("GET https://x.test/hook?key=abc&v=1 answered 500")).toBe("GET https://x.test/hook?… answered 500");
    expect(shownError(null)).toBe("");
    expect(shownError("x".repeat(900))).toHaveLength(500);
    expect(auditDetails("Upload", { text: "x".repeat(5000) })).toHaveLength(2000);
  });

  it("states the password rule the code enforces", () => {
    expect(passwordRule(12)).toBe("at least 12 characters, with a letter and a number");
    expect(PasswordSchema.safeParse("abcdefghij1").success).toBe(false);
    expect(PasswordSchema.safeParse("abcdefghijkl").success).toBe(false);
    expect(PasswordSchema.safeParse("123456789012").success).toBe(false);
    expect(PasswordSchema.safeParse("abcdefghijk1").success).toBe(true);
  });
});

describe("a pack", () => {
  it("holds the period's records, lists its files truthfully, is written to the audit log, and holds no secret", async () => {
    const period = evidencePeriod({}, ZONE, now);
    const pack = await buildEvidencePack(actor, period, now, "203.0.113.9");
    expect(pack.fileName).toBe(`evidence-${period.fromDay}-to-${period.toDay}.zip`);
    const files = unzip(pack.data);
    expect([...files.keys()]).toEqual([
      "00-README.txt",
      "manifest.csv",
      "01-system.csv",
      "02-system-status.csv",
      "03-accounts.csv",
      "04-roles.csv",
      "05-api-keys.csv",
      "06-access-reviews.csv",
      "07-sign-ins.csv",
      "08-access-and-settings-changes.csv",
      "09-backups.csv",
      "10-backup-schedule.csv",
      "11-restore-drills.csv",
      "12-problems-and-alerts.csv",
      "13-personal-data-log.csv",
      "14-data-exports.csv",
      "15-password-vault-use.csv",
    ]);

    // The list of files matches the files: every one is there with its own SHA-256 and row count.
    const manifest = textOf(files, "manifest.csv").replace(/^\uFEFF/, "").trim().split("\r\n").slice(1).map((l) => l.split(","));
    expect(manifest.map((m) => m[0])).toEqual([...files.keys()].slice(2));
    for (const [name, rows, cut, hash] of manifest) {
      expect(hash, name).toBe(sha256(files.get(name)!));
      expect(cut, name).toBe("No");
      expect(pack.files.find((f) => f.name === name), name).toMatchObject({ rows: Number(rows), sha256: hash, cut: false });
    }

    // As the desk is today.
    const accounts = textOf(files, "03-accounts.csv");
    expect(accounts).toMatch(new RegExp(`P433 Subject ${RUN},subject${MARK},Technician,.*,On,`));
    expect(accounts).toMatch(new RegExp(`P433 Auditor ${RUN},auditor${MARK},Technician,${ROLE},.*,Off,`));
    expect(textOf(files, "04-roles.csv")).toContain(`${ROLE},No,1,admin.data,manage,ALL`);
    expect(textOf(files, "05-api-keys.csv")).toContain(`P433 ${RUN} monitoring,sdk_p433${RUN},P433 Subject ${RUN},`);
    const system = textOf(files, "01-system.csv");
    expect(system).toContain(`Signing in,A password must have,"${passwordRule(12)}"`);
    expect(system).toContain("Signing in,Signed out after (hours without activity),12");
    expect(system).toContain("Signing in,Signed out at the latest after (days),7");
    expect(textOf(files, "02-system-status.csv")).toContain("Malware scan,");

    // For the period: what happened in it, and nothing from before it.
    const signIns = textOf(files, "07-sign-ins.csv");
    expect(signIns).toContain(`P433 Subject ${RUN},subject${MARK},login,User,${subjectId},203.0.113.5,`);
    expect(signIns).toContain(`System,,login.held_back,User,${subjectId},198.51.100.77,`);
    expect(signIns).toContain("two_factor.enabled");
    expect(signIns).not.toContain("192.0.2.200");
    expect(signIns).not.toContain("Setting.mail");
    const changes = textOf(files, "08-access-and-settings-changes.csv");
    expect(changes).toContain('update,Setting.mail,,,"Saved: host, password"');
    expect(changes).toContain('update,Setting.alertChannel,,,"Saved: enabled, url"');
    // The saved account: the role by its name, whether it may sign in, and the other fields by name only.
    expect(changes).toContain(`update,User,${subjectId},,"{""roles"":[""${ROLE}"",""a-role-that-is-gone""],""userType"":""TECHNICIAN"",""isActive"":true,""loginEnabled"":true}. Also saved: costPerHour, description, email, name, phone"`);
    expect(changes).not.toContain(`p433-${RUN} private remark`);
    expect(changes).toMatch(new RegExp(`user\\.changed_to_requester,User,${subjectId},,"\\{[^\\n]*""requests"":3`));
    // Every entry about an account is in one of the two files.
    expect(changes).not.toContain("two_factor.enabled");
    const problems = textOf(files, "12-problems-and-alerts.csv");
    expect(problems).toContain(`p433-${RUN} delivery to (address) failed.,POST https://hooks.example/in?… answered 500 for (address)`);
    expect(changes).toContain(`p433-${RUN}-bad.pdf`);
    expect(changes).not.toContain(`p433-${RUN}-request`);
    expect(changes).not.toContain(",login,");
    expect(textOf(files, "06-access-reviews.csv")).toContain(`${actor.name},12,9,3,2,4,1,p433-${RUN} quarterly review`);
    expect(textOf(files, "09-backups.csv")).toContain(`${backupName},123456789,9876543210,Yes,${"a".repeat(64)},${"b".repeat(64)}`);
    expect(textOf(files, "11-restore-drills.csv")).toContain(`${backupName},Yes,84,p433-${RUN} drill passed`);
    // The vault: how often, not what or by whom.
    expect(textOf(files, "15-password-vault-use.csv")).toContain(`P433${RUN}SHOWN,2`);

    // The note says what the period is and who made it.
    const readme = textOf(files, "00-README.txt");
    expect(readme).toContain(`Period: ${period.fromDay} to ${period.toDay}`);
    expect(readme).toContain(`by ${actor.name}`);
    expect(readme).toContain("07-sign-ins.csv");

    // Nothing the desk keeps secret is anywhere in it.
    const everything = [...files.values()].map((data) => new TextDecoder().decode(data)).join("\n");
    for (const [what, needle] of Object.entries(NEEDLES)) expect(everything.includes(needle), what).toBe(false);
    expect(everything).not.toMatch(/\$2[aby]\$\d\d\$/);
    expect(everything).not.toMatch(/vk[12]:/);

    // Making it is written down, with the SHA-256 of the very bytes that were handed over.
    expect(pack.sha256).toBe(sha256(pack.data));
    const entry = await db.auditLog.findFirstOrThrow({ where: { actorId: actor.id, action: "evidence.made" }, orderBy: { createdAt: "desc" } });
    expect(entry).toMatchObject({ entityType: "EvidencePack", ipAddress: "203.0.113.9" });
    expect(entry.changes).toMatchObject({ from: period.fromDay, to: period.toDay, sha256: pack.sha256, bytes: pack.data.length, cut: [] });
    expect((entry.changes as { rows: Record<string, number> }).rows["07-sign-ins.csv"]).toBeGreaterThanOrEqual(3);
    expect((await earlierPacks(50)).find((p) => p.sha256 === pack.sha256)).toMatchObject({ by: actor.name, from: period.fromDay, to: period.toDay, bytes: pack.data.length });

    // The next pack shows that this one was made.
    const next = await buildEvidencePack(actor, period, new Date(), null);
    expect(textOf(unzip(next.data), "08-access-and-settings-changes.csv")).toContain(`evidence.made,EvidencePack,`);
    expect(next.sha256).not.toBe(pack.sha256);
  });

  it("leaves out what happened outside its period", async () => {
    const old = evidencePeriod({ from: "2019-12-25", to: "2020-01-05" }, ZONE, now);
    const files = unzip((await buildEvidencePack(actor, old, now)).data);
    const signIns = textOf(files, "07-sign-ins.csv");
    expect(signIns).toContain("192.0.2.200");
    expect(signIns).not.toContain("203.0.113.5");
    expect(textOf(files, "09-backups.csv")).not.toContain(backupName);
    expect(textOf(files, "06-access-reviews.csv").trim().split("\r\n")).toHaveLength(1);
    // The account list is as of today whatever the period: the note says so.
    expect(textOf(files, "03-accounts.csv")).toContain(`subject${MARK}`);
    expect(textOf(files, "00-README.txt")).toContain("Files 01 to 05 show the desk as it is at the moment the pack was made.");
  });
});
