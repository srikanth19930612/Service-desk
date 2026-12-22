// Phase 399: a requester escalates their own open request from the portal (the Escalation tab).
// It goes to the assigned technician's manager and the escalation contacts set in Setup > Portal
// settings (technicians and a group), once each, by mail and in the bell; with nobody set up, to the
// request's technician, else its group. It is kept in the history, shown to technicians until they
// mark it handled or the request is completed, and only one is open at a time.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { portalEscalate } from "@/app/portal/actions";
import { db } from "@/lib/db";
import { portalVisibleWhere } from "@/lib/portal";
import { closeEscalation, describeRecipients, escalationRecipients, isEscalationRecipient } from "@/lib/requests/escalations";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

// The portal action reads the signed-in person from the session; here the test says who that is.
const session = vi.hoisted(() => ({ userId: "", name: "" }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: session.userId, name: session.name }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: () => undefined, notFound: () => undefined }));

const MARK = "@p399.int.test";
const P = "INTP399 ";
const EVENTS = ["request.escalated", "request.escalation_handled.requester"];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let groupId = "";
let otherGroupId = "";
let mailboxGroupId = "";
let emptyGroupId = "";
let savedPortal: Awaited<ReturnType<typeof getSetting<"portal">>>;
let savedRules: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];

const actorOf = (p: Person): Actor & { id: string } => ({ id: p.id, name: p.name, type: "user" });
const as = (p: Person) => Object.assign(session, { userId: p.id, name: p.name });
const escalate = async (p: Person, requestId: string, reason: string) => {
  as(p);
  const form = new FormData();
  form.set("reason", reason);
  return (await portalEscalate(requestId, {}, form)) ?? {};
};
const mails = (requestId: string, event: string) =>
  db.emailMessage.findMany({ where: { entityId: requestId, notificationEvent: event }, select: { toAddresses: true, subject: true, textBody: true } });
const mailedTo = async (requestId: string, event = "request.escalated") => (await mails(requestId, event)).flatMap((m) => m.toAddresses).sort();
const history = (requestId: string, action: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId, action }, orderBy: { createdAt: "asc" } });
const bell0 = (rows: { title: string }[]) => rows[0]?.title ?? "";
const status = (key: string) => db.status.findUniqueOrThrow({ where: { systemKey: key } });
const setPortal = async (patch: Partial<typeof savedPortal>) => saveSetting("portal", { ...(await getSetting("portal")), ...patch });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.updateMany({ where: { id: { in: uids } }, data: { reportingToId: null } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  savedPortal = await getSetting("portal");
  savedRules = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  // Each event as it ships: the escalation on, the requester's mail off until an admin switches it on.
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  const techs = ["manager", "tech", "contact", "gone", "member", "loner", "member2", "boxer", "boxer2"];
  for (const name of [...techs, "requester", "colleague", "boss"]) people[name] = { id: "", name: `P399 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) {
    p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: techs.includes(key) ? "TECHNICIAN" : "REQUESTER", isActive: key !== "gone" } })).id;
  }
  // The technician reports to the manager; the loner reports to a requester (not a technician).
  await db.user.update({ where: { id: people.tech.id }, data: { reportingToId: people.manager.id } });
  await db.user.update({ where: { id: people.loner.id }, data: { reportingToId: people.boss.id } });
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Escalations`, members: { create: [{ userId: people.member.id }] } } })).id;
  otherGroupId = (await db.technicianGroup.create({ data: { name: `${P}Desk`, members: { create: [{ userId: people.member2.id }] } } })).id;
  // A group with its own mailbox: one mail there, a bell notice for each active member.
  mailboxGroupId = (await db.technicianGroup.create({ data: { name: `${P}Mailbox`, email: `mailbox${MARK}`, members: { create: [{ userId: people.boxer.id }, { userId: people.boxer2.id }, { userId: people.gone.id }] } } })).id;
  // A group with nobody to tell: no address, and only an inactive member.
  emptyGroupId = (await db.technicianGroup.create({ data: { name: `${P}Empty`, members: { create: [{ userId: people.gone.id }] } } })).id;
  // The manager is a contact too (heard once); the inactive contact is skipped.
  await setPortal({ allowEscalate: true, escalateToManager: true, escalationUserIds: [people.contact.id, people.gone.id, people.manager.id], escalationGroupId: groupId });
});

afterAll(async () => {
  await saveSetting("portal", savedPortal);
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of savedRules) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const newRequest = (subject: string, extra: object = {}) =>
  createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: people.requester.id, ...extra }, actorOf(people.tech), { source: "console" });

