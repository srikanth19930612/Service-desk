// Phase 59: group notices with picked technicians, unpicked requests, cancel flags, and
// picked technicians on a new or closed request.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { acceptCancelFlag, raiseCancelFlag, rejectCancelFlag } from "@/lib/requests/cancel-flags";
import { sendUnpickedNotices } from "@/lib/requests/jobs";
import { createRequest, groupNoticeAddresses, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p59.int.test";
const P = "INTP59 ";
const EVENTS = [
  "request.created.group",
  "request.updated.group",
  "request.unpicked.group",
  "request.created.picked",
  "request.closed.picked",
  "request.cancel_flag.technicians",
  "request.cancel_rejected.requester",
  "request.assigned.technician",
];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];
let groupId = "";
let otherGroupId = "";

const actorOf = (p: Person): Actor & { id: string } => ({ id: p.id, name: p.name, type: "user" });
const setRule = (event: string, recipients?: string[]) => {
  const data = { enabled: true, subject: `{{request.ref}} ${event}`, body: "{{actor.name}} {{cancel.reason}} {{group.waiting}}", ...(recipients ? { recipients } : {}) };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const mails = (who: string, event: string, requestId?: string) =>
  db.emailMessage.findMany({ where: { toAddresses: { has: `${who}${MARK}` }, subject: { endsWith: ` ${event}` }, ...(requestId ? { entityId: requestId } : {}) }, select: { textBody: true } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  saved = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  for (const name of ["agent", "member1", "member2", "lead", "picked", "tech", "requester"]) people[name] = { id: "", name: `P59 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  const members = { create: ["member1", "member2", "lead"].map((k) => ({ userId: people[k].id })) };
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Network`, members, notifyNewIds: [people.lead.id], notifyUnpicked: true, notifyUnpickedIds: [people.lead.id, people.member2.id], unpickedAfterMinutes: 30 } })).id;
  otherGroupId = (await db.technicianGroup.create({ data: { name: `${P}Desk`, members: { create: [{ userId: people.member1.id }] }, notifyNew: false, notifyUnpicked: true, unpickedAfterMinutes: 60 } })).id;
  for (const e of EVENTS) await setRule(e);
  await setRule("request.created.picked", [people.picked.id, people.lead.id]);
  await setRule("request.closed.picked", [people.picked.id]);
  await setRule("request.cancel_flag.technicians", [people.picked.id]);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const newRequest = (subject: string, extra: object = {}) =>
  createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: people.requester.id, ...extra }, actorOf(people.agent), { source: "console" });

describe("group notices", () => {
  it("go to the picked members, else the group, and not at all when the group turns them off", async () => {
    expect(await groupNoticeAddresses(db, groupId, "new")).toEqual([people.lead.email]);
    // Nothing picked for updates: every active member, as before.
    expect((await groupNoticeAddresses(db, groupId, "updated")).sort()).toEqual([people.lead.email, people.member1.email, people.member2.email].sort());
    expect(await groupNoticeAddresses(db, otherGroupId, "new")).toEqual([]);
    // A picked technician who leaves the group no longer hears.
    await db.technicianGroupMember.deleteMany({ where: { groupId, userId: people.member2.id } });
    expect(await groupNoticeAddresses(db, groupId, "unpicked")).toEqual([people.lead.email]);
    await db.technicianGroupMember.create({ data: { groupId, userId: people.member2.id } });
  });

  it("a new request tells the group's picked members, and the rule's picked technicians once", async () => {
    const r = await newRequest("New in group", { groupId });
    expect(await mails("lead", "request.created.group", r.id)).toHaveLength(1);
    expect(await mails("member1", "request.created.group", r.id)).toHaveLength(0);
    // "lead" is picked on the rule too, but already heard as the group.
    expect(await mails("lead", "request.created.picked", r.id)).toHaveLength(0);
    expect(await mails("picked", "request.created.picked", r.id)).toHaveLength(1);
  });

  it("closing tells the technicians picked on the rule", async () => {
    const r = await newRequest("To close", { technicianId: people.tech.id });
    const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
    await updateRequest(r.id, { statusId: closed.id, resolution: "Done", closureComments: "Done" }, actorOf(people.tech), { freeMove: true });
    expect(await mails("picked", "request.closed.picked", r.id)).toHaveLength(1);
  });
});

