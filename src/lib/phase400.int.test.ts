// Phase 400: a technician who cannot resolve a request escalates it from the console request page.
// It goes to their own manager, the Setup escalation contacts and anyone they pick (a picked group in
// place of the Setup one), never to them or the requester. It is internal: the requester gets no mail,
// and the portal's escalation list and history leave it out. It shares the one open slot with
// requester escalations, ends when marked handled or the request is completed, and only technicians
// who may edit the request can raise it. Signed in for real (session cookie) for the console action.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { escalateAction } from "@/app/(console)/requests/[number]/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { closeEscalation, raiseEscalation, raiseTechnicianEscalation } from "@/lib/requests/escalations";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";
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

const MARK = "@p400.int.test";
const P = "INTP400 ";
const VIEW_ROLE = `${P}View requests only`;
const EVENTS = ["request.escalated", "request.escalated_by_technician", "request.escalation_handled.requester"];
type Person = { id: string; name: string; email: string; token: string };
const people: Record<string, Person> = {};
let setupGroupId = "";
let pickedGroupId = "";
let savedPortal: Awaited<ReturnType<typeof getSetting<"portal">>>;
let savedRules: { event: string; enabled: boolean; subject: string; body: string; recipients: unknown }[] = [];

const actorOf = (p: Person): Actor & { id: string } => ({ id: p.id, name: p.name, type: "user" });
const mailedTo = async (requestId: string, event: string) =>
  (await db.emailMessage.findMany({ where: { entityId: requestId, notificationEvent: event }, select: { toAddresses: true } })).flatMap((m) => m.toAddresses).sort();
const history = (requestId: string, action: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId, action }, orderBy: { createdAt: "asc" } });
const status = (key: string) => db.status.findUniqueOrThrow({ where: { systemKey: key } });
const row = (id: string) => db.request.findUniqueOrThrow({ where: { id } });
const newRequest = (subject: string) =>
  createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: people.requester.id, technicianId: people.tech.id }, actorOf(people.tech), { source: "console" });
