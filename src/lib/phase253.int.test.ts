// Phase 253: the PII log on the real database: privacy settings log only what changed, anonymizing
// logs by the new name only, and exports and scheduled reports carrying PII fields are logged,
// never with the values. Also mail whose every To was left out still reaches those copied.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { deleteExport, runExport } from "@/lib/data-export";
import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/mail/outbox";
import { anonymizeUser, piiFields, savePrivacySettings } from "@/lib/privacy/anonymize-data";
import { piiRequestFieldsIn, reportPiiFields } from "@/lib/privacy/pii-log";
import { runDueSchedules } from "@/lib/reports/schedules";
import { createRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p253.int.test";
const P = "INTP253 ";
const people = { admin: { id: "", name: "P253 Admin" }, subject: { id: "", name: "P253 Subject" } };
let actor: Actor & { id: string };
let original: Awaited<ReturnType<typeof getSetting<"privacy">>>;
let templateId = "";
let started = new Date();

async function cleanup() {
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: MARK } }, { name: { startsWith: "P253 " } }] }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  for (const e of await db.dataExport.findMany({ where: { createdById: { in: uids } }, select: { id: true } })) await deleteExport(e.id, uids[0]);
  await db.piiLog.deleteMany({ where: { OR: [{ actorId: { in: uids } }, { message: { contains: "P253 " } }] } });
  await db.auditLog.deleteMany({ where: { entityId: { in: [...rids, ...uids] } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.report.deleteMany({ where: { name: { startsWith: P } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.customField.deleteMany({ where: { key: { startsWith: "p253" } } });
  await db.recordField.deleteMany({ where: { module: "USER", key: { startsWith: "p253" } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const logSince = () => db.piiLog.findMany({ where: { createdAt: { gte: started } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });

beforeAll(async () => {
  await cleanup();
  original = await getSetting("privacy");
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  people.admin.id = (await db.user.create({ data: { email: `admin${MARK}`, name: people.admin.name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } })).id;
  actor = { id: people.admin.id, name: people.admin.name, type: "user" };
  people.subject.id = (await db.user.create({ data: { email: `subject${MARK}`, name: people.subject.name, userType: "REQUESTER", customFields: { p253ssn: "999-88-777" } } })).id;
  await db.customField.create({ data: { key: "p253nok", label: "P253 Next of kin", holdsPii: true } });
  await db.customField.create({ data: { key: "p253floor", label: "P253 Floor" } });
  await db.recordField.create({ data: { module: "USER", key: "p253ssn", label: "P253 SSN", holdsPii: true } });
  templateId = (
    await db.requestTemplate.create({ data: { name: `${P}Onboarding`, kind: "SERVICE_REQUEST", questions: [{ id: "p253addr", label: "P253 Home address", type: "TEXT", required: false, pii: true }] } })
  ).id;
});

afterAll(async () => {
  await saveSetting("privacy", original);
  await cleanup();
  await db.$disconnect();
});

describe("the PII log", () => {
  it("records privacy settings changes, and nothing when nothing changed", async () => {
    started = new Date();
    const now = await piiFields();
    const keep = {
      requestFieldIds: now.requestFields.filter((f) => f.eraseOnAnonymize).map((f) => f.id),
      userFieldIds: now.userFields.filter((f) => f.eraseOnAnonymize).map((f) => f.id),
      questionRefs: now.questions.filter((q) => q.erase).map((q) => q.ref),
    };
    const nok = now.requestFields.find((f) => f.label === "P253 Next of kin")!.id;
    const ssn = now.userFields.find((f) => f.label === "P253 SSN")!.id;
    const pick = { requestFieldIds: [...keep.requestFieldIds, nok], userFieldIds: [...keep.userFieldIds, ssn], questionRefs: [...keep.questionRefs, `${templateId}:p253addr`] };
    expect(await savePrivacySettings({ anonymize: !original.anonymize, ...pick }, actor.id)).toBe(4);
    const lines = (await logSince()).filter((l) => l.actorId === actor.id);
    expect(lines.map((l) => l.message)).toEqual([
      `Anonymizing people turned ${original.anonymize ? "off" : "on"}.`,
      'Request field "P253 Next of kin" will be erased when a person is anonymized.',
      'User field "P253 SSN" will be erased when a person is anonymized.',
      `Question "P253 Home address" in "${P}Onboarding" will be erased when a person is anonymized.`,
    ]);
    expect(lines.every((l) => l.module === "Admin" && l.subModule === "Privacy settings" && l.action === "Update" && l.type === "PII")).toBe(true);
    // The same again: nothing changed, nothing logged.
    expect(await savePrivacySettings({ anonymize: !original.anonymize, ...pick }, actor.id)).toBe(0);
    expect((await logSince()).filter((l) => l.actorId === actor.id)).toHaveLength(4);
  });

  it("records anonymizing by the new name, never the old name or any value", async () => {
    await saveSetting("privacy", { anonymize: true });
    started = new Date();
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}mine`, requesterId: people.subject.id }, actor);
    await db.request.update({ where: { id: r.id }, data: { templateId, customFields: { p253nok: "Gran, 0411 000", p253floor: "4" }, answers: [{ id: "p253addr", label: "P253 Home address", value: "7 Bay Rd" }] } });
    expect(await anonymizeUser(people.subject.id, actor, "P253 Gone")).toEqual({ requests: 1 });
    const lines = (await logSince()).filter((l) => l.actorId === actor.id);
    expect(lines.map((l) => [l.module, l.subModule, l.action, l.message])).toEqual([
      ["Users", "Requesters", "Anonymize", 'Requester anonymized as "P253 Gone"; user fields erased: P253 SSN.'],
      ["Requests", "Privacy", "Erase", 'Personal information erased from 1 request of "P253 Gone": P253 Next of kin and P253 Home address.'],
    ]);
    const text = JSON.stringify(lines);
    for (const value of ["P253 Subject", `subject${MARK}`, "Gran, 0411 000", "7 Bay Rd", "999-88-777"]) expect(text).not.toContain(value);
    // Again: an erase run, by the same name.
    await anonymizeUser(people.subject.id, actor);
    expect((await logSince()).filter((l) => l.actorId === actor.id).at(-1)?.message).toBe('Erase run again for "P253 Gone".');
  });

  it("finds the PII fields an export or report carries", async () => {
    expect(await piiRequestFieldsIn(["cf.p253nok", "p253floor", "status"])).toEqual(["P253 Next of kin"]);
    const report = { dataset: "requests", type: "tabular" as const, columns: ["subject", "cf.p253nok", "cf.p253floor"], groupBy: undefined, groupBy2: undefined, listGroupBy: undefined };
    expect(await reportPiiFields(report)).toEqual(["P253 Next of kin"]);
    expect(await reportPiiFields({ ...report, type: "summary", groupBy: "cf.p253nok" })).toEqual(["P253 Next of kin"]);
    expect(await reportPiiFields({ ...report, type: "summary", groupBy: "cf.p253floor" })).toEqual([]);
    expect(await reportPiiFields({ ...report, type: "timeseries" })).toEqual([]);
    expect(await reportPiiFields({ ...report, dataset: "problems" })).toEqual([]);
  });

  it("records Export data and scheduled reports that carry PII fields, by count and field names", async () => {
    started = new Date();
    const user = (await loadUserContext(actor.id))!;
    const done = await runExport(user, { modules: ["requests"], from: "", to: "", format: "CSV" });
    expect(done.status).toBe("DONE");
    const exported = (await logSince()).find((l) => l.actorId === actor.id && l.action === "Export");
    expect(exported).toMatchObject({ module: "Admin", subModule: "Export data" });
    expect(exported?.message).toMatch(/^\d+ requests? exported in Export data with PII fields: .*P253 Next of kin/);

    const config = { dataset: "requests", type: "tabular", columns: ["subject", "cf.p253nok"], period: "all", filters: {} };
    const rep = await db.report.create({ data: { name: `${P}Kin report`, config, ownerId: actor.id } });
    await db.reportSchedule.create({ data: { reportId: rep.id, recipientIds: [actor.id], nextRunAt: new Date(Date.now() - 60_000), createdById: actor.id } });
    await runDueSchedules(new Date());
    const sent = (await logSince()).find((l) => l.message.includes(`${P}Kin report`));
    expect(sent).toMatchObject({ module: "Reports", subModule: "Schedules", action: "Send", actorId: null, message: `Scheduled report "${P}Kin report" mailed to 1 person with PII fields: P253 Next of kin.` });
  });
});

describe("mail whose every To was left out", () => {
  it("still reaches those copied, as its To", async () => {
    const queued = await enqueueEmail({ to: ["gone@anonymized.invalid"], cc: ["Team@Example.com", "x@anonymized.invalid"], subject: `${P}copied`, text: "x" });
    expect(queued).toMatchObject({ toAddresses: ["team@example.com"], ccAddresses: [] });
    expect(await enqueueEmail({ to: ["gone@anonymized.invalid"], cc: ["y@anonymized.invalid"], subject: `${P}nobody`, text: "x" })).toBeNull();
  });
});