describe("left unpicked", () => {
  it("tells the group's picked technicians once per group after its wait, counting from when the request joined", async () => {
    const r = await newRequest("Waiting", { groupId });
    const fresh = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    const joined = fresh.groupSince!;
    await sendUnpickedNotices(new Date(joined.getTime() + 10 * 60_000));
    expect(await mails("lead", "request.unpicked.group", r.id)).toHaveLength(0);
    const later = new Date(joined.getTime() + 31 * 60_000);
    await sendUnpickedNotices(later);
    await sendUnpickedNotices(later);
    const told = await mails("lead", "request.unpicked.group", r.id);
    expect(told).toHaveLength(1);
    expect(told[0].textBody).toContain("31 minutes");
    expect(await mails("member2", "request.unpicked.group", r.id)).toHaveLength(1);
    expect(await mails("member1", "request.unpicked.group", r.id)).toHaveLength(0);
    // The mark does not make the request look edited.
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(after.unpickedNotifiedFor).toBe(groupId);
    expect(after.updatedAt.getTime()).toBe(fresh.updatedAt.getTime());

    // Moved to another group: its own wait counts from the move.
    await updateRequest(r.id, { groupId: otherGroupId }, actorOf(people.agent));
    const moved = (await db.request.findUniqueOrThrow({ where: { id: r.id } })).groupSince!;
    await sendUnpickedNotices(new Date(moved.getTime() + 30 * 60_000));
    expect(await mails("member1", "request.unpicked.group", r.id)).toHaveLength(0);
    await sendUnpickedNotices(new Date(moved.getTime() + 61 * 60_000));
    expect(await mails("member1", "request.unpicked.group", r.id)).toHaveLength(1);

    // Picked up: no notice.
    const taken = await newRequest("Taken", { groupId, technicianId: people.member1.id });
    await sendUnpickedNotices(new Date(Date.now() + 120 * 60_000));
    expect(await mails("lead", "request.unpicked.group", taken.id)).toHaveLength(0);
  });
});

describe("cancel flags", () => {
  it("raise once, tell the technician and the picked technicians, and clear on accept", async () => {
    const r = await newRequest("Cancel me", { technicianId: people.tech.id });
    await raiseCancelFlag(r.id, "Found the cable was unplugged.", actorOf(people.requester));
    await expect(raiseCancelFlag(r.id, "Again", actorOf(people.requester))).rejects.toThrow(/already asked/);
    const told = await mails("tech", "request.cancel_flag.technicians", r.id);
    expect(told).toHaveLength(1);
    expect(told[0].textBody).toContain("Found the cable was unplugged.");
    expect(await mails("picked", "request.cancel_flag.technicians", r.id)).toHaveLength(1);
    // Raising the flag posts no requester message, so no "requester replied" mail goes out.
    expect(await db.requestComment.count({ where: { requestId: r.id, kind: "REQUESTER_MESSAGE" } })).toBe(0);

    await acceptCancelFlag(r.id, actorOf(people.tech));
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } });
    expect(after.status.systemKey).toBe("canceled");
    expect(after.cancelRequestedAt).toBeNull();
    expect(after.closureComments).toContain("Found the cable was unplugged.");
    await expect(raiseCancelFlag(r.id, "x", actorOf(people.requester))).rejects.toThrow(/cannot be canceled now/);
  });

  it("reject needs a reason, tells the requester, and closing by another route clears the flag", async () => {
    const r = await newRequest("Keep me", { technicianId: people.tech.id });
    await raiseCancelFlag(r.id, "", actorOf(people.requester));
    await expect(rejectCancelFlag(r.id, " ", actorOf(people.tech))).rejects.toThrow(/stays open/);
    await rejectCancelFlag(r.id, "The replacement laptop is already ordered.", actorOf(people.tech));
    expect((await mails("requester", "request.cancel_rejected.requester", r.id))[0].textBody).toContain("already ordered");
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).cancelRequestedAt).toBeNull();
    await expect(acceptCancelFlag(r.id, actorOf(people.tech))).rejects.toThrow(/Nobody has asked/);
    // A flag left on a completed request (it should not be) is never accepted.
    const done = await newRequest("Done already", { technicianId: people.tech.id });
    const closedStatus = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
    await db.request.update({ where: { id: done.id }, data: { statusId: closedStatus.id, cancelRequestedAt: new Date(), cancelRequestedById: people.requester.id } });
    await expect(acceptCancelFlag(done.id, actorOf(people.tech))).rejects.toThrow(/already completed/);
    expect((await db.request.findUniqueOrThrow({ where: { id: done.id } })).cancelRequestedAt).toBeNull();

    await raiseCancelFlag(r.id, "Please", actorOf(people.requester));
    const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
    await updateRequest(r.id, { statusId: resolved.id, resolution: "Fixed anyway" }, actorOf(people.tech), { freeMove: true });
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).cancelRequestedAt).toBeNull();
  });
});
