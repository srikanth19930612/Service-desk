// Phase 259: the reference's user-specific delegation for requests on the real request service: a
// backup technician takes a technician's requests over its period, whatever the global choice;
// one hop only; a backup who cannot act falls back to the global choice; setting one hands over
// the open requests inside its period, and leave entered later does too.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addLeaveFor } from "@/lib/leave";
import { addRequestBackup, endRequestBackup } from "@/lib/requests/request-backup";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p259.int.test";
const P = "INTP259 ";
const people = { away: "", backup: "", second: "", other: "", here: "", requester: "" };
let actor: Actor & { id: string };
let original: Awaited<ReturnType<typeof getSetting<"delegation">>>;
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
  await db.requestDelegation.deleteMany({ where: { OR: [{ technicianId: { in: ids } }, { backupId: { in: ids } }] } });
  await db.technicianUnavailability.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  original = await getSetting("delegation");
  for (const key of Object.keys(people) as (keyof typeof people)[]) {
    people[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P259 ${key}`, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  }
  actor = { id: people.here, name: "P259 here", type: "user" };
  await saveSetting("delegation", { ...original, enabled: true, technicians: true, requestOwnership: "none", requestBasedOn: "created" });
  // "away" has a backup for the next day; "backup" is themself on leave and has their own backup (one hop).
  await addRequestBackup(people.away, { backupId: people.backup, startsAt: at(-1), endsAt: at(24), reason: null }, people.here, true);
  await db.technicianUnavailability.create({ data: { userId: people.backup, startsAt: at(-1), endsAt: at(24) } });
  await db.requestDelegation.create({ data: { technicianId: people.backup, backupId: people.second, startsAt: at(-1), endsAt: at(24) } });
});

afterAll(async () => {
  await saveSetting("delegation", original);
  await cleanup();
  await db.$disconnect();
});

const set = (over: Partial<typeof original>) => saveSetting("delegation", { ...original, enabled: true, technicians: true, ...over });
const raise = (subject: string, technicianId?: string) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: people.requester, ...(technicianId ? { technicianId } : {}) }, actor);
const techOf = async (id: string) => (await db.request.findUniqueOrThrow({ where: { id }, select: { technicianId: true } })).technicianId;
const moved = (id: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: id, action: "request.delegated" } });

describe("backup technicians", () => {
  it("take a request even when the global choice is to take no action, with history; one hop only", async () => {
    await set({ requestOwnership: "none", requestBasedOn: "created" });
    const r = await raise("to backup", people.away);
    // The backup gets it, though they are on leave and have a backup of their own.
    expect(await techOf(r.id)).toBe(people.backup);
    const [entry] = await moved(r.id);
    expect(JSON.stringify(entry.changes)).toContain("P259 away is away at the request's created date");
    expect(JSON.stringify(entry.changes)).toContain("given to their backup, P259 backup.");
    // Given later, at assignment time, the same.
    await set({ requestOwnership: "none", requestBasedOn: "assignment" });
    const later = await raise("given later");
    await updateRequest(later.id, { technicianId: people.away }, actor);
    expect(await techOf(later.id)).toBe(people.backup);
  });

  it("win over moving to unassigned, and fall back to it when the backup cannot act", async () => {
    await set({ requestOwnership: "unassign", requestBasedOn: "created" });
    await db.technicianUnavailability.create({ data: { userId: people.away, startsAt: at(-1), endsAt: at(24) } });
    expect(await techOf((await raise("backup wins", people.away)).id)).toBe(people.backup);
    await db.user.update({ where: { id: people.backup }, data: { loginEnabled: false } });
    try {
      expect(await techOf((await raise("backup locked out", people.away)).id)).toBeNull();
    } finally {
      await db.user.update({ where: { id: people.backup }, data: { loginEnabled: true } });
      await db.technicianUnavailability.deleteMany({ where: { userId: people.away } });
    }
  });

  it("hand over the open requests inside the period when set, and leave entered later too", async () => {
    await set({ requestOwnership: "none", requestBasedOn: "due" });
    const due = await raise("due inside", people.other);
    const outside = await raise("due outside", people.other);
    await db.request.update({ where: { id: due.id }, data: { resolutionDueAt: at(60) } });
    await db.request.update({ where: { id: outside.id }, data: { resolutionDueAt: at(200) } });
    const { moved: count } = await addRequestBackup(people.other, { backupId: people.here, startsAt: at(48), endsAt: at(96), reason: null }, people.other, false);
    expect(count).toBe(1);
    expect(await techOf(due.id)).toBe(people.here);
    expect(await techOf(outside.id)).toBe(people.other);
    // Leave entered later, inside a backup's period, hands over to the backup.
    const leaveDue = await raise("leave inside backup", people.other);
    await db.request.update({ where: { id: leaveDue.id }, data: { resolutionDueAt: at(70) } });
    await addLeaveFor(people.other, { startsAt: at(65), endsAt: at(80), typeId: null, reason: null }, people.other);
    expect(await techOf(leaveDue.id)).toBe(people.here);
  });

  it("are refused to technicians when not allowed, an administrator still sets them; off applies nothing; ending works", async () => {
    await set({ technicians: false, requestOwnership: "none", requestBasedOn: "created" });
    await expect(addRequestBackup(people.here, { backupId: people.other, startsAt: at(300), endsAt: at(310), reason: null }, people.here, false)).rejects.toThrow("Technicians cannot set up delegation.");
    const byAdmin = await addRequestBackup(people.here, { backupId: people.other, startsAt: at(300), endsAt: at(310), reason: null }, people.away, true);
    expect(byAdmin.row.backupId).toBe(people.other);
    await saveSetting("delegation", { ...original, enabled: false });
    expect(await techOf((await raise("off", people.away)).id)).toBe(people.away);
    await expect(addRequestBackup(people.here, { backupId: people.other, startsAt: at(400), endsAt: at(410), reason: null }, people.here, true)).rejects.toThrow("Delegation is turned off.");
    await endRequestBackup(byAdmin.row.id, people.here, people.here);
    expect(await db.requestDelegation.count({ where: { id: byAdmin.row.id } })).toBe(0);
  });
});
