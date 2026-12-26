// Phase 447: an escalation takes the request with it, up the reporting lines. It goes to the manager
// above whoever holds the request, who is assigned it and gets the whole conversation in one mail; passed
// up again it goes to that manager's own manager, to the top. A manager on leave or switched off is passed
// over, reporting lines that go round do not send it back down, the requester gets no mail, and an SLA
// level can do the same by the clock, one manager per run.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { passEscalationAction } from "@/app/(console)/requests/[number]/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { nextManager } from "@/lib/requests/escalation-chain";
import { escalateOnTime, managerAbove, passEscalationUp, raiseEscalation, raiseTechnicianEscalation } from "@/lib/requests/escalations";
import { checkSlaBreaches } from "@/lib/requests/jobs";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers({ "x-sd-area": "console" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@p447.int.test";
const P = "INTP447 ";
const VIEW_ROLE = `${P}View requests only`;
const EVENTS = ["request.escalated", "request.escalated_by_technician", "request.assigned.requester", "request.assigned.technician"];
type Person = { id: string; name: string; email: string; token: string };
const people: Record<string, Person> = {};
let savedPortal: Awaited<ReturnType<typeof getSetting<"portal">>>;
let savedRules: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];

const actorOf = (p: Person): Actor & { id: string } => ({ id: p.id, name: p.name, type: "user" });
const row = (id: string) => db.request.findUniqueOrThrow({ where: { id } });
const mails = (requestId: string) => db.emailMessage.findMany({ where: { entityId: requestId, notificationEvent: { in: EVENTS } }, orderBy: { createdAt: "asc" } });
const mailed = async (requestId: string) => (await mails(requestId)).map((m) => `${m.notificationEvent} ${m.toAddresses.join(",")}`);
const history = (requestId: string, action: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId, action }, orderBy: { createdAt: "asc" } });
const none = { userIds: [], groupId: "" };
/** A request with nothing mailed yet: the mails of raising and assigning it are cleared. */
async function newRequest(subject: string, technician: string | null = "tech") {
  const r = await createRequest(
    { kind: "INCIDENT", subject: `${P}${subject}`, description: "The first message: nothing prints.", requesterId: people.requester.id, technicianId: technician ? people[technician].id : null },
    actorOf(people.requester),
    { source: "portal" },
  );
  await db.emailMessage.deleteMany({ where: { entityId: r.id } });
  await db.notification.deleteMany({ where: { entityId: r.id } });
  return r;
}

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const reqs = (await db.request.findMany({ where: { OR: [{ subject: { startsWith: P } }, { requesterId: { in: uids } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Request", entityId: { in: reqs } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs } } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: uids } }, { entityType: "Request", entityId: { in: reqs } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.sla.deleteMany({ where: { name: { startsWith: P } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.technicianUnavailability.deleteMany({ where: { userId: { in: uids } } });
  await db.user.updateMany({ where: { id: { in: uids } }, data: { reportingToId: null } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: VIEW_ROLE } });
}

beforeAll(async () => {
  savedPortal = await getSetting("portal");
  savedRules = (await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } })).map((r) => ({ event: r.event, enabled: r.enabled, subject: r.subject, body: r.body, recipients: r.recipients }));
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  await cleanup();
  const admin = (await db.role.findUniqueOrThrow({ where: { name: "Administrator" } })).id;
  const viewOnly = (await db.role.create({ data: { name: VIEW_ROLE, permissions: { create: [{ module: "requests", action: "view" }] } } })).id;
  const techs: Record<string, string> = { tech: admin, lead: admin, head: admin, away: admin, under: admin, ring1: admin, ring2: admin, viewer: viewOnly };
  for (const key of [...Object.keys(techs), "requester"]) {
    const isTech = key in techs;
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P447 ${key}`, userType: isTech ? "TECHNICIAN" : "REQUESTER", ...(isTech ? { roles: { create: { roleId: techs[key] } } } : {}) } });
    const token = `p447-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3_600_000) } });
    people[key] = { id: u.id, name: u.name, email: u.email, token };
  }
  // tech > lead > head; under > away (on leave) > lead; ring1 > ring2 > ring1.
  for (const [who, manager] of [["tech", "lead"], ["lead", "head"], ["under", "away"], ["away", "lead"], ["ring1", "ring2"], ["ring2", "ring1"]]) {
    await db.user.update({ where: { id: people[who].id }, data: { reportingToId: people[manager].id } });
  }
  await db.technicianUnavailability.create({ data: { userId: people.away.id, startsAt: new Date(Date.now() - 86_400_000), endsAt: new Date(Date.now() + 86_400_000) } });
  await saveSetting("portal", { ...savedPortal, allowEscalate: true, escalateToManager: true, escalateTransfer: true, escalationUserIds: [], escalationGroupId: "" });
});

