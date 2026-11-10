// Phase 151: the reference's Activities queue. The views take the requests a technician works on
// and the tasks they own (or their groups'), within the time they were created, each kind kept to
// what the person may see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TaskStatus } from "@/generated/prisma/client";
import { createdRange, type ActivityView, type Showing } from "@/lib/activity-queue";
import { loadQueue } from "@/lib/activity-queue-data";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { DateTime } from "luxon";

const MARK = "@p151.int.test";
const P = "INTP151 ";
const ids: Record<string, string> = {};
let groupId = "";
let otherGroupId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.activity.deleteMany({ where: { title: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const now = new Date();
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

beforeAll(async () => {
  await cleanup();
  for (const key of ["me", "mate", "requester"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P151 ${key}`, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Network`, members: { create: [{ userId: ids.me }, { userId: ids.mate }] } } })).id;
  otherGroupId = (await db.technicianGroup.create({ data: { name: `${P}Desktop` } })).id;
  const open = (await db.status.findFirstOrThrow({ where: { systemKey: "open" } })).id;
  const closed = (await db.status.findFirstOrThrow({ where: { systemKey: "closed" } })).id;
  const high = await db.priority.findFirst({ where: { isActive: true }, orderBy: { sortOrder: "desc" } });
  const request = async (subject: string, data: { technician?: string; group?: string; closed?: boolean; created?: Date; createdBy?: string }) => {
    const last = await db.request.aggregate({ _max: { number: true } });
    await db.request.create({
      data: {
        number: (last._max.number ?? 0) + 1,
        kind: "INCIDENT",
        subject: `${P}${subject}`,
        requesterId: ids.requester,
        createdById: data.createdBy ? ids[data.createdBy] : null,
        technicianId: data.technician ? ids[data.technician] : null,
        groupId: data.group ?? null,
        statusId: data.closed ? closed : open,
        priorityId: high?.id,
        createdAt: data.created ?? daysAgo(1),
      },
    });
  };
  await request("Mine open", { technician: "me", group: groupId, createdBy: "mate" });
  await request("Mine closed", { technician: "me", closed: true });
  await request("Mine long ago", { technician: "me", created: daysAgo(60) });
  await request("Mate's in my group", { technician: "mate", group: groupId });
  await request("Nobody's in my group", { group: groupId });
  await request("Nobody's elsewhere", { group: otherGroupId });
  const activity = (title: string, status: TaskStatus, owner: string | null, group: string | null, createdBy: string | null) =>
    db.activity.create({ data: { title: `${P}${title}`, status, ownerId: owner ? ids[owner] : null, groupId: group, createdById: createdBy ? ids[createdBy] : null, dueAt: daysAgo(-2) } });
  await activity("Renew the certificate", "OPEN", "me", null, null);
  await activity("Rotate the backups", "COMPLETED", "me", null, "mate");
  await activity("Patch the switches", "IN_PROGRESS", null, groupId, "mate");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tech = (key: string, scope: Grant["scope"], groups: string[]): CurrentUser => ({
  id: ids[key],
  email: `${key}${MARK}`,
  name: `P151 ${key}`,
  userType: "TECHNICIAN",
  siteId: null,
  grants: [{ module: "requests", action: "view", scope }],
  groupIds: groups,
  siteIds: [],
});

async function titles(user: CurrentUser, view: ActivityView, showing: Showing = "all") {
  const range = createdRange("last_30_days", DateTime.now(), 7);
  const { items } = await loadQueue(user, { view, showing, ...range });
  return items.filter((i) => i.title.startsWith(P)).map((i) => i.title.slice(P.length)).sort();
}

describe("the Activities queue", () => {
  it("shows my pending requests and tasks, or all of mine", async () => {
    const me = tech("me", "GROUP", [groupId]);
    expect(await titles(me, "mine")).toEqual(["Mine open", "Renew the certificate"]);
    expect(await titles(me, "mine-all")).toEqual(["Mine closed", "Mine open", "Renew the certificate", "Rotate the backups"]);
    expect(await titles(me, "mine-all", "requests")).toEqual(["Mine closed", "Mine open"]);
    expect(await titles(me, "mine-all", "tasks")).toEqual(["Renew the certificate", "Rotate the backups"]);
  });

  it("shows my groups' pending work, or mine with my groups' unassigned work", async () => {
    const me = tech("me", "GROUP", [groupId]);
    expect(await titles(me, "group")).toEqual(["Mate's in my group", "Mine open", "Nobody's in my group", "Patch the switches"]);
    expect(await titles(me, "mine-unassigned")).toEqual(["Mine open", "Nobody's in my group", "Patch the switches", "Renew the certificate"]);
    // Without a group there is no group work.
    expect(await titles(tech("me", "GROUP", []), "group")).toEqual([]);
  });

  it("keeps requests to the person's own scope", async () => {
    // Seeing only their own requests, the group's other requests are left out; tasks stay.
    expect(await titles(tech("me", "OWN", [groupId]), "group")).toEqual(["Mine open", "Patch the switches"]);
  });

  it("names the creator and files a completed task under Closed", async () => {
    const range = createdRange("last_30_days", DateTime.now(), 7);
    const { items, statuses } = await loadQueue(tech("me", "GROUP", [groupId]), { view: "mine-all", showing: "all", ...range });
    const by = (t: string) => items.find((i) => i.title === `${P}${t}`)!;
    expect([by("Mine open").createdBy, by("Mine closed").createdBy, by("Renew the certificate").createdBy, by("Rotate the backups").createdBy]).toEqual(["P151 mate", "P151 requester", "System", "P151 mate"]);
    expect([by("Rotate the backups").status, by("Rotate the backups").statusLabel, by("Rotate the backups").done]).toEqual(["Closed", "Completed", true]);
    expect([by("Mine open").module, by("Mine open").cardLabel.startsWith("Incident Request ID: "), by("Renew the certificate").cardLabel]).toEqual(["Request", true, "General Task"]);
    expect(statuses.map((s) => s.name)).toEqual(expect.arrayContaining(["Open", "Closed", "In Progress", "On Hold", "Canceled"]));
  });
});