const none = { userIds: [], groupId: "" };
const escalateForm = (fields: { reason: string; userIds?: string[]; groupId?: string }) => {
  const f = new FormData();
  f.set("reason", fields.reason);
  for (const id of fields.userIds ?? []) f.append("userIds", id);
  f.set("groupId", fields.groupId ?? "");
  return f;
};

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const reqs = (await db.request.findMany({ where: { OR: [{ subject: { startsWith: P } }, { requesterId: { in: uids } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Request", entityId: { in: reqs } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs } } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: uids } }, { entityType: "Request", entityId: { in: reqs } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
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
  const techs: Record<string, string> = { tech: admin, manager: admin, contact: admin, picked: admin, member: admin, viewer: viewOnly };
  for (const key of [...Object.keys(techs), "requester"]) {
    const isTech = key in techs;
    const u = await db.user.create({
      data: { email: `${key}${MARK}`, name: `P400 ${key}`, userType: isTech ? "TECHNICIAN" : "REQUESTER", ...(isTech ? { roles: { create: { roleId: techs[key] } } } : {}) },
    });
    const token = `p400-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3_600_000) } });
    people[key] = { id: u.id, name: u.name, email: u.email, token };
  }
  // The escalating technician reports to the manager.
  await db.user.update({ where: { id: people.tech.id }, data: { reportingToId: people.manager.id } });
  setupGroupId = (await db.technicianGroup.create({ data: { name: `${P}Setup`, members: { create: [{ userId: people.contact.id }] } } })).id;
  pickedGroupId = (await db.technicianGroup.create({ data: { name: `${P}Network`, members: { create: [{ userId: people.member.id }, { userId: people.tech.id }] } } })).id;
  // The technician is a contact too: never sent to themselves.
  await saveSetting("portal", { ...savedPortal, allowEscalate: true, escalateToManager: true, escalationUserIds: [people.contact.id, people.tech.id], escalationGroupId: setupGroupId });
});

afterAll(async () => {
  await saveSetting("portal", savedPortal);
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of savedRules) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

describe("a technician escalates a request", () => {
  it("goes to their manager, the contacts and the technicians they pick, with the group they pick in place of Setup's; never to the requester", async () => {
    const r = await newRequest("Cannot fix the VPN");
    const to = await raiseTechnicianEscalation(r.id, "  Needs a network engineer.  ", { userIds: [people.picked.id, people.manager.id], groupId: pickedGroupId }, actorOf(people.tech));
    expect(to.people.map((p) => p.id)).toEqual([people.manager.id, people.contact.id, people.picked.id]);
    expect(to.group?.id).toBe(pickedGroupId);

    const open = await row(r.id);
    expect(open.escalationByTechnician).toBe(true);
    expect(open.escalationRaisedById).toBe(people.tech.id);
    expect(open.escalationReason).toBe("Needs a network engineer.");
    expect(open.escalationToIds).toEqual([people.manager.id, people.contact.id, people.picked.id]);
    expect(open.escalationToGroupId).toBe(pickedGroupId);

    // Mailed under its own notice; the picked group's member, not the technician who is in it too.
    expect(await mailedTo(r.id, "request.escalated_by_technician")).toEqual([people.manager.email, people.contact.email, people.picked.email, people.member.email].sort());
    expect(await mailedTo(r.id, "request.escalated")).toEqual([]);
    expect(await db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: people.requester.email }, notificationEvent: { in: EVENTS } } })).toBe(0);
    for (const who of ["manager", "contact", "picked", "member"]) {
      expect(await db.notification.count({ where: { userId: people[who].id, entityId: r.id, title: { contains: "Escalated by" } } }), who).toBe(1);
    }
    expect(await db.notification.count({ where: { userId: { in: [people.tech.id, people.requester.id] }, entityId: r.id, title: { contains: "Escalated by" } } })).toBe(0);

    const [entry] = await history(r.id, "request.escalated_by_technician");
    expect(entry.actorId).toBe(people.tech.id);
    expect(entry.changes).toEqual({ reason: "Needs a network engineer.", to: `${people.manager.name}, ${people.contact.name}, ${people.picked.name} and the ${P}Network group` });
    // Internal: not among the requester's escalations (the portal's Escalation tab reads those).
    expect(await history(r.id, "request.escalated")).toHaveLength(0);
  });

  it("uses the Setup group when none is picked, and is refused with nobody to send it to", async () => {
    const r = await newRequest("Setup group");
    const to = await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
    expect(to.group?.id).toBe(setupGroupId);

    await saveSetting("portal", { ...(await getSetting("portal")), escalateToManager: false, escalationUserIds: [], escalationGroupId: "" });
    try {
      const lonely = await newRequest("Nobody");
      await expect(raiseTechnicianEscalation(lonely.id, "Stuck", none, actorOf(people.tech))).rejects.toThrow(/nobody to escalate it to/);
      expect((await row(lonely.id)).escalationRaisedAt).toBeNull();
      // Picking only themselves is still nobody.
      await expect(raiseTechnicianEscalation(lonely.id, "Stuck", { userIds: [people.tech.id], groupId: "" }, actorOf(people.tech))).rejects.toThrow(/nobody/);
      // Picking someone is enough.
      expect((await raiseTechnicianEscalation(lonely.id, "Stuck", { userIds: [people.picked.id], groupId: "" }, actorOf(people.tech))).people.map((p) => p.id)).toEqual([people.picked.id]);
    } finally {
      await saveSetting("portal", { ...(await getSetting("portal")), escalateToManager: true, escalationUserIds: [people.contact.id, people.tech.id], escalationGroupId: setupGroupId });
    }
  });

  it("shares the one open slot with the requester's escalations", async () => {
    const r = await newRequest("One at a time");
    await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
    await expect(raiseEscalation(r.id, "Me too", actorOf(people.requester))).rejects.toThrow(/already escalated/);
    await expect(raiseTechnicianEscalation(r.id, "Again", none, actorOf(people.picked))).rejects.toThrow(/already escalated/);

    const other = await newRequest("Requester first");
    await raiseEscalation(other.id, "Too slow", actorOf(people.requester));
    await expect(raiseTechnicianEscalation(other.id, "Stuck", none, actorOf(people.tech))).rejects.toThrow(/already escalated/);
    expect((await row(other.id)).escalationByTechnician).toBe(false);
  });

  it("is marked handled apart from the requester's, and the requester is never told", async () => {
    // Even with the requester's "handled" mail switched on.
    await db.notificationTemplate.create({ data: { event: "request.escalation_handled.requester", enabled: true, subject: "Handled {{request.ref}}", body: "{{escalation.note}}" } });
    try {
      const r = await newRequest("Handled");
      await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
      await closeEscalation(r.id, "Network team took it.", actorOf(people.manager));
      const cleared = await row(r.id);
      expect(cleared.escalationRaisedAt).toBeNull();
      expect(cleared.escalationByTechnician).toBe(false);
      expect((await history(r.id, "request.technician_escalation_handled"))[0].changes).toEqual({ note: "Network team took it." });
      expect(await history(r.id, "request.escalation_handled")).toHaveLength(0);
      expect(await mailedTo(r.id, "request.escalation_handled.requester")).toEqual([]);

      // The requester's own escalation still tells them, once switched on.
      await raiseEscalation(r.id, "Still slow", actorOf(people.requester));
      await closeEscalation(r.id, "Called you.", actorOf(people.manager));
      expect(await mailedTo(r.id, "request.escalation_handled.requester")).toEqual([people.requester.email]);
      expect(await history(r.id, "request.escalation_handled")).toHaveLength(1);
    } finally {
      await db.notificationTemplate.deleteMany({ where: { event: "request.escalation_handled.requester" } });
    }
  });

  it("ends when the request is completed, recorded apart from the requester's", async () => {
    const r = await newRequest("Completed");
    await raiseTechnicianEscalation(r.id, "Stuck", none, actorOf(people.tech));
    await updateRequest(r.id, { statusId: (await status("resolved")).id, resolution: "Fixed by the network team." }, actorOf(people.tech), { freeMove: true });
    const done = await row(r.id);
    expect(done.escalationRaisedAt).toBeNull();
    expect(done.escalationByTechnician).toBe(false);
    expect((await history(r.id, "request.technician_escalation_handled"))[0].changes).toEqual({ note: "The request was resolved." });
    await expect(raiseTechnicianEscalation(r.id, "Again", none, actorOf(people.tech))).rejects.toThrow(/cannot be escalated now/);
  });
});

describe("the console's Escalate action", () => {
  it("escalates for a technician who may edit the request, with what they picked", async () => {
    const r = await newRequest("Console");
    jar.token = people.tech.token;
    const blank = await escalateAction(r.id, undefined, escalateForm({ reason: "  " }));
    expect(blank?.fieldErrors?.reason).toEqual(["Say why you are escalating it."]);
    const res = await escalateAction(r.id, undefined, escalateForm({ reason: "Out of my depth", userIds: [people.picked.id], groupId: pickedGroupId }));
    expect(res).toEqual({ ok: true, message: `Escalated to ${people.manager.name}, ${people.contact.name}, ${people.picked.name} and the ${P}Network group.` });
    expect((await row(r.id)).escalationByTechnician).toBe(true);
  });

  it("is refused to a technician who may only view the request, and to a requester", async () => {
    const r = await newRequest("Refused");
    jar.token = people.viewer.token;
    expect(await escalateAction(r.id, undefined, escalateForm({ reason: "Me" }))).toEqual({ error: "You cannot edit this request." });
    jar.token = people.requester.token;
    await expect(escalateAction(r.id, undefined, escalateForm({ reason: "Me" }))).rejects.toThrow("REDIRECT:/portal");
    expect((await row(r.id)).escalationRaisedAt).toBeNull();
  });
});