afterAll(async () => {
  await saveSetting("portal", savedPortal);
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of savedRules) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

describe("the next manager up", () => {
  it("passes over one on leave, one switched off and one to skip, and stops at the top and in a circle", async () => {
    expect((await nextManager(db, people.tech.id, []))?.id).toBe(people.lead.id);
    expect((await nextManager(db, people.under.id, []))?.id).toBe(people.lead.id);
    expect((await nextManager(db, people.tech.id, [people.lead.id]))?.id).toBe(people.head.id);
    expect(await nextManager(db, people.head.id, [])).toBeNull();
    expect(await nextManager(db, null, [])).toBeNull();
    expect((await nextManager(db, people.ring1.id, []))?.id).toBe(people.ring2.id);
    expect(await nextManager(db, people.ring1.id, [people.ring2.id])).toBeNull();
    await db.user.update({ where: { id: people.lead.id }, data: { isActive: false } });
    try {
      expect((await nextManager(db, people.tech.id, []))?.id).toBe(people.head.id);
    } finally {
      await db.user.update({ where: { id: people.lead.id }, data: { isActive: true } });
    }
  });
});

describe("an escalation takes the request up", () => {
  it("to the technician's manager, then to that manager's manager, with one mail each and none to the requester", async () => {
    const r = await newRequest("Three people");
    await addComment(r.id, { kind: "REPLY", body: "Please restart the printer." }, actorOf(people.tech));
    await addComment(r.id, { kind: "NOTE", body: "Secret: the customer is difficult.", isPublic: false }, actorOf(people.tech));
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Restarted <twice>, still nothing." }, actorOf(people.requester));
    await db.emailMessage.deleteMany({ where: { entityId: r.id } });

    await raiseEscalation(r.id, "Nobody helps.", actorOf(people.requester));
    expect((await row(r.id)).technicianId).toBe(people.lead.id);
    expect(await mailed(r.id)).toEqual([`request.escalated ${people.lead.email}`]);

    // The whole conversation, in order, without the private note.
    const [mail] = await mails(r.id);
    const text = mail.textBody ?? "";
    const order = ["Reason: Nobody helps.", `Assigned to: ${people.lead.name}`, `Before the escalation: ${people.tech.name}`, "The first message: nothing prints.", "Please restart the printer.", "Restarted <twice>, still nothing."].map((s) => text.indexOf(s));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).not.toContain("Secret");
    expect(text).toContain("1 private note is on the request page only.");
    expect(mail.htmlBody).toContain("Restarted &lt;twice&gt;, still nothing.");
    expect(mail.htmlBody).toContain(`<strong>${people.requester.name}</strong>`);
    expect(mail.htmlBody).not.toContain("Secret");
    // Each detail on a line of its own in the formatted mail too.
    expect(mail.htmlBody).toContain(`Assigned to: ${people.lead.name}<br>Before the escalation: ${people.tech.name}<br>`);

    // The technician who had it finds out from the bell.
    expect(await db.notification.count({ where: { userId: people.tech.id, entityId: r.id, title: { contains: `Now with ${people.lead.name}` } } })).toBe(1);

    // The manager cannot either: their own manager gets it, the same way.
    const next = await passEscalationUp(r.id, "Needs a new printer.", actorOf(people.lead));
    expect(next.id).toBe(people.head.id);
    const after = await row(r.id);
    expect(after.technicianId).toBe(people.head.id);
    expect(after.escalationToIds).toEqual([people.head.id, people.lead.id]);
    // Still the requester's own escalation, with their reason: the portal goes on showing it.
    expect(after.escalationByTechnician).toBe(false);
    expect(after.escalationRaisedById).toBe(people.requester.id);
    expect(after.escalationReason).toBe("Nobody helps.");
    expect(await mailed(r.id)).toEqual([`request.escalated ${people.lead.email}`, `request.escalated_by_technician ${people.head.email}`]);
    expect((await mails(r.id))[1].textBody).toContain("The first message: nothing prints.");
    expect((await history(r.id, "request.escalation_passed"))[0].changes).toEqual({ reason: "Needs a new printer.", to: people.head.name });

    // The top.
    expect(await managerAbove(db, after, people.head.id)).toBeNull();
    await expect(passEscalationUp(r.id, "And now?", actorOf(people.head))).rejects.toThrow(/no manager above/);
    expect((await row(r.id)).technicianId).toBe(people.head.id);
    expect(await db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: people.requester.email } } })).toBe(0);
  });

  it("reaches a manager who is an escalation contact too, and goes up again after it was handed back", async () => {
    await saveSetting("portal", { ...(await getSetting("portal")), escalationUserIds: [people.head.id] });
    try {
      const r = await newRequest("Head is a contact");
      await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
      expect((await row(r.id)).escalationToIds).toEqual([people.lead.id, people.head.id]);
      expect((await passEscalationUp(r.id, "Higher", actorOf(people.lead))).id).toBe(people.head.id);
      expect((await row(r.id)).technicianId).toBe(people.head.id);
      expect((await row(r.id)).escalationToIds).toEqual([people.head.id, people.lead.id]);

      // Handed back down by hand: the lead can send it up once more.
      await updateRequest(r.id, { technicianId: people.lead.id }, actorOf(people.head));
      expect((await passEscalationUp(r.id, "Once more", actorOf(people.lead))).id).toBe(people.head.id);
      expect((await row(r.id)).technicianId).toBe(people.head.id);

      // The clock takes the same way.
      const timed = await newRequest("Head is a contact, by the clock");
      await raiseTechnicianEscalation(timed.id, "Stuck", none, actorOf(people.tech));
      expect((await db.$transaction((tx) => escalateOnTime(tx, timed.id, "Overdue")))?.id).toBe(people.head.id);
      expect((await row(timed.id)).technicianId).toBe(people.head.id);
    } finally {
      await saveSetting("portal", { ...(await getSetting("portal")), escalationUserIds: [] });
    }
  });

  it("carries a picture pasted into a message, and the other files", async () => {
    const r = await newRequest("Pictures");
    const file = (fileName: string, mimeType: string) => db.attachment.create({ data: { requestId: r.id, fileName, mimeType, size: 100, storageKey: `int447/${r.id}/${fileName}` } });
    const picture = await file("pasted-picture-1.png", "image/png");
    await file("log.txt", "text/plain");
    await db.request.update({ where: { id: r.id }, data: { descriptionHtml: `<p>See <strong>this</strong>:</p><img data-attachment="${picture.id}" alt="screen">` } });
    await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
    const [mail] = await mails(r.id);
    expect(mail.htmlBody).toContain(`<img src="cid:picture.${picture.id}"`);
    expect(mail.htmlBody).toContain("Files: log.txt");
    expect((mail.attachments as { fileName: string; cid?: string }[]).map((a) => [a.fileName, a.cid ?? null])).toEqual([["pasted-picture-1.png", `picture.${picture.id}`], ["log.txt", null]]);
  });

  it("from a technician too, needs a reason, and does not go back down in a circle", async () => {
    const r = await newRequest("Circle", "ring1");
    const to = await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.ring1));
    expect(to.manager?.id).toBe(people.ring2.id);
    expect((await row(r.id)).technicianId).toBe(people.ring2.id);
    // They escalated it themselves: no notice that it moved.
    expect(await db.notification.count({ where: { userId: people.ring1.id, entityId: r.id } })).toBe(0);
    await expect(passEscalationUp(r.id, " ", actorOf(people.ring2))).rejects.toThrow(/Say why/);
    await expect(passEscalationUp(r.id, "Back", actorOf(people.ring2))).rejects.toThrow(/no manager above/);
    const plain = await newRequest("Not escalated");
    await expect(passEscalationUp(plain.id, "Up", actorOf(people.tech))).rejects.toThrow(/no open escalation/);
  });

  it("stays with its technician when Setup says so, and still goes up by mail", async () => {
    await saveSetting("portal", { ...(await getSetting("portal")), escalateTransfer: false });
    try {
      const r = await newRequest("No transfer");
      await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
      expect((await passEscalationUp(r.id, "Higher", actorOf(people.tech))).id).toBe(people.head.id);
      expect((await row(r.id)).technicianId).toBe(people.tech.id);
      expect((await mailed(r.id)).sort()).toEqual([`request.escalated_by_technician ${people.head.email}`, `request.escalated_by_technician ${people.lead.email}`]);
    } finally {
      await saveSetting("portal", { ...(await getSetting("portal")), escalateTransfer: true });
    }
  });

  it("tells the manager by the usual mail when the escalation mail is switched off", async () => {
    await db.notificationTemplate.create({ data: { event: "request.escalated_by_technician", enabled: false, subject: "x", body: "x" } });
    try {
      const r = await newRequest("Mail off");
      await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
      expect(await mailed(r.id)).toEqual([`request.assigned.technician ${people.lead.email}`]);
    } finally {
      await db.notificationTemplate.deleteMany({ where: { event: "request.escalated_by_technician" } });
    }
  });

  it("is passed up on the request page by someone who may edit it, not by one who may only view it", async () => {
    const r = await newRequest("By hand");
    await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
    const form = new FormData();
    form.set("reason", "Too big for me");
    jar.token = people.viewer.token;
    expect(await passEscalationAction(r.id, undefined, form)).toEqual({ error: "You cannot edit this request." });
    jar.token = people.lead.token;
    expect(await passEscalationAction(r.id, undefined, form)).toEqual({ ok: true, message: `Escalated to ${people.head.name}.` });
    expect((await row(r.id)).technicianId).toBe(people.head.id);
  });
});

