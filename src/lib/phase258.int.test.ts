// Phase 258: the reference's Delegate Request Ownership on the real request service: a request
// given to a technician on leave at the date the Delegation settings name moves to unassigned, with
// history; leave entered later moves their open requests created or due inside it; meetings and the
// settings left off change nothing.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addLeaveFor } from "@/lib/leave";
import { createRequest, SYSTEM_ACTOR, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p258.int.test";
const P = "INTP258 ";
const people = { away: "", here: "", meeting: "", requester: "" };
let actor: Actor & { id: string };
let original: Awaited<ReturnType<typeof getSetting<"delegation">>>;
let holiday = "";
let meetingType = "";
const hour = 3_600_000;
const at = (h: number) => new Date(Date.now() + h * hour);

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.technicianUnavailability.deleteMany({ where: { userId: { in: ids } } });
  await db.unavailabilityType.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  original = await getSetting("delegation");
  for (const key of Object.keys(people) as (keyof typeof people)[]) {
    people[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P258 ${key}`, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  }
  actor = { id: people.here, name: "P258 here", type: "user" };
  holiday = (await db.unavailabilityType.create({ data: { name: `${P}Holiday`, isLeave: true } })).id;
  meetingType = (await db.unavailabilityType.create({ data: { name: `${P}Meeting`, isLeave: false } })).id;
  // On leave now and for a day; "meeting" is only in a meeting.
  await db.technicianUnavailability.create({ data: { userId: people.away, startsAt: at(-1), endsAt: at(24), typeId: holiday } });
  await db.technicianUnavailability.create({ data: { userId: people.meeting, startsAt: at(-1), endsAt: at(24), typeId: meetingType } });
});

afterAll(async () => {
  await saveSetting("delegation", original);
  await cleanup();
  await db.$disconnect();
});

const set = (over: Partial<typeof original>) => saveSetting("delegation", { ...original, enabled: true, ...over });
const raise = (subject: string, technicianId?: string) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: people.requester, ...(technicianId ? { technicianId } : {}) }, actor);
const techOf = async (id: string) => (await db.request.findUniqueOrThrow({ where: { id }, select: { technicianId: true } })).technicianId;
const moved = (id: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: id, action: "request.delegated" } });

describe("request ownership on leave", () => {
  it("changes nothing by default, nor with delegation off", async () => {
    await set({ requestOwnership: "none" });
    expect(await techOf((await raise("default", people.away)).id)).toBe(people.away);
    await set({ enabled: false, requestOwnership: "unassign", requestBasedOn: "created" });
    expect(await techOf((await raise("off", people.away)).id)).toBe(people.away);
  });

  it("moves a request created while its technician is on leave, with history; a meeting is not leave", async () => {
    await set({ requestOwnership: "unassign", requestBasedOn: "created" });
    const r = await raise("created", people.away);
    expect(await techOf(r.id)).toBeNull();
    const history = await moved(r.id);
    expect(history).toHaveLength(1);
    expect(JSON.stringify(history[0].changes)).toContain("P258 away is on leave at the request's created date");
    expect(await techOf((await raise("meeting", people.meeting)).id)).toBe(people.meeting);
    expect(await techOf((await raise("here", people.here)).id)).toBe(people.here);
  });

  it("moves a request given to someone on leave at assignment time; unassigning never checks", async () => {
    await set({ requestOwnership: "unassign", requestBasedOn: "assignment" });
    const r = await raise("assign");
    await updateRequest(r.id, { technicianId: people.away }, actor);
    expect(await techOf(r.id)).toBeNull();
    expect(await moved(r.id)).toHaveLength(1);
    await updateRequest(r.id, { technicianId: people.here }, actor);
    expect(await techOf(r.id)).toBe(people.here);
    await updateRequest(r.id, { technicianId: null }, actor);
    expect(await moved(r.id)).toHaveLength(1);
  });

  it("moves a request due while its technician is on leave; one due after, or with no due date, stays", async () => {
    await set({ requestOwnership: "unassign", requestBasedOn: "due" });
    const inLeave = await raise("due in leave");
    await db.request.update({ where: { id: inLeave.id }, data: { resolutionDueAt: at(5) } });
    await updateRequest(inLeave.id, { technicianId: people.away }, actor);
    expect(await techOf(inLeave.id)).toBeNull();
    const after = await raise("due after leave");
    await db.request.update({ where: { id: after.id }, data: { resolutionDueAt: at(48) } });
    await updateRequest(after.id, { technicianId: people.away }, actor);
    expect(await techOf(after.id)).toBe(people.away);
    const undated = await raise("no due date");
    await db.request.update({ where: { id: undated.id }, data: { resolutionDueAt: null } });
    await updateRequest(undated.id, { technicianId: people.away }, actor);
    expect(await techOf(undated.id)).toBe(people.away);
  });

  it("moves open requests due inside leave entered later, not completed ones or those due outside it", async () => {
    await set({ requestOwnership: "unassign", requestBasedOn: "due" });
    const due = await raise("sweep due", people.here);
    const outside = await raise("sweep outside", people.here);
    const done = await raise("sweep done", people.here);
    await db.request.update({ where: { id: due.id }, data: { resolutionDueAt: at(60) } });
    await db.request.update({ where: { id: outside.id }, data: { resolutionDueAt: at(200) } });
    const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
    await db.request.update({ where: { id: done.id }, data: { resolutionDueAt: at(60), statusId: closed.id } });
    await addLeaveFor(people.here, { startsAt: at(48), endsAt: at(96), typeId: holiday, reason: null }, people.here);
    expect(await techOf(due.id)).toBeNull();
    expect(await moved(due.id)).toHaveLength(1);
    expect(await techOf(outside.id)).toBe(people.here);
    expect(await techOf(done.id)).toBe(people.here);
    // A meeting entered later moves nothing.
    const kept = await raise("sweep meeting", people.meeting);
    await db.request.update({ where: { id: kept.id }, data: { resolutionDueAt: at(60) } });
    await addLeaveFor(people.meeting, { startsAt: at(48), endsAt: at(96), typeId: meetingType, reason: null }, people.meeting);
    expect(await techOf(kept.id)).toBe(people.meeting);
  });

  it("moves requests created inside leave entered for the past, by the system", async () => {
    await set({ requestOwnership: "unassign", requestBasedOn: "created" });
    const r = await raise("created then leave", people.meeting);
    await addLeaveFor(people.meeting, { startsAt: at(-2), endsAt: at(1), typeId: null, reason: null }, people.meeting);
    expect(await techOf(r.id)).toBeNull();
    const [entry] = await moved(r.id);
    expect(entry.actorId).toBe(SYSTEM_ACTOR.id);
  });
});
