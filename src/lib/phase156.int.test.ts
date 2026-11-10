// Phase 156: moving cards on the Activities board. Each move goes through the record's own code
// with the checks its page makes; these tests drive every kind of card and the refusals.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { moveCard, MoveError } from "@/lib/activity-moves";
import { UNASSIGNED } from "@/lib/activity-queue";
import type { CurrentUser } from "@/lib/auth/user-context";
import { boardPrefsFor, saveBoardPrefs } from "@/lib/board-columns-store";
import { db } from "@/lib/db";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p156.int.test";
const P = "INTP156 ";
const ids: Record<string, string> = {};
let groupId = "";
let stagingKey = "";
let projectId = "";
let problemId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.activity.deleteMany({ where: { title: { startsWith: P } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.lifeCycle.deleteMany({ where: { name: { startsWith: P } } });
  await db.project.deleteMany({ where: { title: { startsWith: P } } });
  await db.problem.deleteMany({ where: { title: { startsWith: P } } });
  await db.status.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } }).catch(() => undefined);
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const all = (module: string, ...actions: string[]) => actions.map((action) => ({ module, action, scope: "ALL" as const }));

const user = (key: string, grants = [...all("requests", "view", "edit", "assign", "close"), ...all("problems", "view", "edit"), ...all("projects", "view", "edit")]): CurrentUser => ({
  id: ids[key],
  email: `${key}${MARK}`,
  name: `P156 ${key}`,
  userType: "TECHNICIAN",
  siteId: null,
  grants,
  groupIds: key === "me" || key === "mate" ? [groupId] : [],
  siteIds: [],
});

async function newRequest(subject: string, data: { technician?: string; group?: string; templateId?: string; resolution?: string } = {}) {
  const last = await db.request.aggregate({ _max: { number: true } });
  const open = (await db.status.findFirstOrThrow({ where: { systemKey: "open" } })).id;
  return db.request.create({
    data: {
      number: (last._max.number ?? 0) + 1,
      kind: "INCIDENT",
      subject: `${P}${subject}`,
      requesterId: ids.requester,
      technicianId: data.technician ? ids[data.technician] : null,
      groupId: data.group ?? null,
      templateId: data.templateId ?? null,
      resolution: data.resolution ?? null,
      statusId: open,
    },
  });
}

const statusName = async (requestId: string) => (await db.request.findUniqueOrThrow({ where: { id: requestId }, include: { status: true } })).status.name;

