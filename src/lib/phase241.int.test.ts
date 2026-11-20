// Phase 241: a request conversation's day pills on real messages: the notes stored on a request, read
// back as the Conversations tab reads them, fall under each reader's own days (their time zone from
// their user record), and newest first keeps the latest day on top.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { byDay } from "@/lib/requests/conversation-days";
import { inConversationOrder } from "@/lib/requests/conversation-order";
import { addComment, createRequest } from "@/lib/requests/service";
import { zoneOf } from "@/lib/time";

const MARK = "@p241.int.test";
const P = "INTP241 ";
// Wednesday 18 November 2026: 11:30 in India, 01:00 in New York.
const NOW = new Date("2026-11-18T06:00:00Z");
const NOTES = [
  // 23:50 on the 17th in India; 13:20 on the 17th in New York.
  { body: "P241 late on Tuesday", at: new Date("2026-11-17T18:20:00Z") },
  // 00:10 on the 18th in India; still the 17th (13:40) in New York.
  { body: "P241 just after midnight", at: new Date("2026-11-17T18:40:00Z") },
  // 10:30 on the 18th in India; midnight on the 18th in New York.
  { body: "P241 Wednesday morning", at: new Date("2026-11-18T05:00:00Z") },
];
let requestId = "";
let indiaId = "";
let newYorkId = "";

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
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const india = await db.user.create({ data: { email: `india${MARK}`, name: "P241 India", userType: "TECHNICIAN", timeZone: "Asia/Kolkata", roles: { create: { roleId: admin.id } } } });
  indiaId = india.id;
  newYorkId = (await db.user.create({ data: { email: `ny${MARK}`, name: "P241 New York", userType: "TECHNICIAN", timeZone: "America/New_York" } })).id;
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P241 Requester", userType: "REQUESTER" } });
  const actor = { id: india.id, name: india.name, type: "user" as const };
  requestId = (await createRequest({ kind: "INCIDENT", subject: `${P}projector`, requesterId: requester.id }, actor)).id;
  for (const n of NOTES) {
    await addComment(requestId, { kind: "NOTE", body: n.body }, actor);
    await db.requestComment.updateMany({ where: { requestId, body: n.body }, data: { createdAt: n.at } });
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The request's notes as the Conversations tab loads them, cut into days for one reader. */
async function daysFor(userId: string, order: "oldest" | "newest") {
  const reader = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { timeZone: true } });
  const notes = await db.requestComment.findMany({ where: { requestId, kind: { in: ["NOTE"] } }, orderBy: { createdAt: "asc" }, select: { body: true, createdAt: true } });
  const timeline = inConversationOrder(
    notes.map((n) => ({ at: n.createdAt, body: n.body })),
    order,
  );
  return byDay(timeline, zoneOf(reader), NOW).map((d) => [d.label, d.items.map((x) => x.body)]);
}

describe("a request conversation's days", () => {
  it("keeps each stored moment as written", async () => {
    const notes = await db.requestComment.findMany({ where: { requestId }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
    expect(notes.map((n) => n.createdAt.toISOString())).toEqual(NOTES.map((n) => n.at.toISOString()));
  });

  it("puts the notes under the reader's own days, from the time zone on their user record", async () => {
    expect(await daysFor(indiaId, "oldest")).toEqual([
      ["Yesterday", ["P241 late on Tuesday"]],
      ["Today", ["P241 just after midnight", "P241 Wednesday morning"]],
    ]);
    expect(await daysFor(newYorkId, "oldest")).toEqual([
      ["Yesterday", ["P241 late on Tuesday", "P241 just after midnight"]],
      ["Today", ["P241 Wednesday morning"]],
    ]);
  });

  it("keeps the latest day on top newest first", async () => {
    expect(await daysFor(indiaId, "newest")).toEqual([
      ["Today", ["P241 Wednesday morning", "P241 just after midnight"]],
      ["Yesterday", ["P241 late on Tuesday"]],
    ]);
  });
});
