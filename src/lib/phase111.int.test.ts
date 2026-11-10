// Phase 111: the requester layout's Tasks, Announcements and History tabs read only what a
// requester may see. Notes, time spent, a draft resolution and internal status names stay out
// of the history; private and shared announcements stay off the tab; tasks show no details.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { requesterAnnouncements, requesterHistoryOf, requesterTasks } from "@/lib/portal-request-tabs";
import { addComment, createRequest, updateRequest } from "@/lib/requests/service";

const MARK = "@p111.int.test";
const P = "INTP111 ";
let techId = "";
let requesterId = "";
let requestId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const reqIds = reqs.map((r) => r.id);
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqIds } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqIds } } });
  await db.request.deleteMany({ where: { id: { in: reqIds } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P111 Tech", userType: "TECHNICIAN" } })).id;
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P111 Requester" } })).id;
  const tech = { id: techId, name: "P111 Tech", type: "user" as const };
  const r = await createRequest({ kind: "INCIDENT", subject: "P111 printer", requesterId }, tech, { source: "console" });
  requestId = r.id;
  const onHold = await db.status.findFirstOrThrow({ where: { systemKey: "on_hold" } });
  await updateRequest(requestId, { statusId: onHold.id }, tech, { freeMove: true, quietStatus: true });
  await updateRequest(requestId, { resolution: "Draft: swap the fuser" }, tech);
  await addComment(requestId, { kind: "NOTE", body: "Internal: vendor is slow" }, tech);
  await addComment(requestId, { kind: "REPLY", body: "We are on it" }, tech);
  await db.auditLog.create({ data: { actorId: techId, action: "worklog.added", entityType: "Request", entityId: requestId, changes: { minutes: 30 } } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the requester's tabs", () => {
  it("history leaves out notes, time spent, the draft resolution and internal status names", async () => {
    const items = await requesterHistoryOf(requestId, { viewerId: requesterId, properties: ["status"], showApprovals: false });
    // No note, no time logged, no update that only set the resolution.
    expect(items.map((e) => e.what)).toEqual(["Reply from the service desk", "Updated", "Request raised"]);
    const json = JSON.stringify(items);
    expect(json).not.toContain("Internal: vendor is slow");
    expect(json).not.toContain("Draft: swap the fuser");
    expect(json).not.toContain("On Hold");
    // The status change shows with the portal's name for an on-hold status.
    const status = items.flatMap((e) => e.changes).find((c) => c.field === "statusId");
    expect(status?.to).toBe("Waiting");
    // Without Status in the layout, the status change is left out with its entry.
    const bare = await requesterHistoryOf(requestId, { viewerId: requesterId, properties: [], showApprovals: false });
    expect(bare.some((e) => e.changes.some((c) => c.field === "statusId"))).toBe(false);
  });

  it("announcements show only those the requester may read, running now", async () => {
    const base = { body: "Body", requestId, createdById: techId };
    await db.announcement.createMany({
      data: [
        { ...base, title: `${P}Public`, access: "PUBLIC" },
        { ...base, title: `${P}Private`, access: "PRIVATE" },
        { ...base, title: `${P}Shared`, access: "SHARED", shareAllTechnicians: true },
        { ...base, title: `${P}Ended`, access: "PUBLIC", startsAt: new Date(Date.now() - 2 * 86_400_000), endsAt: new Date(Date.now() - 86_400_000) },
      ],
    });
    const rows = await requesterAnnouncements(requestId, { id: requesterId, userType: "REQUESTER" });
    expect(rows.map((a) => a.title)).toEqual([`${P}Public`]);
  });

  it("tasks show what is done and by whom, not their details", async () => {
    await db.requestTask.create({ data: { requestId, title: `${P}Order a fuser`, description: "Cost centre 42", additionalCost: 120, ownerId: techId } });
    const [task] = await requesterTasks(requestId);
    expect(task).toMatchObject({ title: `${P}Order a fuser`, owner: { name: "P111 Tech" } });
    expect(task).not.toHaveProperty("description");
    expect(task).not.toHaveProperty("additionalCost");
  });
});
