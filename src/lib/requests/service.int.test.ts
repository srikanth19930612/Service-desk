import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addComment, createRequest, RequestError, updateRequest, type Actor } from "./service";

const MARK = "@int.test";
let requesterId: string;
let techId: string;
let groupId: string;
let actor: Actor;
const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.technicianGroup.deleteMany({ where: { name: "INT group" } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "Int Requester" } });
  const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "Int Tech", userType: "TECHNICIAN" } });
  const group = await db.technicianGroup.create({ data: { name: "INT group", members: { create: { userId: tech.id } } } });
  requesterId = requester.id;
  techId = tech.id;
  groupId = group.id;
  actor = { id: tech.id, name: tech.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("createRequest", () => {
  it("numbers requests, applies defaults and SLA, and queues the acknowledgement", async () => {
    const high = await db.priority.findUniqueOrThrow({ where: { name: "High" } });
    const r1 = await createRequest({ kind: "INCIDENT", subject: "Laptop will not boot", requesterId, priorityId: high.id }, actor, { source: "console" });
    const r2 = await createRequest({ kind: "INCIDENT", subject: "Second", requesterId }, actor);
    expect(r2.number).toBe(r1.number + 1);
    expect(r1.status.name).toBe("Open");
    expect(r1.slaId).not.toBeNull();
    expect(r1.resolutionDueAt).not.toBeNull();
    const mails = await db.emailMessage.findMany({ where: { entityId: r1.id } });
    expect(mails.some((m) => m.toAddresses.includes(`req${MARK}`) && m.messageId?.startsWith("<msg.") && m.references?.includes(`<request.${r1.id}@`))).toBe(true);
    const history = await db.auditLog.findMany({ where: { entityType: "Request", entityId: r1.id } });
    expect(history.map((h) => h.action)).toContain("request.created");
  });

  it("derives priority from the impact x urgency matrix", async () => {
    const impact = await db.impact.findUniqueOrThrow({ where: { name: "Organization" } });
    const urgency = await db.urgency.findUniqueOrThrow({ where: { name: "Urgent" } });
    const cell = await db.priorityMatrix.findUniqueOrThrow({ where: { impactId_urgencyId: { impactId: impact.id, urgencyId: urgency.id } } });
    const r = await createRequest({ kind: "INCIDENT", subject: "Everything down", requesterId, impactId: impact.id, urgencyId: urgency.id }, actor);
    expect(r.priorityId).toBe(cell.priorityId);
  });

  it("rejects an item that does not belong to the sub category", async () => {
    const [cat, otherItem] = await Promise.all([
      db.category.findUniqueOrThrow({ where: { name: "Hardware" }, include: { subCategories: true } }),
      db.item.findFirstOrThrow({ where: { subCategory: { category: { name: "Network" } } } }),
    ]);
    await expect(
      createRequest({ kind: "INCIDENT", subject: "Bad chain", requesterId, categoryId: cat.id, subCategoryId: cat.subCategories[0].id, itemId: otherItem.id }, actor),
    ).rejects.toBeInstanceOf(RequestError);
  });
});

describe("updateRequest", () => {
  it("pauses the SLA on hold and resumes it", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "Pause me", requesterId }, actor);
    const held = await updateRequest(r.id, { statusId: await statusId("on_hold") }, actor);
    expect(held.slaPausedAt).not.toBeNull();
    expect(held.slaRemainingMinutes).not.toBeNull();
    const resumed = await updateRequest(r.id, { statusId: await statusId("open") }, actor);
    expect(resumed.slaPausedAt).toBeNull();
    expect(resumed.resolutionDueAt).not.toBeNull();
  });

  it("enforces closure rules and records history", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "Close me", requesterId }, actor);
    await expect(updateRequest(r.id, { statusId: await statusId("resolved") }, actor)).rejects.toMatchObject({
      fieldErrors: { resolution: expect.any(Array) },
    });
    const done = await updateRequest(r.id, { statusId: await statusId("resolved"), resolution: "Replaced the disk." }, actor);
    expect(done.resolvedAt).not.toBeNull();
    const history = await db.auditLog.findMany({ where: { entityType: "Request", entityId: r.id, action: "request.updated" } });
    const changes = history.flatMap((h) => (h.changes as { changes: { field: string; to: string }[] }).changes);
    expect(changes).toContainEqual(expect.objectContaining({ field: "statusId", to: "Resolved" }));
  });

  it("notifies a newly assigned technician", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "Assign me", requesterId, groupId }, { id: null, name: "System", type: "system" });
    await updateRequest(r.id, { technicianId: techId }, { id: null, name: "Dispatcher", type: "system" });
    const mails = await db.emailMessage.findMany({ where: { entityId: r.id } });
    expect(mails.some((m) => m.toAddresses.includes(`tech${MARK}`) && m.subject.includes("Assigned to you"))).toBe(true);
  });
});

describe("addComment", () => {
  it("a reply sets the first response time and emails the requester", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "Reply to me", requesterId }, actor);
    await addComment(r.id, { kind: "REPLY", body: "Please restart and try again." }, actor);
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(after.firstRespondedAt).not.toBeNull();
    const mails = await db.emailMessage.findMany({ where: { entityId: r.id, subject: { startsWith: "Re:" } } });
    expect(mails).toHaveLength(1);
  });

  it("a requester message reopens a recently resolved request", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: "Reopen me", requesterId }, actor);
    await updateRequest(r.id, { statusId: await statusId("resolved"), resolution: "Done" }, actor);
    await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Still broken" }, { id: requesterId, name: "Int Requester", type: "user" });
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } });
    expect(after.status.systemKey).toBe("open");
    expect(after.resolvedAt).toBeNull();
  });
});
