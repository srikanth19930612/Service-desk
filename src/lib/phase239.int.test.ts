// Phase 239: a request's Auto notifications on real mail: the rules' mails keep which rule sent them,
// the conversation's list takes them (Request received) but not the reply's own mail nor mail sent
// by hand, and a survey's personal link is never shown.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/mail/outbox";
import { requestAutoNotifications } from "@/lib/requests/auto-notifications-data";
import { addComment, createRequest } from "@/lib/requests/service";

const MARK = "@p239.int.test";
const P = "INTP239 ";
const RULES = ["request.created.requester", "request.reply.requester"];
let requestId = "";
let requesterEmail = "";
let saved: { event: string; enabled: boolean }[] = [];

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  // The two rules this test reads are switched on for it (they are by default), and put back after.
  saved = await db.notificationTemplate.findMany({ where: { event: { in: RULES } }, select: { event: true, enabled: true } });
  await db.notificationTemplate.updateMany({ where: { event: { in: RULES } }, data: { enabled: true } });
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P239 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P239 Requester", userType: "REQUESTER" } });
  requesterEmail = requester.email;
  const actor = { id: t.id, name: t.name, type: "user" as const };
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}printer`, requesterId: requester.id }, actor)).id;
  await addComment(requestId, { kind: "REPLY", body: "E2E we are on it" }, actor);
  // Mail sent by hand (as Forward does): no rule.
  await enqueueEmail({ to: ["someone@p239.int.test"], subject: "Forwarded by hand", text: "A forward.", entityType: "Request", entityId: requestId });
  // A survey's mail, with its personal link.
  await enqueueEmail({ to: [requesterEmail], subject: "How did we do?", text: "Rate us: http://localhost:3000/survey/AbCdEf123_-x", entityType: "Request", entityId: requestId, notificationEvent: "survey.requester" });
});

afterAll(async () => {
  for (const s of saved) await db.notificationTemplate.update({ where: { event: s.event }, data: { enabled: s.enabled } });
  await cleanup();
  await db.$disconnect();
});

describe("a request's Auto notifications", () => {
  it("records which rule sent each mail, and none for mail sent by hand", async () => {
    const mails = await db.emailMessage.findMany({ where: { entityType: "Request", entityId: requestId }, select: { notificationEvent: true, subject: true } });
    const events = mails.map((m) => m.notificationEvent);
    expect(events).toContain("request.created.requester");
    expect(events).toContain("request.reply.requester");
    expect(mails.find((m) => m.subject === "Forwarded by hand")?.notificationEvent).toBeNull();
  });

  it("lists the rules' notifications, not the reply's own mail nor mail sent by hand", async () => {
    const autos = await requestAutoNotifications(requestId);
    const received = autos.find((a) => a.event === "request.created.requester");
    expect(received).toMatchObject({ label: "Request received", to: [requesterEmail] });
    expect(received!.subject).toContain("We received your request");
    expect(autos.some((a) => a.event === "request.reply.requester")).toBe(false);
    expect(autos.some((a) => a.subject === "Forwarded by hand")).toBe(false);
    // Oldest first.
    expect(autos.map((a) => a.at.getTime())).toEqual([...autos.map((a) => a.at.getTime())].sort((x, y) => x - y));
  });

  it("never shows a survey's personal link", async () => {
    const survey = (await requestAutoNotifications(requestId)).find((a) => a.event === "survey.requester");
    expect(survey!.body).toBe("Rate us: (the requester's own survey link, not shown)");
    expect(survey!.body).not.toContain("AbCdEf123");
  });
});