describe("escalating from the portal", () => {
  it("goes to the technician's manager, the contacts and the group once each, by mail and in the bell, and never to the requester", async () => {
    const r = await newRequest("Printer still broken", { technicianId: people.tech.id });
    expect(await escalate(people.requester, r.id, "  Nobody has replied for a week.  ")).toEqual({ ok: true, message: "Your request has been escalated." });

    const after = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(after.escalationRaisedAt).not.toBeNull();
    expect(after.escalationRaisedById).toBe(people.requester.id);
    expect(after.escalationReason).toBe("Nobody has replied for a week.");
    // The manager first, then the contacts in Setup's order, each once; the inactive one left out.
    expect(after.escalationToIds).toEqual([people.manager.id, people.contact.id]);
    expect(after.escalationToGroupId).toBe(groupId);

    expect(await mailedTo(r.id)).toEqual([people.contact.email, people.manager.email, people.member.email].sort());
    const [mail] = await mails(r.id, "request.escalated");
    expect(mail.subject).toContain(`Escalated by ${people.requester.name}`);
    expect(mail.textBody).toContain("Reason: Nobody has replied for a week.");
    expect(mail.textBody).toContain(`Sent to: ${people.manager.name}, ${people.contact.name} and the ${P}Escalations group`);
    // The requester hears nothing by mail: they read it on the portal.
    expect(await db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: people.requester.email }, notificationEvent: { in: EVENTS } } })).toBe(0);

    // A bell notice for each person mailed.
    for (const who of ["manager", "contact", "member"]) {
      const bell = await db.notification.findMany({ where: { userId: people[who].id, entityId: r.id, title: { contains: "Escalated" } } });
      expect(bell, who).toHaveLength(1);
      expect(bell[0].title).toContain("Escalated by");
      expect(bell[0].link).toBe(`/requests/${r.number}`);
    }
    expect(await db.notification.count({ where: { userId: { in: [people.requester.id, people.gone.id, people.tech.id] }, entityId: r.id, title: { contains: "Escalated" } } })).toBe(0);

    // In the history (the audit log), with the reason and who it went to.
    const [entry] = await history(r.id, "request.escalated");
    expect(entry.actorId).toBe(people.requester.id);
    expect(entry.changes).toEqual({ reason: "Nobody has replied for a week.", to: `${people.manager.name}, ${people.contact.name} and the ${P}Escalations group` });
  });

  it("is refused while one is open, and allowed again once a technician marks it handled", async () => {
    const r = await newRequest("Twice", { technicianId: people.tech.id });
    expect((await escalate(people.requester, r.id, "First")).ok).toBe(true);
    const again = await escalate(people.requester, r.id, "Second");
    expect(again.ok).toBeFalsy();
    expect(again.error).toMatch(/already escalated/);
    expect(await history(r.id, "request.escalated")).toHaveLength(1);

    await closeEscalation(r.id, "Called the requester and agreed a visit.", actorOf(people.manager));
    const cleared = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(cleared.escalationRaisedAt).toBeNull();
    expect(cleared.escalationReason).toBeNull();
    expect(cleared.escalationToIds).toEqual([]);
    const [handled] = await history(r.id, "request.escalation_handled");
    expect(handled.changes).toEqual({ note: "Called the requester and agreed a visit." });
    // The requester's mail about it is off until an admin switches it on.
    expect(await mails(r.id, "request.escalation_handled.requester")).toHaveLength(0);
    await expect(closeEscalation(r.id, "", actorOf(people.manager))).rejects.toThrow(/no open escalation/);

    expect((await escalate(people.requester, r.id, "Still not fixed")).ok).toBe(true);
    expect(await history(r.id, "request.escalated")).toHaveLength(2);
  });

  it("ends when the request is completed, and may be raised again after it is reopened", async () => {
    const r = await newRequest("Completed", { technicianId: people.tech.id });
    expect((await escalate(people.requester, r.id, "Too slow")).ok).toBe(true);
    await updateRequest(r.id, { statusId: (await status("resolved")).id, resolution: "Replaced the toner." }, actorOf(people.tech), { freeMove: true });
    const resolved = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(resolved.escalationRaisedAt).toBeNull();
    const [ended] = await history(r.id, "request.escalation_handled");
    expect(ended.actorId).toBe(people.tech.id);
    expect(ended.changes).toEqual({ note: "The request was resolved." });

    // A completed request cannot be escalated.
    expect((await escalate(people.requester, r.id, "Again")).error).toMatch(/cannot be escalated now/);
    await updateRequest(r.id, { statusId: (await status("open")).id }, actorOf(people.tech), { freeMove: true });
    expect((await escalate(people.requester, r.id, "It broke again")).ok).toBe(true);
  });

  it("is refused on someone else's request, even one shared with them, and on a closed one", async () => {
    const r = await newRequest("Not yours", { technicianId: people.tech.id });
    expect((await escalate(people.colleague, r.id, "Me too")).error).toBe("Request not found.");
    // Shared: the colleague may read it on the portal, but not escalate it.
    await db.requestShare.create({ data: { requestId: r.id, userId: people.colleague.id } });
    expect(await db.request.count({ where: { AND: [await portalVisibleWhere(people.colleague.id), { id: r.id }] } })).toBe(1);
    expect((await escalate(people.colleague, r.id, "Me too")).error).toBe("Request not found.");
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).escalationRaisedAt).toBeNull();

    const closed = await newRequest("Closed", { technicianId: people.tech.id });
    await updateRequest(closed.id, { statusId: (await status("closed")).id, resolution: "Done", closureComments: "Done" }, actorOf(people.tech), { freeMove: true });
    expect((await escalate(people.requester, closed.id, "Why closed?")).error).toMatch(/cannot be escalated now/);
    expect(await history(closed.id, "request.escalated")).toHaveLength(0);
  });

  it("needs a reason, and is refused while Setup turns it off", async () => {
    const r = await newRequest("Reasons", { technicianId: people.tech.id });
    const blank = await escalate(people.requester, r.id, "   ");
    expect(blank.fieldErrors?.reason).toEqual(["Say why you are escalating it."]);
    expect((await escalate(people.requester, r.id, "x".repeat(2001))).fieldErrors?.reason?.[0]).toMatch(/under 2000/);
    await setPortal({ allowEscalate: false });
    try {
      expect((await escalate(people.requester, r.id, "Please")).error).toBe("Escalating requests is turned off.");
    } finally {
      await setPortal({ allowEscalate: true });
    }
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).escalationRaisedAt).toBeNull();
  });
});

