import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { addDelegation, approverIdsFor, endDelegation } from "@/lib/delegation";
import { addLeaveFor, LeaveFields, removeLeave } from "@/lib/leave";
import { broadcast } from "@/lib/presence";
import { recentFor, trackView } from "@/lib/recent";
import { decideApproval, submitForApproval } from "@/lib/requests/service-extras";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p18.int.test";
const P = "INTP18 ";
type Who = Actor & { id: string };
let boss: Who;
let cover: Who;
let tech: Who;
let requesterId: string;

const viewer = (id: string, grants: CurrentUser["grants"]): CurrentUser => ({ id, email: `x${MARK}`, name: "x", userType: "TECHNICIAN", siteId: null, groupIds: [], siteIds: [], grants });
const hours = (h: number) => new Date(Date.now() + h * 3_600_000);

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.unavailabilityType.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (k: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => {
    const u = await db.user.create({ data: { email: `${k}${MARK}`, name: `P18 ${k}`, userType } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  [boss, cover, tech] = await Promise.all([mk("boss"), mk("cover"), mk("tech")]);
  requesterId = (await mk("req", "REQUESTER")).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("approval delegation", () => {
  it("lets the delegate decide on the approver's behalf while it runs, and tells them", async () => {
    await expect(addDelegation(boss.id, { delegateId: boss.id, startsAt: hours(-1), endsAt: hours(5), reason: null })).rejects.toThrow(/highlighted/);
    const d = await addDelegation(boss.id, { delegateId: cover.id, startsAt: hours(-1), endsAt: hours(5), reason: "Away" });
    await expect(addDelegation(boss.id, { delegateId: tech.id, startsAt: hours(1), endsAt: hours(2), reason: null })).rejects.toThrow(/already delegate/);
    expect(await approverIdsFor(db, cover.id)).toEqual([cover.id, boss.id]);
    // Chains do not pass on.
    await addDelegation(cover.id, { delegateId: tech.id, startsAt: hours(-1), endsAt: hours(5), reason: null });
    expect(await approverIdsFor(db, tech.id)).toEqual([tech.id, cover.id]);

    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}laptop`, requesterId }, tech);
    await submitForApproval(r.id, [[boss.id]], tech);
    const mails = await db.emailMessage.findMany({ where: { entityId: r.id }, select: { toAddresses: true } });
    expect(mails.some((m) => m.toAddresses.includes(`cover${MARK}`))).toBe(true);

    const approval = await db.approval.findFirstOrThrow({ where: { stage: { requestId: r.id } } });
    await expect(decideApproval(approval.id, "APPROVED", null, tech)).rejects.toThrow(/someone else/);
    await decideApproval(approval.id, "APPROVED", "Fine", cover);
    const entry = await db.auditLog.findFirstOrThrow({ where: { entityId: r.id, action: "approval.approved" } });
    expect(entry.actorId).toBe(cover.id);
    expect(entry.changes).toMatchObject({ onBehalfOf: "P18 boss" });

    await endDelegation(boss.id, d.id);
    expect(await approverIdsFor(db, cover.id)).toEqual([cover.id]);
    await expect(endDelegation(cover.id, d.id)).rejects.toThrow(/not yours/);
  });
});

describe("technician leave", () => {
  it("technicians add and remove only their own, with an active type", async () => {
    const type = await db.unavailabilityType.create({ data: { name: `${P}Training` } });
    const off = await db.unavailabilityType.create({ data: { name: `${P}Old`, isActive: false } });
    const input = LeaveFields.parse({ startsAt: "2030-01-10T09:00", endsAt: "2030-01-12T18:00", typeId: type.id, reason: "Course" });
    expect(LeaveFields.safeParse({ startsAt: "2030-01-12T09:00", endsAt: "2030-01-10T09:00" }).success).toBe(false);
    await expect(addLeaveFor(tech.id, { ...input, typeId: off.id }, tech.id)).rejects.toThrow(/active type/);
    await expect(addLeaveFor(requesterId, input, tech.id)).rejects.toThrow(/active technician/);
    const row = await addLeaveFor(tech.id, input, tech.id);
    expect(row).toMatchObject({ typeId: type.id, createdById: tech.id });
    await expect(removeLeave(row.id, cover.id, cover.id)).rejects.toThrow(/not yours/);
    await removeLeave(row.id, tech.id, tech.id);
    expect(await db.technicianUnavailability.count({ where: { id: row.id } })).toBe(0);
  });
});

describe("broadcast", () => {
  it("reaches the group's technicians but not the sender", async () => {
    const group = await db.technicianGroup.create({ data: { name: `${P}Desk`, members: { create: [{ userId: tech.id }, { userId: boss.id }] } } });
    await expect(broadcast(boss, { message: " ", groupId: group.id })).rejects.toThrow(/Write a message/);
    expect(await broadcast(boss, { message: "Server maintenance at 6pm", groupId: group.id })).toBe(1);
    const notes = await db.notification.findMany({ where: { entityType: "Broadcast", body: "Server maintenance at 6pm" } });
    expect(notes.map((n) => n.userId)).toEqual([tech.id]);
    expect(notes[0].title).toBe(`Broadcast from P18 boss to ${P}Desk`);
    await db.notification.deleteMany({ where: { id: { in: notes.map((n) => n.id) } } });
  });
});

describe("recent items", () => {
  it("keeps the latest views and drops records the person can no longer see", async () => {
    const mine = await createRequest({ kind: "INCIDENT", subject: `${P}mine`, requesterId, technicianId: tech.id }, tech);
    const other = await createRequest({ kind: "INCIDENT", subject: `${P}other`, requesterId }, boss);
    await trackView(tech.id, "Request", other.id);
    await trackView(tech.id, "Request", mine.id);
    const all = viewer(tech.id, [{ module: "requests", action: "view", scope: "ALL" }]);
    expect((await recentFor(all)).map((e) => e.href)).toEqual([`/requests/${mine.number}`, `/requests/${other.number}`]);
    // With only their own requests in scope, the other one drops out.
    const own = viewer(tech.id, [{ module: "requests", action: "view", scope: "OWN" }]);
    expect((await recentFor(own)).map((e) => e.href)).toEqual([`/requests/${mine.number}`]);
    for (let i = 0; i < 20; i++) await trackView(tech.id, "Asset", `fake-${i}`);
    expect(await db.recentItem.count({ where: { userId: tech.id } })).toBe(15);
  });
});
