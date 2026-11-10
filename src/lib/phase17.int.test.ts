import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { archiveClosedRequests, restoreArchived } from "@/lib/requests/archive";
import { addFollower, emailTechnician, removeFollower } from "@/lib/requests/followers";
import { limitStatusChoices } from "@/lib/requests/life-cycle";
import { movesFromHistory, timeInStatus } from "@/lib/requests/status-time";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { oneRequestWhere } from "@/lib/requests/scope";
import { addComment, createRequest, updateRequest, SYSTEM_ACTOR, type Actor } from "@/lib/requests/service";
import { saveSetting, getSetting } from "@/lib/settings";
import type { CurrentUser } from "@/lib/auth/user-context";

const MARK = "@p17.int.test";
const P = "INTP17 ";
let requesterId: string;
let tech: Actor & { id: string };
let other: Actor & { id: string };
let templateId: string;
const status = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;

const viewer = (id: string): CurrentUser => ({
  id,
  email: `x${MARK}`,
  name: "x",
  userType: "TECHNICIAN",
  siteId: null,
  groupIds: [],
  siteIds: [],
  grants: (["view", "edit"] as const).map((action) => ({ module: "requests", action, scope: "ALL" as const })),
});

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.lifeCycle.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P17 Requester" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P17 Tech", userType: "TECHNICIAN" } });
  const o = await db.user.create({ data: { email: `other${MARK}`, name: "P17 Other", userType: "TECHNICIAN" } });
  requesterId = requester.id;
  tech = { id: t.id, name: t.name, type: "user" };
  other = { id: o.id, name: o.name, type: "user" };
  const group = await db.technicianGroup.create({ data: { name: `${P}L2`, members: { create: { userId: o.id } } } });
  const [open, progress, resolved] = await Promise.all([status("open"), status("in_progress"), status("resolved")]);
  const cycle = await db.lifeCycle.create({
    data: {
      name: `${P}Cycle`,
      transitions: {
        create: [
          { fromStatusId: open, toStatusId: progress },
          { fromStatusId: progress, toStatusId: resolved, requiredFields: ["categoryId"], groupIds: [group.id] },
        ],
      },
    },
  });
  templateId = (await db.requestTemplate.create({ data: { name: `${P}Template`, kind: "INCIDENT", lifeCycleId: cycle.id } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("life cycles", () => {
  it("limit people's status changes but not the system's", async () => {
    const [open, progress, resolved, onHold] = await Promise.all([status("open"), status("in_progress"), status("resolved"), status("on_hold")]);
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}cycle`, requesterId, templateId, technicianId: tech.id }, tech);
    await expect(updateRequest(r.id, { statusId: onHold }, tech)).rejects.toThrow(/does not allow this status change/);
    const choices = await limitStatusChoices(db, [{ value: open }, { value: progress }, { value: onHold }], { statusId: open, templateId, technicianId: tech.id }, tech.id);
    expect(choices.map((c) => c.value)).toEqual([open, progress]);
    await updateRequest(r.id, { statusId: progress }, tech);
    // Only group L2 may resolve, and a category is needed.
    await expect(updateRequest(r.id, { statusId: resolved, resolution: "Done" }, tech)).rejects.toThrow(/allowed groups/);
    await expect(updateRequest(r.id, { statusId: resolved, resolution: "Done" }, other)).rejects.toThrow(/Fill in the fields/);
    const cat = await db.category.findUniqueOrThrow({ where: { name: "Hardware" } });
    await updateRequest(r.id, { statusId: resolved, resolution: "Done", categoryId: cat.id }, other);
    // Automation is not held back.
    await updateRequest(r.id, { statusId: onHold }, SYSTEM_ACTOR);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).statusId).toBe(onHold);
  });
});

describe("life cycles and rules", () => {
  it("do not blame a person for a status change a business rule made", async () => {
    // On hold is not an allowed move from Open in the cycle.
    const [open, onHold] = await Promise.all([status("open"), status("on_hold")]);
    const rule = await db.businessRule.create({
      data: {
        name: `${P}rule`,
        onCreate: false,
        onUpdate: true,
        overrideExisting: true,
        criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "INTP17 rule-move" }] },
        actions: [{ type: "set", field: "statusId", value: onHold }],
      },
    });
    try {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}plain`, requesterId, templateId, technicianId: tech.id }, tech);
      // A side-panel save re-posts the current status; the rule then moves it.
      await updateRequest(r.id, { statusId: open, subject: `${P}rule-move` }, tech);
      expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).statusId).toBe(onHold);
    } finally {
      await db.businessRule.delete({ where: { id: rule.id } });
    }
  });
});

