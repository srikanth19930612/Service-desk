// Phase 47: the reference's request notification rules, and responses to problem emails.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createProblem } from "@/lib/problems/service";
import { problemConversations } from "@/lib/problems/conversations";
import { addFollower } from "@/lib/requests/followers";
import { processInboundEmails } from "@/lib/requests/inbound";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { decideApproval, submitForApproval } from "@/lib/requests/service-extras";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p47.int.test";
const P = "INTP47 ";
const EVENTS = [
  "request.reply.followers",
  "request.requester_message.followers",
  "request.note.followers",
  "request.reply_receipt.requester",
  "request.email_rejected.sender",
  "request.approval.decided.requester",
  "request.sla.changed.requester",
  "request.reopened_from_cancel.requester",
  "request.canceled.picked",
  "request.reopened_from_cancel.technicians",
  "request.follower.changed.technician",
  "request.approval.acted.picked",
  "problem.response.technician",
];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];
let originalRequests: Awaited<ReturnType<typeof getSetting<"requests">>>;

const actorOf = (p: Person): Actor => ({ id: p.id, name: p.name, type: "user" });
/** Switches a rule on with a subject naming it (rows are restored afterwards). */
const setRule = (event: string, recipients?: string[]) => {
  const data = { enabled: true, subject: `{{request.ref}} ${event}`, body: "{{actor.name}} {{comment.body}} {{request.portalLink}} {{sla.name}}", ...(recipients ? { recipients } : {}) };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const mails = (who: string, event: string) => db.emailMessage.findMany({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { contains: event } }, select: { textBody: true, headers: true } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...reqs.map((r) => r.id), ...problems.map((p) => p.id)];
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { fromAddress: { endsWith: MARK } }, { toAddresses: { hasSome: Object.values(people).map((p) => p.email).concat([`stranger${MARK}`, `lister${MARK}`]) } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.sla.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  originalRequests = await getSetting("requests");
  for (const name of ["tech", "follower", "picked", "requester", "approver", "sender"]) people[name] = { id: "", name: `P47 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) {
    p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  }
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await saveSetting("requests", originalRequests);
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const newRequest = (subject: string, extra: object = {}) =>
  createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: people.requester.id, technicianId: people.tech.id, ...extra }, actorOf(people.sender), { source: "console" });

describe("request rules", () => {
  it("tell followers of replies, requester replies and notes by separate rules", async () => {
    const r = await newRequest("Followed");
    await addFollower(r.id, people.follower.id, actorOf(people.sender));
    expect((await mails("tech", "request.follower.changed.technician")).length).toBe(1);
    await addComment(r.id, { kind: "REPLY", body: "We are on it." }, actorOf(people.tech));
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Thanks." }, actorOf(people.requester));
    await addComment(r.id, { kind: "NOTE", body: "Checked the logs.", isPublic: false }, actorOf(people.tech));
    for (const e of ["request.reply.followers", "request.requester_message.followers", "request.note.followers"]) expect((await mails("follower", e)).length, e).toBe(1);
  });

  it("tell picked technicians of a cancel, and requester and technicians of a reopen", async () => {
    await setRule("request.canceled.picked", [people.picked.id]);
    await setRule("request.reopened_from_cancel.technicians", [people.picked.id]);
    const r = await newRequest("Cancel me");
    const canceled = await db.status.findUniqueOrThrow({ where: { systemKey: "canceled" } });
    const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
    await updateRequest(r.id, { statusId: canceled.id }, actorOf(people.sender));
    expect((await mails("picked", "request.canceled.picked")).length).toBe(1);
    await updateRequest(r.id, { statusId: open.id }, actorOf(people.sender));
    const toRequester = await mails("requester", "request.reopened_from_cancel.requester");
    expect(toRequester.length).toBe(1);
    // Requesters get the portal's address of their request.
    expect(toRequester[0].textBody).toContain(`/portal/requests/${r.number}`);
    expect((await mails("tech", "request.reopened_from_cancel.technicians")).length).toBe(1);
    expect((await mails("picked", "request.reopened_from_cancel.technicians")).length).toBe(1);
  });

  it("tell the requester when a new SLA applies after an update", async () => {
    const high = await db.priority.findUniqueOrThrow({ where: { name: "High" } });
    await db.sla.create({
      data: { name: `${P}Fast lane`, kind: "INCIDENT", sortOrder: -5, responseMinutes: 15, resolutionMinutes: 120, criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "INTP47 sla" }, { field: "priorityId", operator: "is", value: [high.id] }] } },
    });
    const r = await newRequest("sla check");
    expect((await mails("requester", "request.sla.changed.requester")).length).toBe(0);
    await updateRequest(r.id, { priorityId: high.id }, actorOf(people.tech));
    const sent = await mails("requester", "request.sla.changed.requester");
    expect(sent.length).toBe(1);
    expect(sent[0].textBody).toContain(`${P}Fast lane`);
  });

  it("tell the approval's sender and the requester of each decision, and the requester of the outcome", async () => {
    await setRule("request.approval.acted.picked", ["approvalSender", "requester"]);
    const r = await newRequest("Needs approval");
    await submitForApproval(r.id, [[people.approver.id]], actorOf(people.tech));
    const approval = await db.approval.findFirstOrThrow({ where: { stage: { requestId: r.id }, approverId: people.approver.id } });
    await decideApproval(approval.id, "APPROVED", "OK", actorOf(people.approver));
    expect((await mails("tech", "request.approval.acted.picked")).length).toBe(1);
    expect((await mails("requester", "request.approval.acted.picked")).length).toBe(1);
    expect((await mails("approver", "request.approval.acted.picked")).length).toBe(0);
    expect((await mails("requester", "request.approval.decided.requester")).length).toBe(1);
  });
});

describe("email", () => {
  const inbound = (data: { from: string; subject: string; text: string; inReplyTo?: string; headers?: object }) =>
    db.emailMessage.create({
      data: { direction: "INBOUND", status: "RECEIVED", messageId: `<p47-${Math.random().toString(36).slice(2)}@client.example>`, fromAddress: data.from, toAddresses: ["servicedesk@example.com"], subject: data.subject, textBody: data.text, inReplyTo: data.inReplyTo ?? null, references: data.inReplyTo ?? null, headers: (data.headers ?? {}) as object },
    });

  it("send a receipt for a requester's email reply, once an hour, as an automatic answer", async () => {
    const r = await newRequest("Receipt");
    const settings = await getSetting("requests");
    const ref = `${settings.incidentPrefix}${r.number}`;
    await inbound({ from: people.requester.email, subject: `Re: [${ref}] ${P}Receipt`, text: "Here is the log." });
    await inbound({ from: people.requester.email, subject: `Re: [${ref}] ${P}Receipt`, text: "And another." });
    await processInboundEmails(50);
    const receipts = await mails("requester", "request.reply_receipt.requester");
    expect(receipts.length).toBe(1);
    expect((receipts[0].headers as Record<string, string>)["auto-submitted"]).toBe("auto-replied");
  });

  it("tell an unknown sender why their email was not logged, once, and never answer automatic mail", async () => {
    await saveSetting("requests", { ...originalRequests, createFromEmail: true, acceptUnknownSenders: false });
    const one = await inbound({ from: `stranger${MARK}`, subject: `${P}Printer`, text: "Broken." });
    await inbound({ from: `stranger${MARK}`, subject: `${P}Printer again`, text: "Still broken." });
    await inbound({ from: `stranger${MARK}`, subject: `${P}Out of office`, text: "Away.", headers: { "auto-submitted": "auto-replied" } });
    // Mail through a mailing list is never answered automatically.
    await inbound({ from: `lister${MARK}`, subject: `${P}Digest`, text: "News.", headers: { "list-id": "<news.example.com>" } });
    await processInboundEmails(50);
    expect(await db.emailMessage.count({ where: { direction: "OUTBOUND", toAddresses: { has: `lister${MARK}` } } })).toBe(0);
    const rejections = await db.emailMessage.findMany({ where: { direction: "OUTBOUND", entityType: "EmailRejection", toAddresses: { has: `stranger${MARK}` } } });
    expect(rejections.length).toBe(1);
    expect(rejections[0].entityId).toBe(one.id);
    await saveSetting("requests", originalRequests);
  });

  it("keep a reply to a problem's email on the problem and tell its technician", async () => {
    const p = await createProblem({ title: `${P}Wi-Fi drops`, technicianId: people.tech.id }, { id: people.sender.id, name: people.sender.name, type: "user" });
    const ours = await db.emailMessage.create({
      data: { direction: "OUTBOUND", status: "SENT", messageId: `<p47-out-${Date.now()}@desk.example>`, fromAddress: "servicedesk@example.com", toAddresses: [people.requester.email], subject: `${P}update`, textBody: "We are looking at it.", entityType: "ProblemNotification", entityId: p.id },
    });
    const reply = await inbound({ from: people.requester.email, subject: `Re: ${P}update`, text: "It drops every hour.\n\nOn Monday someone wrote:\n> We are looking at it.", inReplyTo: ours.messageId! });
    await processInboundEmails(50);
    expect(await db.emailMessage.findUniqueOrThrow({ where: { id: reply.id } })).toMatchObject({ status: "PROCESSED", entityType: "ProblemResponse", entityId: p.id });
    expect((await mails("tech", "problem.response.technician")).some((m) => m.textBody?.includes("It drops every hour."))).toBe(true);
    const timeline = await problemConversations(p.id, { emails: true, system: false, notes: false });
    const response = timeline.find((e) => e.kind === "response");
    expect(response).toMatchObject({ body: "It drops every hour." });
    // No request was raised from it.
    expect(await db.request.count({ where: { subject: { contains: `${P}update` } } })).toBe(0);
  });
});
