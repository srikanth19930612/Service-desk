// Phase 61: request editors.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { portalRequestWhere, portalVisibleWhere } from "@/lib/portal";
import { changeEditor, editorUpdate } from "@/lib/requests/editors";
import { sendUnpickedNotices } from "@/lib/requests/jobs";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p61.int.test";
const P = "INTP61 ";
const EVENTS = ["request.editor.waiting.editor", "request.editor.waiting.requester", "request.editor.updated.requester", "request.editor.updated.technician", "request.editor.removed.editor", "approval.requested.approver", "request.status.requester"];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];
let templateId = "";
let plainTemplateId = "";
let optionalTemplateId = "";

const actorOf = (p: Person): Actor & { id: string } => ({ id: p.id, name: p.name, type: "user" });
const setRule = (event: string) => {
  const data = { enabled: true, subject: `{{request.ref}} ${event}`, body: "{{editor.name}}|{{request.portalLink}}" };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const mails = (who: string, event: string, requestId: string) =>
  db.emailMessage.findMany({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { endsWith: ` ${event}` }, entityId: requestId }, select: { textBody: true } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  for (const name of ["requester", "editor", "other", "tech", "approver"]) people[name] = { id: "", name: `P61 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "tech" || key === "approver" ? "TECHNICIAN" : "REQUESTER" } })).id;
  templateId = (
    await db.requestTemplate.create({ data: { name: `${P}New hire`, kind: "SERVICE_REQUEST", editorField: "required", approvalConfig: [{ approvers: [{ type: "user", userId: people.approver.id }] }] } })
  ).id;
  plainTemplateId = (await db.requestTemplate.create({ data: { name: `${P}Plain`, kind: "SERVICE_REQUEST" } })).id;
  optionalTemplateId = (await db.requestTemplate.create({ data: { name: `${P}Optional`, kind: "SERVICE_REQUEST", editorField: "optional" } })).id;
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const raise = (subject: string, editorId: string | null, extra: object = {}, template = templateId) =>
  createRequest({ kind: "SERVICE_REQUEST", templateId: template, subject: `${P}${subject}`, requesterId: people.requester.id, ...extra }, actorOf(people.requester), { source: "portal", editorId });

describe("raising with an editor", () => {
  it("needs a fitting editor when the template asks for one", async () => {
    await expect(raise("No editor", null)).rejects.toThrow(/Name the person/);
    await expect(raise("Technician editor", people.tech.id)).rejects.toThrow(/someone else/);
    await expect(raise("Self editor", people.requester.id)).rejects.toThrow(/someone else/);
    // A template without the field ignores an editor.
    const plain = await raise("Plain", people.editor.id, {}, plainTemplateId);
    expect(plain.editorId).toBeNull();
  });

  it("waits On Hold for the editor, tells them, and starts approvals only after their update", async () => {
    const r = await raise("Laptop for the new hire", people.editor.id);
    const row = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true, approvalStages: true } });
    expect(row.status.systemKey).toBe("on_hold");
    expect(row.editorWaitingSince).not.toBeNull();
    expect(row.approvalStages).toHaveLength(0);
    const told = await mails("editor", "request.editor.waiting.editor", r.id);
    expect(told).toHaveLength(1);
    expect(told[0].textBody).toContain(`/portal/requests/${r.number}`);
    expect(await mails("requester", "request.editor.waiting.requester", r.id)).toHaveLength(1);
    expect(await mails("approver", "approval.requested.approver", r.id)).toHaveLength(0);

    // The editor reads it in the portal, but replying and cancelling stay with the requester.
    expect(await db.request.count({ where: { AND: [await portalVisibleWhere(people.editor.id), { id: r.id }] } })).toBe(1);
    expect(await db.request.count({ where: { AND: [portalRequestWhere(people.editor.id), { id: r.id }] } })).toBe(0);
    // A requester's message does not take it out of the wait.
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Any news?" }, actorOf(people.requester));
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).editorWaitingSince).not.toBeNull();

    await expect(editorUpdate(r.id, { subject: "x", description: null }, actorOf(people.other))).rejects.toThrow(/no longer waits/);
    await editorUpdate(r.id, { subject: `${P}Laptop, 14 inch, for Ana`, description: "Needs Office and VPN." }, actorOf(people.editor));
    await expect(editorUpdate(r.id, { subject: "again", description: null }, actorOf(people.editor))).rejects.toThrow(/no longer waits/);
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true, approvalStages: true } });
    expect(after.subject).toBe(`${P}Laptop, 14 inch, for Ana`);
    expect(after.editorWaitingSince).toBeNull();
    // On to approval (whose waiting status is On Hold by default), by way of the editor's update.
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "request.editor_updated" } })).toBe(1);
    // The editor rules say what happened; no generic "Status changed" mails on the way.
    expect(await db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: people.requester.email }, subject: { endsWith: " request.status.requester" } } })).toBe(0);
    expect(after.approvalStages).toHaveLength(1);
    expect(after.approvalStatus).toBe("PENDING");
    expect(await mails("approver", "approval.requested.approver", r.id)).toHaveLength(1);
    expect(await mails("requester", "request.editor.updated.requester", r.id)).toHaveLength(1);
  });
});

describe("an optional editor", () => {
  it("may be left out, and without approvals the editor's update opens the request", async () => {
    const none = await raise("Nobody named", null, {}, optionalTemplateId);
    expect((await db.request.findUniqueOrThrow({ where: { id: none.id }, include: { status: true } })).status.systemKey).toBe("open");
    const r = await raise("Named", people.editor.id, {}, optionalTemplateId);
    await editorUpdate(r.id, { subject: `${P}Named, with details`, description: "Room 4" }, actorOf(people.editor));
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } })).status.systemKey).toBe("open");
  });
});

describe("changing the editor and ending the wait", () => {
  it("tells both editors, and the old one can no longer update or read it", async () => {
    const r = await raise("Desk move", people.editor.id);
    await expect(changeEditor(r.id, people.tech.id, actorOf(people.tech))).rejects.toThrow(/someone else/);
    await changeEditor(r.id, people.other.id, actorOf(people.tech));
    expect(await mails("editor", "request.editor.removed.editor", r.id)).toHaveLength(1);
    expect(await mails("other", "request.editor.waiting.editor", r.id)).toHaveLength(1);
    await expect(editorUpdate(r.id, { subject: "x", description: null }, actorOf(people.editor))).rejects.toThrow(/no longer waits/);
    expect(await db.request.count({ where: { AND: [await portalVisibleWhere(people.editor.id), { id: r.id }] } })).toBe(0);
  });

  it("ends when a technician moves the request on, and the unpicked notice skips it meanwhile", async () => {
    const group = await db.technicianGroup.create({ data: { name: `${P}Group`, members: { create: [{ userId: people.tech.id }] }, notifyUnpicked: true, unpickedAfterMinutes: 1 } });
    const r = await raise("Waiting in a group", people.editor.id, { groupId: group.id });
    await sendUnpickedNotices(new Date(Date.now() + 10 * 60_000));
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).unpickedNotifiedFor).toBeNull();
    const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
    await updateRequest(r.id, { statusId: open.id }, actorOf(people.tech), { freeMove: true });
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).editorWaitingSince).toBeNull();
    await expect(editorUpdate(r.id, { subject: "x", description: null }, actorOf(people.editor))).rejects.toThrow(/no longer waits/);
    // The template's approvals start now, once.
    expect(await db.approvalStage.count({ where: { requestId: r.id } })).toBe(1);
    expect(await mails("approver", "approval.requested.approver", r.id)).toHaveLength(1);

    // Closing instead starts nothing.
    const closedOne = await raise("Closed while waiting", people.editor.id);
    const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
    await updateRequest(closedOne.id, { statusId: closed.id, resolution: "Not needed" }, actorOf(people.tech), { freeMove: true });
    expect(await db.approvalStage.count({ where: { requestId: closedOne.id } })).toBe(0);
  });
});