describe("time in status", () => {
  it("reads the status changes stored in the request history", async () => {
    const [progress, onHold] = await Promise.all([status("in_progress"), status("on_hold")]);
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}timing`, requesterId }, tech);
    await updateRequest(r.id, { statusId: progress }, tech);
    await updateRequest(r.id, { statusId: onHold }, tech);
    const entries = await db.auditLog.findMany({ where: { entityType: "Request", entityId: r.id }, orderBy: { createdAt: "asc" }, select: { createdAt: true, changes: true } });
    const moves = movesFromHistory(entries);
    expect(moves.map((m) => [m.from, m.to])).toEqual([
      ["Open", "In Progress"],
      ["In Progress", "On Hold"],
    ]);
    const rows = timeInStatus(r.createdAt, moves, "On Hold", new Date());
    expect(rows.map((x) => x.status).sort()).toEqual(["In Progress", "On Hold", "Open"]);
    expect(rows.find((x) => x.current)?.status).toBe("On Hold");
  });
});

describe("data archive", () => {
  it("archives old closed requests, hides them from the lists, keeps them read-only and restores them", async () => {
    const before = await getSetting("closure");
    await saveSetting("closure", { ...before, archiveClosedAfterDays: 30 });
    try {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}archive`, requesterId }, tech);
      const closed = await status("closed");
      await db.request.update({ where: { id: r.id }, data: { statusId: closed, closedAt: new Date(Date.now() - 40 * 86_400_000) } });
      const fresh = await createRequest({ kind: "INCIDENT", subject: `${P}fresh`, requesterId }, tech);
      await db.request.update({ where: { id: fresh.id }, data: { statusId: closed, closedAt: new Date() } });

      await archiveClosedRequests();
      expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).archivedAt).not.toBeNull();
      expect((await db.request.findUniqueOrThrow({ where: { id: fresh.id } })).archivedAt).toBeNull();

      const u = viewer(tech.id);
      const ids = async (view: string) => (await db.request.findMany({ where: { AND: [buildListWhere(u, parseListParams({ view }))!, { subject: { startsWith: P } }] }, select: { id: true } })).map((x) => x.id);
      expect(await ids("all")).not.toContain(r.id);
      expect(await ids("completed")).toContain(fresh.id);
      expect(await ids("archived")).toEqual([r.id]);

      // Read-only on the server too: the edit scope leaves archived requests out.
      expect(await db.request.count({ where: oneRequestWhere(u, "edit", r.id)! })).toBe(0);
      expect(await db.request.count({ where: oneRequestWhere(u, "edit", r.id, { includeArchived: true })! })).toBe(1);
      await expect(updateRequest(r.id, { subject: "Changed" }, tech)).rejects.toThrow(/archived/);
      await expect(addComment(r.id, { kind: "NOTE", body: "Note" }, tech)).rejects.toThrow(/archived/);
      await restoreArchived(r.id, tech);
      expect(await ids("all")).toContain(r.id);
      const history = await db.auditLog.findMany({ where: { entityId: r.id }, select: { action: true } });
      expect(history.map((h) => h.action)).toEqual(expect.arrayContaining(["request.archived", "request.unarchived"]));
    } finally {
      await saveSetting("closure", before);
    }
  });
});

describe("followers and emailing the technician", () => {
  it("adds and removes technician followers and emails the assignee", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}followers`, requesterId, technicianId: tech.id }, other);
    await expect(addFollower(r.id, requesterId, other)).rejects.toThrow(/active technician/);
    await addFollower(r.id, other.id, tech);
    await addFollower(r.id, other.id, tech);
    expect(await db.requestFollower.count({ where: { requestId: r.id } })).toBe(1);
    await removeFollower(r.id, other.id, tech);
    expect(await db.requestFollower.count({ where: { requestId: r.id } })).toBe(0);

    await expect(emailTechnician(r.id, "Please look", tech)).rejects.toThrow(/You are the assigned technician/);
    await expect(emailTechnician(r.id, "  ", other)).rejects.toThrow(/Write a message/);
    await emailTechnician(r.id, "Please look today", other);
    const mails = await db.emailMessage.findMany({ where: { entityId: r.id, subject: { contains: "Message from P17 Other" } } });
    expect(mails).toHaveLength(1);
    expect(mails[0].toAddresses).toContain(`tech${MARK}`);
  });
});
