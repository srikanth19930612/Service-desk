// Phases 448 to 451: every mail of a ticket goes out in one email thread, a mail that did not arrive is
// known and shown with its reason, a request is not closed without its RCA report, and the feedback mail
// goes out once the request is closed.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { bouncesOf } from "@/lib/mail/bounce";
import { storeInbound } from "@/lib/mail/inbound";
import { noteUndelivered, undeliverable, UNDELIVERED_EVENT } from "@/lib/mail/undelivered";
import { REQUEST_DETAIL_INCLUDE } from "@/app/(console)/requests/[number]/detail-data";
import { processInboundEmails } from "@/lib/requests/inbound";
import { autoCloseResolved } from "@/lib/requests/jobs";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";
import { addRcaReport, RCA_NEEDED, RCA_REQUESTER } from "@/lib/requests/rca";
import { formatRef } from "@/lib/requests/ref";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { mergeRequests } from "@/lib/requests/service-extras";
import { getSetting, saveSetting, type SettingKey, type SettingValue } from "@/lib/settings";

vi.mock("server-only", () => ({}));

const MARK = "@p448.int.test";
const P = "INTP448 ";
const DESK = "desk@p448desk.example";
const RULES = ["request.created.requester", "request.assigned.requester", "request.in_progress.requester", "request.resolved.requester", "request.closed.requester", "request.reply.requester", "request.assigned.technician", "survey.requester", UNDELIVERED_EVENT];
const kept: Partial<Record<SettingKey, unknown>> = {};
let rules: { event: string; enabled: boolean }[] = [];
let asha: Actor & { id: string };
let ravi: Actor & { id: string };
let tech: Actor & { id: string };

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { contains: P } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { subject: { contains: P } }, { fromAddress: { endsWith: MARK } }, { toAddresses: { has: `asha${MARK}` } }, { toAddresses: { has: `ravi${MARK}` } }] } });
  await db.request.updateMany({ where: { id: { in: rids } }, data: { mergedIntoId: null } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const defaults = async () => {
  await saveSetting("requests", { ...(kept.requests as SettingValue<"requests">), createFromEmail: true, acceptUnknownSenders: true, oneMailThread: true, reopenMode: "WITHIN_DAYS", reopenWithinHours: 24, reopenFromStatusIds: [] });
  await saveSetting("survey", { ...(kept.survey as SettingValue<"survey">), enabled: false, schedule: "EVERY", sendWhen: "CLOSED" });
  const c = kept.closureRules as SettingValue<"closureRules">;
  await saveSetting("closureRules", { ...c, request: { ...c.request, requiredFields: [], checklistsDone: false, childrenClosed: false, confirmAcknowledgement: false, requireClosureComments: false, rca: "NONE" } });
  await saveSetting("closure", { ...(kept.closure as SettingValue<"closure">), autoCloseResolvedAfterDays: 3 });
};

beforeAll(async () => {
  for (const k of ["customerMail", "requests", "survey", "closureRules", "closure"] as const) kept[k] = await getSetting(k);
  rules = await db.notificationTemplate.findMany({ where: { event: { in: RULES } }, select: { event: true, enabled: true } });
  await cleanup();
  const admin = (await db.role.findUniqueOrThrow({ where: { name: "Administrator" } })).id;
  const mk = async (key: string, userType: "REQUESTER" | "TECHNICIAN") => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P448 ${key}`, userType, ...(userType === "TECHNICIAN" ? { roles: { create: { roleId: admin } } } : {}) } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  asha = await mk("asha", "REQUESTER");
  ravi = await mk("ravi", "REQUESTER");
  tech = await mk("tech", "TECHNICIAN");
  for (const event of RULES) {
    const def = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
    await db.notificationTemplate.upsert({ where: { event }, update: { enabled: true }, create: { event, subject: def.subject, body: def.body, enabled: true } });
  }
  await saveSetting("customerMail", { raisedFrom: null });
});
beforeEach(defaults);

afterAll(async () => {
  for (const [k, v] of Object.entries(kept)) await saveSetting(k as SettingKey, v as never);
  for (const event of RULES) {
    const was = rules.find((r) => r.event === event);
    if (was) await db.notificationTemplate.update({ where: { event }, data: { enabled: was.enabled } });
    else await db.notificationTemplate.delete({ where: { event } });
  }
  await cleanup();
  await db.$disconnect();
});

const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
const move = async (id: string, key: string, actor: Actor = tech) => updateRequest(id, { statusId: await statusId(key), ...(["resolved", "closed"].includes(key) ? { resolution: "Replaced the cable." } : {}) }, actor, { freeMove: true, acknowledged: true });
const load = (id: string) => db.request.findUniqueOrThrow({ where: { id }, include: { status: true } });
const out = (requestId: string, to: string) => db.emailMessage.findMany({ where: { direction: "OUTBOUND", entityId: requestId, toAddresses: { has: `${to}${MARK}` } }, orderBy: { createdAt: "asc" } });
const report = (name = "rca.pdf") => new File([Buffer.from("%PDF-1.4\n%cause\n")], name, { type: "application/pdf" });

let n = 0;
async function arrives(m: { from: string; subject: string; body?: string; headers?: Record<string, string>; type?: string }) {
  const messageId = `<p448-${++n}-${Date.now()}@mail.example>`;
  const head = { "Return-Path": `<${m.from}>`, From: m.from, To: DESK, Subject: m.subject, "Message-ID": messageId, Date: new Date().toUTCString(), "MIME-Version": "1.0", "Content-Type": m.type ?? "text/plain; charset=utf-8", ...m.headers };
  await storeInbound(Buffer.from(`${Object.entries(head).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n${m.body ?? "It does not print."}\r\n`), `p448-${n}`);
  await processInboundEmails();
  return db.emailMessage.findUniqueOrThrow({ where: { messageId } });
}

/** What a mail server sends back when it could not hand on our mail. */
function returned(about: { messageId: string | null }, to: string, code: string, words: string, action = "failed") {
  const b = `b448${++n}`;
  return arrives({
    from: "postmaster@mail.example",
    subject: `Undeliverable: ${P}returned`,
    type: `multipart/report; report-type=delivery-status; boundary="${b}"`,
    headers: { "Return-Path": "<>", "Auto-Submitted": "auto-replied" },
    body: [
      `--${b}`, "Content-Type: text/plain", "", "Your message could not be delivered.", "",
      `--${b}`, "Content-Type: message/delivery-status", "", "Reporting-MTA: dns; mail.example", "", `Final-Recipient: rfc822; ${to}`, `Action: ${action}`, `Status: ${code}`, `Diagnostic-Code: smtp; 550 ${code} ${words}`, "",
      `--${b}`, "Content-Type: message/rfc822", "", `Message-ID: ${about.messageId}`, `To: ${to}`, "Subject: our mail", "", "Hello", "",
      `--${b}--`,
    ].join("\r\n"),
  });
}

describe("one email thread per ticket", () => {
  it("answers in the customer's own thread from the first mail to the closing and the feedback mail", async () => {
    await saveSetting("survey", { ...(await getSetting("survey")), enabled: true });
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}Trial mail` });
    const id = first.entityId!;
    await updateRequest(id, { technicianId: tech.id }, tech);
    await move(id, "in_progress").catch(() => undefined);
    // The subject corrected midway must not start another thread.
    await updateRequest(id, { subject: `${P}Printer on floor 2` }, tech);
    await addComment(id, { kind: "REPLY", body: "We are looking into it." }, tech);
    const answer = (await out(id, "asha")).at(-1)!;
    const reply = await arrives({ from: `asha${MARK}`, subject: `Re: ${P}Trial mail`, body: "Thank you.", headers: { "In-Reply-To": answer.messageId! } });
    expect(reply.entityId).toBe(id);
    await move(id, "resolved");
    await move(id, "closed");
    const mails = await out(id, "asha");
    expect(mails.length).toBeGreaterThanOrEqual(5);
    expect(new Set(mails.map((m) => m.sentSubject))).toEqual(new Set([`Re: ${P}Trial mail`]));
    for (const m of mails) expect(m.references).toContain(first.messageId);
    expect(mails.at(-1)!.notificationEvent).toBe("survey.requester");
    // What each mail is about stays readable in Setup > Mailbox.
    expect(new Set(mails.map((m) => m.subject)).size).toBeGreaterThan(2);
    expect(await db.request.count({ where: { requesterId: asha.id } })).toBe(1);
  });

  it("keeps the ticket's number and one subject for a ticket raised on the portal", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Portal one`, requesterId: ravi.id, technicianId: tech.id, description: "x" }, ravi, { source: "portal" });
    await updateRequest(r.id, { subject: `${P}Renamed` }, tech);
    await move(r.id, "resolved");
    const mails = await out(r.id, "ravi");
    const ref = formatRef(r, await getSetting("requests"));
    expect(mails.length).toBeGreaterThan(1);
    expect(new Set(mails.map((m) => m.sentSubject))).toEqual(new Set([`[${ref}] ${P}Portal one`]));
    const staff = await out(r.id, "tech");
    expect(new Set(staff.map((m) => m.sentSubject))).toEqual(new Set([`[${ref}] ${P}Portal one`]));
  });

  it("is what goes out over the wire, and can be switched off", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Wire`, requesterId: ravi.id, technicianId: tech.id, description: "x" }, ravi, { source: "portal" });
    const wire: { to: unknown; subject?: string; text?: string }[] = [];
    await deliverQueuedEmails(200, { sendMail: async (m: never) => (wire.push(m), { messageId: "<x@y>" }) } as never);
    const ref = formatRef(r, await getSetting("requests"));
    expect(wire.filter((m) => m.subject === `[${ref}] ${P}Wire`).length).toBeGreaterThanOrEqual(2);
    await saveSetting("requests", { ...(await getSetting("requests")), oneMailThread: false });
    await move(r.id, "resolved");
    expect((await out(r.id, "ravi")).at(-1)!.sentSubject).toBeNull();
  });
});