describe("who it goes to", () => {
  it("skips a manager who is not a technician, and the manager when Setup says so", async () => {
    const r = await db.request.findFirstOrThrow({ where: { subject: `${P}Reasons` } });
    const portal = { escalateToManager: true, escalationUserIds: [], escalationGroupId: "" };
    // The loner's manager is a requester: the mail would link to a page they cannot open.
    const loner = await escalationRecipients(db, { ...r, technicianId: people.loner.id }, portal);
    expect(loner.people.map((p) => p.id)).toEqual([people.loner.id]);
    expect(loner.fallback).toBe(true);
    const off = await escalationRecipients(db, { ...r, technicianId: people.tech.id }, { ...portal, escalateToManager: false, escalationUserIds: [people.contact.id] });
    expect(off.people.map((p) => p.id)).toEqual([people.contact.id]);
    // The requester is never among them, even as a contact.
    const self = await escalationRecipients(db, { ...r, requesterId: people.contact.id, technicianId: null }, { ...portal, escalationUserIds: [people.contact.id] });
    expect(self.people).toEqual([]);
  });

  it("with nobody set up, goes to the request's technician, else its group; with neither, nobody is told", async () => {
    await setPortal({ escalateToManager: false, escalationUserIds: [], escalationGroupId: "" });
    try {
      const own = await newRequest("Own technician", { technicianId: people.member2.id });
      expect((await escalate(people.requester, own.id, "Help")).ok).toBe(true);
      expect(await mailedTo(own.id)).toEqual([people.member2.email]);

      const grouped = await newRequest("Group only", { groupId: otherGroupId });
      expect((await escalate(people.requester, grouped.id, "Help")).ok).toBe(true);
      expect(await mailedTo(grouped.id)).toEqual([people.member2.email]);
      expect((await db.request.findUniqueOrThrow({ where: { id: grouped.id } })).escalationToGroupId).toBe(otherGroupId);
      expect((await history(grouped.id, "request.escalated"))[0].changes).toMatchObject({ to: `the ${P}Desk group` });

      const nobody = await newRequest("Nobody");
      expect((await escalate(people.requester, nobody.id, "Hello?")).ok).toBe(true);
      expect(await mailedTo(nobody.id)).toEqual([]);
      expect((await history(nobody.id, "request.escalated"))[0].changes).toMatchObject({ to: "" });
    } finally {
      await setPortal({ escalateToManager: true, escalationUserIds: [people.contact.id, people.gone.id, people.manager.id], escalationGroupId: groupId });
    }
  });

  it("mails a group with its own address once there, and leaves each active member a bell notice", async () => {
    await setPortal({ escalateToManager: false, escalationUserIds: [people.boxer2.id], escalationGroupId: mailboxGroupId });
    try {
      const r = await newRequest("Mailbox group", { technicianId: people.tech.id });
      expect((await escalate(people.requester, r.id, "Please look")).ok).toBe(true);
      // The named contact by their own address, the group at its mailbox (not its members').
      expect(await mailedTo(r.id)).toEqual([people.boxer2.email, `mailbox${MARK}`].sort());
      // One bell notice each: boxer from the group, boxer2 from their own mail (not twice); none for the inactive member.
      for (const who of ["boxer", "boxer2"]) {
        const bell = await db.notification.findMany({ where: { userId: people[who].id, entityId: r.id, title: { contains: "Escalated" } } });
        expect(bell, who).toHaveLength(1);
        expect(bell[0].link).toBe(`/requests/${r.number}`);
      }
      expect(bell0(await db.notification.findMany({ where: { userId: people.boxer.id, entityId: r.id, title: { contains: "Escalated" } } }))).toContain(`Escalated by ${people.requester.name}`);
      expect(await db.notification.count({ where: { userId: people.gone.id, entityId: r.id } })).toBe(0);

      // Its members may mark it handled, like the people named; others may not.
      const open = await db.request.findUniqueOrThrow({ where: { id: r.id } });
      expect(await isEscalationRecipient(db, open, people.boxer.id)).toBe(true);
      expect(await isEscalationRecipient(db, open, people.boxer2.id)).toBe(true);
      expect(await isEscalationRecipient(db, open, people.gone.id)).toBe(false);
      expect(await isEscalationRecipient(db, open, people.member2.id)).toBe(false);

      // With the escalation mail switched off, nobody gets a bell notice either.
      await db.notificationTemplate.create({ data: { event: "request.escalated", enabled: false, subject: "x", body: "x" } });
      try {
        const quiet = await newRequest("Mailbox quiet", { technicianId: people.tech.id });
        expect((await escalate(people.requester, quiet.id, "Hello")).ok).toBe(true);
        expect(await mailedTo(quiet.id)).toEqual([]);
        expect(await db.notification.count({ where: { userId: { in: [people.boxer.id, people.boxer2.id] }, entityId: quiet.id } })).toBe(0);
      } finally {
        await db.notificationTemplate.deleteMany({ where: { event: "request.escalated" } });
      }
    } finally {
      await setPortal({ escalateToManager: true, escalationUserIds: [people.contact.id, people.gone.id, people.manager.id], escalationGroupId: groupId });
    }
  });

  it("does not count a group with nobody to tell: it falls back, and is not named", async () => {
    const r = await db.request.findFirstOrThrow({ where: { subject: `${P}Reasons` } });
    const portal = { escalateToManager: false, escalationUserIds: [], escalationGroupId: emptyGroupId };
    const viaSetup = await escalationRecipients(db, { ...r, technicianId: people.member2.id, groupId: null }, portal);
    expect(viaSetup.group).toBeNull();
    expect(viaSetup.fallback).toBe(true);
    expect(viaSetup.people.map((p) => p.id)).toEqual([people.member2.id]);
    // As the request's own group, with no technician: nobody, and named as nobody.
    const own = await escalationRecipients(db, { ...r, technicianId: null, groupId: emptyGroupId }, { ...portal, escalationGroupId: "" });
    expect(own).toEqual({ people: [], group: null, fallback: true });
    expect(describeRecipients(own)).toBe("");
    // A group whose only active member is the requester tells nobody either.
    const self = await escalationRecipients(db, { ...r, requesterId: people.member2.id, technicianId: null, groupId: otherGroupId }, { ...portal, escalationGroupId: "" });
    expect(self.group).toBeNull();
  });

  it("names them in words", () => {
    expect(describeRecipients({ people: [], group: null })).toBe("");
    expect(describeRecipients({ people: [{ name: "Ann" }], group: null })).toBe("Ann");
    expect(describeRecipients({ people: [{ name: "Ann" }, { name: "Bo" }], group: { name: "Network" } })).toBe("Ann, Bo and the Network group");
  });
});