describe("by the clock", () => {
  it("an overdue request goes up one manager per run, and stays put at the top", async () => {
    const sla = await db.sla.create({
      data: {
        name: `${P}SLA`,
        kind: "INCIDENT",
        resolutionMinutes: 60,
        isActive: false,
        escalations: { create: [1, 2, 3].map((level) => ({ kind: "RESOLUTION" as const, level, offsetMinutes: 0, toManager: true })) },
      },
    });
    const r = await newRequest("Overdue");
    await db.request.update({ where: { id: r.id }, data: { slaId: sla.id, resolutionDueAt: new Date(Date.now() - 60_000), slaPausedAt: null } });

    await checkSlaBreaches();
    const first = await row(r.id);
    expect(first.technicianId).toBe(people.lead.id);
    expect(first.resolutionEscalationLevel).toBe(1);
    expect(first.escalationByTechnician).toBe(true);
    expect(first.escalationRaisedById).toBeNull();
    expect(first.escalationReason).toContain("The resolution is overdue");

    await checkSlaBreaches();
    expect((await row(r.id)).technicianId).toBe(people.head.id);
    await checkSlaBreaches();
    const last = await row(r.id);
    expect(last.technicianId).toBe(people.head.id);
    expect(last.resolutionEscalationLevel).toBe(3);
    expect(await mailed(r.id)).toEqual([`request.escalated_by_technician ${people.lead.email}`, `request.escalated_by_technician ${people.head.email}`]);
    expect(await db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: people.requester.email } } })).toBe(0);
  });

  it("leaves a request nobody has as it is", async () => {
    const r = await newRequest("Nobody has it", null);
    expect(await db.$transaction((tx) => escalateOnTime(tx, r.id, "Late"))).toBeNull();
    expect((await row(r.id)).escalationRaisedAt).toBeNull();
  });
});