describe("an answer finds its ticket", () => {
  it("by the customer's own first mail, or by any mail of the desk, whatever its subject says", async () => {
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}No number here` });
    // Written on from their own sent mail: it names only that one.
    const again = await arrives({ from: `asha${MARK}`, subject: `RE: ${P}No number here`, body: "One more thing.", headers: { "In-Reply-To": first.messageId!, References: first.messageId! } });
    expect(again.entityId).toBe(first.entityId);
    await addComment(first.entityId!, { kind: "REPLY", body: "Looking." }, tech);
    const ours = (await out(first.entityId!, "asha")).at(-1)!;
    expect(ours.sentSubject).not.toContain("INC-");
    const reply = await arrives({ from: `asha${MARK}`, subject: "changed by the customer", body: "Thanks.", headers: { References: `${first.messageId} ${ours.messageId}` } });
    expect(reply.entityId).toBe(first.entityId);
  });
});

describe("a mail that did not arrive", () => {
  const raised = async (subject: string) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: ravi.id, technicianId: tech.id, description: "x" }, ravi, { source: "portal" });

  it("says the address is wrong, tells the technician, and is over once mail comes from it", async () => {
    const r = await raised("wrong address");
    const mail = (await out(r.id, "ravi"))[0];
    await db.emailMessage.update({ where: { id: mail.id }, data: { status: "SENT", sentAt: new Date() } });
    const before = await db.request.count();
    const ndr = await returned(mail, `ravi${MARK}`, "5.1.10", "RESOLVER.ADR.RecipientNotFound");
    expect(ndr.note).toContain("wrong or no longer exists");
    expect(await db.request.count()).toBe(before);
    expect(bouncesOf((await db.emailMessage.findUniqueOrThrow({ where: { id: mail.id } })).bounces)).toMatchObject([{ address: `ravi${MARK}`, kind: "ADDRESS", code: "5.1.10" }]);
    expect((await undeliverable([`Ravi${MARK}`])).get(`ravi${MARK}`)).toMatchObject({ kind: "ADDRESS" });
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "email.undelivered" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: tech.id, entityId: r.id, title: { contains: `ravi${MARK}` } } })).toBe(1);
    // The same report twice says nothing new.
    await returned(mail, `ravi${MARK}`, "5.1.10", "RESOLVER.ADR.RecipientNotFound");
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "email.undelivered" } })).toBe(1);
    await arrives({ from: `ravi${MARK}`, subject: `${P}I am here` });
    expect((await undeliverable([`ravi${MARK}`])).size).toBe(0);
  });

  it("tells a refusal from a wrong address, and ignores delays and reports about mails that are not ours", async () => {
    const r = await raised("refused");
    const mail = (await out(r.id, "ravi"))[0];
    await returned(mail, `ravi${MARK}`, "4.4.7", "still trying", "delayed");
    expect((await db.emailMessage.findUniqueOrThrow({ where: { id: mail.id } })).bouncedAt).toBeNull();
    // Someone else's address, then someone else's mail.
    await returned(mail, `stranger@p448.example`, "5.1.1", "User unknown");
    await returned({ messageId: "<not-ours@elsewhere.example>" }, `ravi${MARK}`, "5.1.1", "User unknown");
    expect((await undeliverable([`ravi${MARK}`, "stranger@p448.example"])).size).toBe(0);
    await returned(mail, `ravi${MARK}`, "5.7.193", "Access denied by the organisation");
    expect((await undeliverable([`ravi${MARK}`])).get(`ravi${MARK}`)).toMatchObject({ kind: "REFUSED" });
    await db.emailMessage.deleteMany({ where: { entityId: r.id } });
  });

  it("does not blame the address for one mail that was too large", async () => {
    const r = await raised("too large");
    const mail = (await out(r.id, "ravi"))[0];
    await noteUndelivered(mail.id, [{ address: `ravi${MARK}`, kind: "SIZE", code: "5.3.4", detail: null }]);
    expect((await undeliverable([`ravi${MARK}`])).size).toBe(0);
  });
});

describe("the RCA report", () => {
  const rca = async (value: "ALL" | "INCIDENT") => {
    const c = await getSetting("closureRules");
    await saveSetting("closureRules", { ...c, request: { ...c.request, rca: value } });
  };
  const raise = (subject: string, over: object = {}) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: ravi.id, technicianId: tech.id, description: "x", ...over }, tech);

  it("holds closing back for people, the requester and the clock, until the report is there", async () => {
    await rca("ALL");
    const r = await raise("needs rca");
    await expect(move(r.id, "closed")).rejects.toThrow(RCA_NEEDED);
    await move(r.id, "resolved");
    expect((await load(r.id)).status.systemKey).toBe("resolved");
    // The mail does not promise it closes by itself in three days.
    const mail = (await out(r.id, "ravi")).filter((m) => m.notificationEvent === "request.resolved.requester").at(-1)!;
    expect(mail.textBody).not.toMatch(/closes? (by itself|automatically)/i);
    await expect(move(r.id, "closed", ravi)).rejects.toThrow(RCA_REQUESTER);
    await db.request.update({ where: { id: r.id }, data: { resolvedAt: new Date(Date.now() - 5 * 86_400_000) } });
    await autoCloseResolved();
    expect((await load(r.id)).status.systemKey).toBe("resolved");
    // A picture on the request is not a report.
    await db.attachment.create({ data: { requestId: r.id, fileName: "photo.png", mimeType: "image/png", size: 1, storageKey: `p448-${r.id}` } });
    await expect(move(r.id, "closed")).rejects.toThrow(RCA_NEEDED);
    expect(await addRcaReport(r.id, [], tech)).toEqual({ error: "Choose the RCA report." });
    expect(await addRcaReport(r.id, [report()], tech)).toEqual({ ok: true, names: ["rca.pdf"] });
    await autoCloseResolved();
    expect((await load(r.id)).status.systemKey).toBe("closed");
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "request.rca_added" } })).toBe(1);
  });

  it("asks it of incidents only when set so, and never of cancelled, merged or rejected requests", async () => {
    await rca("INCIDENT");
    const service = await raise("service", { kind: "SERVICE_REQUEST" });
    await move(service.id, "closed");
    await rca("ALL");
    const canceled = await raise("canceled");
    await move(canceled.id, "canceled");
    const [into, from] = [await raise("into"), await raise("from")];
    await mergeRequests(into.id, [from.id], tech);
    expect((await load(from.id)).status.systemKey).toBe("closed");
    const rejected = await raise("rejected");
    await db.request.update({ where: { id: rejected.id }, data: { approvalStatus: "REJECTED" } });
    await move(rejected.id, "closed");
  });

  it("lets work go on: a finished task, a scheduled closing and a rule that closes at once leave it open", async () => {
    await rca("ALL");
    const c = await getSetting("closureRules");
    await saveSetting("closureRules", { ...c, request: { ...c.request, autoComplete: "CLOSED", autoCompleteWhen: "TASKS" } });
    const r = await raise("tasks");
    await updateRequest(r.id, { resolution: "Done." }, tech);
    const { saveTask } = await import("@/lib/requests/service-extras");
    const task = { title: `${P}task`, description: null, groupId: null, ownerId: null, dueAt: null };
    const made = await saveTask(r.id, null, task as never, tech);
    await saveTask(r.id, made.id, { ...task, status: "COMPLETED" } as never, tech);
    expect((await db.requestTask.findUniqueOrThrow({ where: { id: made.id } })).status).toBe("COMPLETED");
    expect((await load(r.id)).status.statusType).not.toBe("COMPLETED");
    // Scheduled: not done, said why, and not tried for ever.
    const { runDueStatusSchedules } = await import("@/lib/requests/status-schedule");
    await db.requestStatusSchedule.create({ data: { requestId: r.id, statusId: await statusId("closed"), runAt: new Date(Date.now() - 60_000), createdById: tech.id } });
    await runDueStatusSchedules();
    expect(await db.requestStatusSchedule.findFirst({ where: { requestId: r.id } })).toMatchObject({ error: expect.stringContaining(RCA_NEEDED) });
    // Made closed at once: resolved, waiting for its report.
    const at = await createRequest({ kind: "INCIDENT", subject: `${P}at once`, requesterId: ravi.id, technicianId: tech.id, statusId: await statusId("closed"), resolution: "By phone." }, { id: null, name: "System", type: "system" });
    expect((await load(at.id)).status.systemKey).toBe("resolved");
  });

  it("is marked on the request, so the desk sees which file it is", async () => {
    const r = await raise("marked");
    await addRcaReport(r.id, [report("cause.pdf")], tech);
    const shown = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: REQUEST_DETAIL_INCLUDE });
    expect(shown.attachments.map((a) => [a.fileName, a.slot])).toEqual([["cause.pdf", "rca"]]);
  });
});

describe("the feedback mail", () => {
  const surveys = (id: string) => db.emailMessage.count({ where: { entityId: id, notificationEvent: "survey.requester" } });
  const raise = (subject: string) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: ravi.id, technicianId: tech.id, description: "x" }, tech);

  it("goes out when the request is closed, once, by hand or by the clock", async () => {
    await saveSetting("survey", { ...(await getSetting("survey")), enabled: true });
    const r = await raise("feedback");
    await move(r.id, "resolved");
    expect(await surveys(r.id)).toBe(0);
    await db.request.update({ where: { id: r.id }, data: { resolvedAt: new Date(Date.now() - 5 * 86_400_000) } });
    await autoCloseResolved();
    expect((await load(r.id)).status.systemKey).toBe("closed");
    expect(await surveys(r.id)).toBe(1);
    await move(r.id, "open");
    await move(r.id, "closed");
    expect(await surveys(r.id)).toBe(1);
    const direct = await raise("direct");
    await move(direct.id, "closed");
    expect(await surveys(direct.id)).toBe(1);
  });

  it("goes out at resolving when set so, and never for a merged or cancelled request", async () => {
    await saveSetting("survey", { ...(await getSetting("survey")), enabled: true, sendWhen: "RESOLVED" });
    const r = await raise("early");
    await move(r.id, "resolved");
    expect(await surveys(r.id)).toBe(1);
    await saveSetting("survey", { ...(await getSetting("survey")), sendWhen: "CLOSED" });
    const [into, from, canceled] = [await raise("s-into"), await raise("s-from"), await raise("s-cancel")];
    await mergeRequests(into.id, [from.id], tech);
    await move(canceled.id, "canceled");
    expect(await surveys(from.id)).toBe(0);
    expect(await surveys(canceled.id)).toBe(0);
  });
});