beforeAll(async () => {
  await cleanup();
  for (const key of ["me", "mate", "outsider", "requester"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P156 ${key}`, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Network`, members: { create: [{ userId: ids.me }, { userId: ids.mate }] } } })).id;
  // A status only requests can take, like the reference's Staging.
  const staging = await db.status.create({ data: { name: `${P}Staging`, statusType: "IN_PROGRESS", isActive: true } });
  stagingKey = staging.name.toLocaleLowerCase();
  const projectStatus = await db.projectStatus.findFirst({ where: { systemKey: "open" }, select: { id: true } });
  projectId = (await db.project.create({ data: { title: `${P}Rollout`, number: 900000 + Math.floor(Math.random() * 99999), ownerId: ids.me, statusId: projectStatus?.id } })).id;
  problemId = (await db.problem.create({ data: { title: `${P}Slow VPN`, number: 900000 + Math.floor(Math.random() * 99999) } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("moving a request's card", () => {
  it("changes its status, priority and technician through the request's own checks", async () => {
    const r = await newRequest("Printer offline", { technician: "me", group: groupId });
    const me = user("me");
    expect(await moveCard(me, { source: "request", id: r.id }, "status", "in progress")).toBe("Status updated to In Progress");
    expect(await statusName(r.id)).toBe("In Progress");

    const priority = await db.priority.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
    expect(await moveCard(me, { source: "request", id: r.id }, "priority", priority.id)).toBe(`Priority updated to ${priority.name}`);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).priorityId).toBe(priority.id);
    await moveCard(me, { source: "request", id: r.id }, "priority", UNASSIGNED);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).priorityId).toBeNull();

    expect(await moveCard(me, { source: "request", id: r.id }, "owner", ids.mate)).toBe("Owner/Technician updated to P156 mate");
    // Someone outside the request's group is refused, as the reference's site / group check does.
    await expect(moveCard(me, { source: "request", id: r.id }, "owner", ids.outsider)).rejects.toThrow("Choose a technician of the request's group.");
    await expect(moveCard(me, { source: "request", id: r.id }, "owner", ids.requester)).rejects.toThrow("Choose one of the technicians.");
    await moveCard(me, { source: "request", id: r.id }, "owner", UNASSIGNED);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).technicianId).toBeNull();
  });

  it("asks for the status reason and the closure details the settings call for", async () => {
    const r = await newRequest("VPN drops", { technician: "me", group: groupId });
    const me = user("me");
    const [requests, rules] = await Promise.all([getSetting("requests"), getSetting("closureRules")]);
    try {
      await saveSetting("requests", { ...requests, statusChangeReason: "ANY", statusReasonRequired: true });
      await expect(moveCard(me, { source: "request", id: r.id }, "status", "in progress")).rejects.toThrow("Say why the status changes.");
      await moveCard(me, { source: "request", id: r.id }, "status", "in progress", { reason: "Started on it" });
      expect(await statusName(r.id)).toBe("In Progress");

      await saveSetting("requests", requests);
      await saveSetting("closureRules", { ...rules, request: { ...rules.request, confirmAcknowledgement: true } });
      const closed = await db.status.findFirstOrThrow({ where: { systemKey: "closed" } });
      // Not acknowledged: refused, and nothing changes.
      await expect(moveCard(me, { source: "request", id: r.id }, "status", closed.name.toLocaleLowerCase(), { resolution: "Replaced the router" })).rejects.toThrow();
      expect(await statusName(r.id)).toBe("In Progress");
      const code = await db.closureCode.findFirst({ where: { isActive: true } });
      await moveCard(me, { source: "request", id: r.id }, "status", closed.name.toLocaleLowerCase(), { acknowledged: true, resolution: "Replaced the router", closureCodeId: code?.id ?? null, closureComments: "Replaced the router" });
      const after = await db.request.findUniqueOrThrow({ where: { id: r.id } });
      expect(after.statusId).toBe(closed.id);
      expect(after.resolution).toContain("Replaced the router");
      expect(after.closureComments).toBe("Replaced the router");
      if (code) expect(after.closureCodeId).toBe(code.id);
    } finally {
      await saveSetting("requests", requests);
      await saveSetting("closureRules", rules);
    }
  });

  it("keeps a resolution the request already has", async () => {
    const r = await newRequest("Keyboard", { technician: "me", resolution: "Swapped the keyboard." });
    const closed = await db.status.findFirstOrThrow({ where: { systemKey: "closed" } });
    await moveCard(user("me"), { source: "request", id: r.id }, "status", closed.name.toLocaleLowerCase(), { resolution: "Something else" });
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect([after.statusId, after.resolution]).toEqual([closed.id, "Swapped the keyboard."]);
  });

  it("is held to the request's life cycle", async () => {
    const id = async (key: string) => (await db.status.findFirstOrThrow({ where: { systemKey: key } })).id;
    const [open, progress] = await Promise.all([id("open"), id("in_progress")]);
    const cycle = await db.lifeCycle.create({ data: { name: `${P}Cycle`, transitions: { create: [{ fromStatusId: open, toStatusId: progress }] } } });
    const template = await db.requestTemplate.create({ data: { name: `${P}Template`, kind: "INCIDENT", lifeCycleId: cycle.id } });
    const r = await newRequest("Badge reader", { technician: "me", templateId: template.id });
    const onHold = await db.status.findFirstOrThrow({ where: { systemKey: "on_hold" } });
    await expect(moveCard(user("me"), { source: "request", id: r.id }, "status", onHold.name.toLocaleLowerCase())).rejects.toThrow();
    expect(await statusName(r.id)).toBe("Open");
    await moveCard(user("me"), { source: "request", id: r.id }, "status", "in progress");
    expect(await statusName(r.id)).toBe("In Progress");
  });

  it("refuses a status no request has, a person who cannot edit it, and moves between modules", async () => {
    const r = await newRequest("Mouse", { technician: "me" });
    await expect(moveCard(user("me"), { source: "request", id: r.id }, "status", "no such status")).rejects.toThrow(MoveError);
    await expect(moveCard(user("mate", all("requests", "view")), { source: "request", id: r.id }, "status", "in progress")).rejects.toThrow("You cannot change this request.");
    await expect(moveCard(user("me"), { source: "request", id: r.id }, "module", "tasks")).rejects.toThrow("cards cannot be moved across modules");
    expect(await statusName(r.id)).toBe("Open");
  });
});

