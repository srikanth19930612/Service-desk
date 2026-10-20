// Phase 40: unread requests for their technician, and record numbers that cannot fail a query.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { isUnreadFor, markSeenByTechnician } from "@/lib/requests/queries";
import { numberFromSubject } from "@/lib/requests/ref";
import { addComment, createRequest, updateRequest } from "@/lib/requests/service";

const MARK = "@p40.int.test";
const P = "INTP40 ";
type Who = { id: string; name: string; type: "user" };
let tech: Who;
let other: Who;
let requester: Who;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { OR: [{ subject: { startsWith: P } }, { requesterId: { in: users.map((u) => u.id) } }] }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const mk = async (n: string, userType: "TECHNICIAN" | "REQUESTER") => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P40 ${n}`, userType, ...(userType === "TECHNICIAN" ? { roles: { create: { roleId: admin.id } } } : {}) } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  tech = await mk("tech", "TECHNICIAN");
  other = await mk("other", "TECHNICIAN");
  requester = await mk("requester", "REQUESTER");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const load = (id: string) => db.request.findUniqueOrThrow({ where: { id }, select: { technicianId: true, technicianSeenAt: true, lastActivityAt: true, updatedAt: true } });

describe("unread requests", () => {
  it("are the technician's until they open them, and new activity from others makes them unread again", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Printer jam`, description: "x", requesterId: requester.id, technicianId: tech.id }, other);
    expect(isUnreadFor(tech.id, await load(r.id))).toBe(true);
    // Only for the assigned technician.
    expect(isUnreadFor(other.id, await load(r.id))).toBe(false);

    const before = await load(r.id);
    await markSeenByTechnician(r.id);
    const seen = await load(r.id);
    expect(isUnreadFor(tech.id, seen)).toBe(false);
    // Opening the request does not count as updating it.
    expect(seen.updatedAt.getTime()).toBe(before.updatedAt.getTime());

    await new Promise((resolve) => setTimeout(resolve, 5));
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Still jammed." }, requester);
    expect(isUnreadFor(tech.id, await load(r.id))).toBe(true);

    // The technician's own reply and changes leave it read.
    await addComment(r.id, { kind: "REPLY", body: "On my way." }, tech);
    expect(isUnreadFor(tech.id, await load(r.id))).toBe(false);
    await updateRequest(r.id, { subject: `${P}Printer jam, 2nd floor` }, tech);
    expect(isUnreadFor(tech.id, await load(r.id))).toBe(false);
  });
});

describe("record numbers in email subjects", () => {
  it("ignore a number too long to be a request", () => {
    const prefixes = { incidentPrefix: "INC-", servicePrefix: "SR-" };
    expect(numberFromSubject("Re: [INC-42] Printer", prefixes)).toBe(42);
    expect(numberFromSubject("Re: [INC-12345678901] Printer", prefixes)).toBeNull();
  });
});
