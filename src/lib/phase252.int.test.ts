// Phase 252: the reference's Privacy Settings on the real database: anonymizing a person replaces
// their name and address, clears their details and sign-in, erases the PII fields marked for it on
// them and on their requests (history included), keeps everything else, and leaves others alone.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/mail/outbox";
import { ERASED } from "@/lib/privacy/anonymize";
import { anonymizeUser, piiFields, saveErasure } from "@/lib/privacy/anonymize-data";
import { recordHistory } from "@/lib/requests/history";
import { createRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p252.int.test";
const P = "INTP252 ";
const people = { admin: { id: "", name: "P252 Admin" }, subject: { id: "", name: "P252 Subject" }, other: { id: "", name: "P252 Other" } };
let actor: Actor & { id: string };
let original: Awaited<ReturnType<typeof getSetting<"privacy">>>;
let templateId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: MARK } }, { name: { startsWith: "P252 " } }] }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: [...rids, ...uids] } } });
  // Phase 253: the PII log entries this test causes.
  await db.piiLog.deleteMany({ where: { OR: [{ actorId: { in: uids } }, { message: { contains: "P252 " } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { subject: { startsWith: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.customField.deleteMany({ where: { key: { startsWith: "p252" } } });
  await db.recordField.deleteMany({ where: { module: "USER", key: { startsWith: "p252" } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const historyOf = (requestId: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  await cleanup();
  original = await getSetting("privacy");
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  people.admin.id = (await db.user.create({ data: { email: `admin${MARK}`, name: people.admin.name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } })).id;
  actor = { id: people.admin.id, name: people.admin.name, type: "user" };
  for (const key of ["subject", "other"] as const) {
    people[key].id = (
      await db.user.create({
        data: { email: `${key}${MARK}`, name: people[key].name, userType: "REQUESTER", phone: "0400 111 222", mobile: "0400 333 444", employeeId: "E252", jobTitle: "Clerk", customFields: { p252ssn: "123-45-678", p252team: "Ops" } },
      })
    ).id;
  }
  // PII: erased (next of kin, the SSN, the home address), kept (badge), and plain fields.
  await db.customField.create({ data: { key: "p252nok", label: "P252 Next of kin", holdsPii: true } });
  await db.customField.create({ data: { key: "p252badge", label: "P252 Badge", holdsPii: true } });
  await db.customField.create({ data: { key: "p252floor", label: "P252 Floor" } });
  await db.recordField.create({ data: { module: "USER", key: "p252ssn", label: "P252 SSN", holdsPii: true } });
  await db.recordField.create({ data: { module: "USER", key: "p252team", label: "P252 Team" } });
  templateId = (
    await db.requestTemplate.create({
      data: {
        name: `${P}Onboarding`,
        kind: "SERVICE_REQUEST",
        questions: [
          { id: "p252addr", label: "Home address", type: "TEXT", required: false, pii: true },
          { id: "p252laptop", label: "Laptop", type: "TEXT", required: false },
        ],
      },
    })
  ).id;
});

afterAll(async () => {
  await saveSetting("privacy", original);
  await cleanup();
  await db.$disconnect();
});

/** A request raised by `who` with every kind of field filled in, and history showing the values. */
async function filledRequest(who: string, subject: string) {
  const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}${subject}`, requesterId: who }, actor);
  const email = (await db.user.findUniqueOrThrow({ where: { id: who } })).email;
  await db.request.update({
    where: { id: r.id },
    data: {
      templateId,
      customFields: { p252nok: "Mum, 0400 999", p252badge: "B-17", p252floor: "3" },
      answers: [
        { id: "p252addr", label: "Home address", value: "1 Main St" },
        { id: "p252laptop", label: "Laptop", value: "14 inch" },
      ],
      emailsToNotify: [email.toUpperCase(), "team@example.com"],
      emailCc: [email, "boss@example.com"],
    },
  });
  await db.requestComment.create({ data: { requestId: r.id, kind: "REQUESTER_MESSAGE", isPublic: true, authorEmail: email, body: "Thanks", ccAddresses: [email] } });
  await recordHistory(db, r.id, actor, "request.updated", {
    changes: [
      { field: "cf.p252nok", label: "P252 Next of kin", from: null, to: "Mum, 0400 999" },
      { field: "cf.p252floor", label: "P252 Floor", from: "2", to: "3" },
    ],
  });
  await recordHistory(db, r.id, actor, "request.resources_updated", { changes: [{ field: "p252addr", label: "Home address", from: "9 Old Rd", to: "1 Main St" }] });
  await db.emailMessage.create({ data: { direction: "OUTBOUND", status: "SENT", fromAddress: "desk@example.com", toAddresses: [email, "team@example.com"], subject: `${P}${subject}`, entityType: "Request", entityId: r.id } });
  await db.emailMessage.create({ data: { direction: "INBOUND", status: "PROCESSED", fromAddress: `${people.subject.name} <${email}>`, toAddresses: ["desk@example.com"], subject: `${P}${subject} reply`, entityType: "Request", entityId: r.id } });
  return r;
}

describe("privacy settings", () => {
  it("list the fields holding PII and save which are erased", async () => {
    const before = await piiFields();
    const nok = before.requestFields.find((f) => f.label === "P252 Next of kin")!;
    const ssn = before.userFields.find((f) => f.label === "P252 SSN")!;
    const addr = before.questions.find((q) => q.ref === `${templateId}:p252addr`)!;
    expect(before.requestFields.some((f) => f.label === "P252 Floor")).toBe(false);
    expect(before.userFields.some((f) => f.label === "P252 Team")).toBe(false);
    expect(addr).toMatchObject({ template: `${P}Onboarding`, label: "Home address", erase: false });
    // The rest of the instance's choices stay as they are.
    const keep = {
      requestFieldIds: before.requestFields.filter((f) => f.eraseOnAnonymize).map((f) => f.id),
      userFieldIds: before.userFields.filter((f) => f.eraseOnAnonymize).map((f) => f.id),
      questionRefs: before.questions.filter((q) => q.erase).map((q) => q.ref),
    };
    await saveErasure({ requestFieldIds: [...keep.requestFieldIds, nok.id], userFieldIds: [...keep.userFieldIds, ssn.id], questionRefs: [...keep.questionRefs, addr.ref] });
    const after = await piiFields();
    expect(after.requestFields.find((f) => f.id === nok.id)?.eraseOnAnonymize).toBe(true);
    expect(after.requestFields.find((f) => f.label === "P252 Badge")?.eraseOnAnonymize).toBe(false);
    expect(after.userFields.find((f) => f.id === ssn.id)?.eraseOnAnonymize).toBe(true);
    expect(after.questions.find((q) => q.ref === addr.ref)?.erase).toBe(true);
    expect(after.questions.some((q) => q.ref === `${templateId}:p252laptop`)).toBe(false);
  });
});

describe("anonymizing a person", () => {
  it("is refused while switched off, and for yourself", async () => {
    await saveSetting("privacy", { anonymize: false });
    await expect(anonymizeUser(people.subject.id, actor)).rejects.toThrow(/Privacy settings/);
    await saveSetting("privacy", { anonymize: true });
    await expect(anonymizeUser(people.admin.id, actor)).rejects.toThrow(/yourself/);
  });

  it("erases their details and the PII marked for it, keeps the rest, and leaves others alone", async () => {
    await saveSetting("privacy", { anonymize: true });
    const mine = await filledRequest(people.subject.id, "mine");
    const trashed = await filledRequest(people.subject.id, "trashed");
    await db.request.update({ where: { id: trashed.id }, data: { isDeleted: true, deletedAt: new Date(), archivedAt: new Date() } });
    const theirs = await filledRequest(people.other.id, "theirs");
    const oldEmail = `subject${MARK}`;
    await audit({ actorId: actor.id, action: "update", entityType: "User", entityId: people.subject.id, changes: { name: people.subject.name, email: oldEmail, phone: "0400 111 222", userType: "REQUESTER" } });
    await db.session.create({ data: { tokenHash: `p252-${Date.now()}`, userId: people.subject.id, expiresAt: new Date(Date.now() + 3_600_000) } });
    await db.passwordResetToken.create({ data: { tokenHash: `p252r-${Date.now()}`, userId: people.subject.id, expiresAt: new Date(Date.now() + 3_600_000) } });

    expect(await anonymizeUser(people.subject.id, actor, "P252 Replaced")).toEqual({ requests: 2 });

    // The person.
    const u = await db.user.findUniqueOrThrow({ where: { id: people.subject.id } });
    expect(u).toMatchObject({ name: "P252 Replaced", email: `anonymized-${u.id.toLowerCase()}@anonymized.invalid`, phone: null, mobile: null, employeeId: null, jobTitle: null, isActive: false, loginEnabled: false, passwordHash: null });
    expect(u.anonymizedAt).not.toBeNull();
    expect(u.customFields).toEqual({ p252team: "Ops" });
    expect(await db.session.count({ where: { userId: u.id } })).toBe(0);
    expect(await db.passwordResetToken.count({ where: { userId: u.id } })).toBe(0);
    const own = await db.auditLog.findFirstOrThrow({ where: { entityType: "User", entityId: u.id, action: "update" } });
    expect(own.changes).toEqual({ name: ERASED, email: ERASED, phone: ERASED, userType: "REQUESTER" });
    const done = await db.auditLog.findFirstOrThrow({ where: { entityType: "User", entityId: u.id, action: "anonymize" } });
    expect(JSON.stringify(done.changes)).not.toContain(oldEmail);

    // Their request: the PII marked for erasing is gone, everything else stays.
    const r = await db.request.findUniqueOrThrow({ where: { id: mine.id } });
    expect(r.customFields).toEqual({ p252badge: "B-17", p252floor: "3" });
    expect(r.answers).toEqual([
      { id: "p252addr", label: "Home address", value: "" },
      { id: "p252laptop", label: "Laptop", value: "14 inch" },
    ]);
    expect(r.emailsToNotify).toEqual([u.email, "team@example.com"]);
    expect(r.emailCc).toEqual([u.email, "boss@example.com"]);
    expect(await db.requestComment.findFirstOrThrow({ where: { requestId: mine.id }, select: { authorEmail: true, ccAddresses: true } })).toEqual({ authorEmail: u.email, ccAddresses: [u.email] });
    // A trashed, archived request of theirs too.
    expect((await db.request.findUniqueOrThrow({ where: { id: trashed.id } })).customFields).toEqual({ p252badge: "B-17", p252floor: "3" });
    const history = await historyOf(mine.id);
    expect(history.find((h) => h.action === "request.updated")?.changes).toEqual({
      changes: [
        { field: "cf.p252nok", label: "P252 Next of kin", from: null, to: ERASED },
        { field: "cf.p252floor", label: "P252 Floor", from: "2", to: "3" },
      ],
    });
    expect(history.find((h) => h.action === "request.resources_updated")?.changes).toEqual({ changes: [{ field: "p252addr", label: "Home address", from: ERASED, to: ERASED }] });
    const erased = history.filter((h) => h.action === "privacy.erased");
    expect(erased).toHaveLength(1);
    expect(JSON.stringify(erased[0].changes)).toContain("P252 Next of kin, Home address");
    // Their address in stored mail.
    const mails = await db.emailMessage.findMany({ where: { entityId: mine.id }, orderBy: { direction: "asc" } });
    expect(mails.flatMap((m) => [m.fromAddress, ...m.toAddresses]).some((a) => a.toLowerCase().includes(oldEmail))).toBe(false);
    expect(mails.find((m) => m.subject === `${P}mine reply`)?.fromAddress).toBe(u.email);
    expect(mails.find((m) => m.subject === `${P}mine`)?.toAddresses).toEqual([u.email, "team@example.com"]);

    // Someone else's request and mail: untouched.
    const t = await db.request.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(t.customFields).toEqual({ p252nok: "Mum, 0400 999", p252badge: "B-17", p252floor: "3" });
    expect((t.answers as { value: string }[])[0].value).toBe("1 Main St");
    expect((await historyOf(theirs.id)).find((h) => h.action === "request.updated")?.changes).toMatchObject({ changes: [{ to: "Mum, 0400 999" }, { to: "3" }] });
    expect((await db.emailMessage.findFirstOrThrow({ where: { entityId: theirs.id, subject: `${P}theirs` } })).toAddresses).toEqual([`other${MARK}`, "team@example.com"]);
    expect(t.emailCc).toEqual([`other${MARK}`, "boss@example.com"]);
    expect((await db.user.findUniqueOrThrow({ where: { id: people.other.id } })).customFields).toEqual({ p252ssn: "123-45-678", p252team: "Ops" });

    // Mail to the replaced address is left out, not queued to fail.
    expect(await enqueueEmail({ to: [u.email], subject: `${P}to nobody`, text: "x" })).toBeNull();
    const queued = await enqueueEmail({ to: [u.email, "desk-team@example.com"], cc: [u.email], subject: `${P}to some`, text: "x" });
    expect(queued).toMatchObject({ toAddresses: ["desk-team@example.com"], ccAddresses: [] });

    // Again: safe, the name given stays, nothing more to erase.
    expect(await anonymizeUser(people.subject.id, actor, "Something else")).toEqual({ requests: 0 });
    expect((await db.user.findUniqueOrThrow({ where: { id: people.subject.id } })).name).toBe("P252 Replaced");
    expect((await historyOf(mine.id)).filter((h) => h.action === "privacy.erased")).toHaveLength(1);
  });
});