describe("moving a task's card", () => {
  it("changes a standalone activity's status, priority and owner, but not to a status only requests have", async () => {
    const a = await db.activity.create({ data: { title: `${P}Renew the certificate`, status: "OPEN", ownerId: ids.me, createdById: ids.me } });
    const me = user("me");
    expect(await moveCard(me, { source: "activity", id: a.id }, "status", "in progress")).toBe("Status updated to In Progress");
    expect((await db.activity.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("IN_PROGRESS");
    await expect(moveCard(me, { source: "activity", id: a.id }, "status", stagingKey)).rejects.toThrow(`A task cannot have the status ${P}Staging.`);
    const priority = await db.priority.findFirstOrThrow({ where: { isActive: true } });
    await moveCard(me, { source: "activity", id: a.id }, "priority", priority.id);
    await expect(moveCard(me, { source: "activity", id: a.id }, "owner", ids.requester)).rejects.toThrow("Choose one of the technicians.");
    await moveCard(me, { source: "activity", id: a.id }, "owner", ids.mate);
    expect(await moveCard(me, { source: "activity", id: a.id }, "status", "closed")).toBe("Status updated to Closed");
    const after = await db.activity.findUniqueOrThrow({ where: { id: a.id } });
    expect([after.status, after.priorityId, after.ownerId, Boolean(after.completedAt)]).toEqual(["COMPLETED", priority.id, ids.mate, true]);
  });

  it("holds a task to the task closure rules", async () => {
    const rules = await getSetting("closureRules");
    const a = await db.activity.create({ data: { title: `${P}Patch the switches`, status: "OPEN", ownerId: ids.me } });
    const r = await newRequest("Laptop", { technician: "me" });
    const t = await db.requestTask.create({ data: { requestId: r.id, title: `${P}Image it`, status: "OPEN", ownerId: ids.me } });
    try {
      await saveSetting("closureRules", { ...rules, task: { requiredFields: ["description"] } });
      await expect(moveCard(user("me"), { source: "activity", id: a.id }, "status", "closed")).rejects.toThrow(/Description/);
      await expect(moveCard(user("me"), { source: "request-task", id: t.id }, "status", "closed")).rejects.toThrow(/Description/);
    } finally {
      await saveSetting("closureRules", rules);
    }
    expect((await db.activity.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("OPEN");
  });

  it("moves request and problem tasks through their record's task code", async () => {
    const me = user("me");
    const r = await newRequest("Desk move", { technician: "me" });
    const rt = await db.requestTask.create({ data: { requestId: r.id, title: `${P}Move the phone`, status: "OPEN" } });
    await moveCard(me, { source: "request-task", id: rt.id }, "status", "on hold");
    await moveCard(me, { source: "request-task", id: rt.id }, "owner", ids.me);
    expect(await db.requestTask.findUniqueOrThrow({ where: { id: rt.id } })).toMatchObject({ status: "ON_HOLD", ownerId: ids.me });

    const wt = await db.workTask.create({ data: { problemId, title: `${P}Capture traffic`, status: "OPEN" } });
    await moveCard(me, { source: "work", id: wt.id }, "status", "in progress");
    const priority = await db.priority.findFirstOrThrow({ where: { isActive: true } });
    await moveCard(me, { source: "work", id: wt.id }, "priority", priority.id);
    expect(await db.workTask.findUniqueOrThrow({ where: { id: wt.id } })).toMatchObject({ status: "IN_PROGRESS", priorityId: priority.id });
    // Without the problem's edit right the task stays as it is.
    await expect(moveCard(user("mate", all("problems", "view")), { source: "work", id: wt.id }, "status", "closed")).rejects.toThrow();
    expect((await db.workTask.findUniqueOrThrow({ where: { id: wt.id } })).status).toBe("IN_PROGRESS");
  });

  it("moves a project task only where its % complete can follow", async () => {
    const me = user("me");
    const pt = await db.projectTask.create({ data: { projectId, title: `${P}Pilot`, status: "OPEN", percent: 0, ownerId: ids.me } });
    await expect(moveCard(me, { source: "project", id: pt.id }, "status", "on hold")).rejects.toThrow("A project task's status follows its % complete");
    await expect(moveCard(me, { source: "project", id: pt.id }, "status", "in progress")).rejects.toThrow("A project task's status follows its % complete");
    await moveCard(me, { source: "project", id: pt.id }, "status", "closed");
    expect(await db.projectTask.findUniqueOrThrow({ where: { id: pt.id } })).toMatchObject({ status: "COMPLETED", percent: 100 });
    await moveCard(me, { source: "project", id: pt.id }, "status", "open");
    expect(await db.projectTask.findUniqueOrThrow({ where: { id: pt.id } })).toMatchObject({ status: "OPEN", percent: 0 });
    await moveCard(me, { source: "project", id: pt.id }, "owner", ids.mate);
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: pt.id } })).ownerId).toBe(ids.mate);
  });
});

describe("each person's board arrangement", () => {
  it("is kept per grouping, apart from the list's column choice", async () => {
    await saveBoardPrefs(ids.me, "owner", { order: [ids.mate, ids.me], pinned: [ids.me], hidden: [ids.outsider] });
    await saveBoardPrefs(ids.me, "status", (p) => ({ ...p, pinned: ["open"] }));
    await saveListColumns(ids.me, "activities", ["owner", "status"]);
    expect(await boardPrefsFor(ids.me, "owner")).toEqual({ order: [ids.mate, ids.me], pinned: [ids.me], hidden: [ids.outsider] });
    expect(await boardPrefsFor(ids.me, "status")).toEqual({ order: [], pinned: ["open"], hidden: [] });
    expect((await listColumnsFor(ids.me, "activities")).map((c) => c.key)).toEqual(["owner", "status"]);
    await saveBoardPrefs(ids.me, "owner", null);
    expect(await boardPrefsFor(ids.me, "owner")).toEqual({ order: [], pinned: [], hidden: [] });
    expect(await boardPrefsFor(ids.me, "status")).toEqual({ order: [], pinned: ["open"], hidden: [] });
  });
});
