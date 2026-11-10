// Phase 56: preceding tasks, time on tasks, and Close / Pick up / Delete from the task page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { saveProject, saveTask as saveProjectTask } from "@/lib/projects/service";
import { saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";
import { addTaskComment, type TaskPageKind } from "@/lib/tasks/context";
import { addTaskLink, closeTask, deleteTaskFromPage, logTaskTime, pickUpTask, TaskActionError } from "@/lib/tasks/operations";
import { addTask } from "@/lib/work/items";

const MARK = "@p56.int.test";
const P = "INTP56 ";
const EVENTS = ["task.time.owner", "task.preceding.owner", "task.preceding.group"];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let groupId = "";

const ALL: Grant[] = ["requests", "changes", "projects"].flatMap((module) => (["view", "edit", "create", "delete"] as const).map((action) => ({ module, action, scope: "ALL" as const })));
const asUser = (p: Person, grants: Grant[] = ALL): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const setRule = (event: string) => {
  const data = { enabled: true, subject: `${P}${event}`, body: "{{task.title}} {{time.spent}} {{preceding.title}}" };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${event}` } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...reqs, ...changes, ...projects].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { entityType: "Task", actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
  for (const name of ["actor", "owner", "member"]) people[name] = { id: "", name: `P56 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const p of Object.values(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN" } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Desk`, members: { create: [{ userId: people.member.id }, { userId: people.owner.id }] } } })).id;
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

/** Two tasks of one record, of each kind: "first" and "second" (owned by "owner", in the group). */
async function pairs(): Promise<[TaskPageKind, string, string][]> {
  const actor = actorOf(people.actor);
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId: people.member.id }, actor, { source: "console" });
  const r1 = await saveRequestTask(r.id, null, { title: `${P}Order toner`, description: "Black only" }, actor);
  const r2 = await saveRequestTask(r.id, null, { title: `${P}Fit toner`, ownerId: people.owner.id, groupId }, actor);
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const { change } = await createChange({ title: `${P}Upgrade`, workflowId: standard }, actor, { canChooseWorkflow: true });
  const w1 = await addTask({ kind: "change", id: change.id }, { title: `${P}Back up`, description: "Full backup" }, actor);
  const w2 = await addTask({ kind: "change", id: change.id }, { title: `${P}Patch`, ownerId: people.owner.id, groupId }, actor);
  const p = await saveProject(null, { title: `${P}Rollout`, ownerId: people.actor.id }, actor);
  const p1 = await saveProjectTask(p.id, null, { title: `${P}Order laptops`, description: "Ten", percent: 40, dueDate: new Date("2031-04-01") }, actor);
  const p2 = await saveProjectTask(p.id, null, { title: `${P}Image laptops`, ownerId: people.owner.id, groupId }, actor);
  return [
    ["request", r1.id, r2.id],
    ["work", w1.id, w2.id],
    ["project", p1.id, p2.id],
  ];
}

describe("preceding tasks", () => {
  it("tell the owner and the group once, when the last task it waits on closes", async () => {
    const actor = asUser(people.actor);
    for (const [kind, first, second] of await pairs()) {
      await addTaskLink(actor, kind, second, first);
      // A loop is refused, and so is waiting on itself.
      await expect(addTaskLink(actor, kind, first, second)).rejects.toBeInstanceOf(TaskActionError);
      await expect(addTaskLink(actor, kind, first, first)).rejects.toBeInstanceOf(TaskActionError);
      await closeTask(actor, kind, first);
    }
    expect(await count("owner", "task.preceding.owner")).toBe(3);
    expect(await count("member", "task.preceding.group")).toBe(3);
    // Not the owner as a group member too.
    expect(await count("owner", "task.preceding.group")).toBe(0);
  });

  it("refuse a link to a task of another record", async () => {
    const [[kind, first], [, other]] = await pairs();
    await expect(addTaskLink(asUser(people.actor), kind, first, other)).rejects.toThrow("same record");
  });
});

describe("Close, Pick up, Delete and time from the task page", () => {
  it("keep the task's other fields when picking it up, and close project tasks at 100%", async () => {
    const actor = asUser(people.actor);
    const [[, r1], [, w1], [, p1]] = await pairs();
    await pickUpTask(actor, "request", r1);
    await pickUpTask(actor, "work", w1);
    await pickUpTask(actor, "project", p1);
    expect(await db.requestTask.findUniqueOrThrow({ where: { id: r1 } })).toMatchObject({ ownerId: people.actor.id, description: "Black only" });
    expect(await db.workTask.findUniqueOrThrow({ where: { id: w1 } })).toMatchObject({ ownerId: people.actor.id, description: "Full backup" });
    const p = await db.projectTask.findUniqueOrThrow({ where: { id: p1 } });
    expect(p).toMatchObject({ ownerId: people.actor.id, description: "Ten", percent: 40 });
    expect(p.dueDate?.toISOString().slice(0, 10)).toBe("2031-04-01");
    await closeTask(actor, "project", p1);
    expect(await db.projectTask.findUniqueOrThrow({ where: { id: p1 } })).toMatchObject({ percent: 100, status: "COMPLETED" });
  });

  it("log time on a task, telling its owner (not themselves), and keep it on the record when the task goes", async () => {
    const actor = asUser(people.actor);
    for (const [kind, , second] of await pairs()) {
      await logTaskTime(actor, kind, second, { minutes: 90, description: "Work", typeId: null, otherCharges: 0 });
      await logTaskTime(asUser(people.owner), kind, second, { minutes: 15, description: null, typeId: null, otherCharges: 0 });
      await addTaskComment(actor, kind, second, { body: "Gone soon" });
      await deleteTaskFromPage(actor, kind, second);
    }
    expect(await count("owner", "task.time.owner")).toBe(3);
    // The time stays on the records; the comments and links went with the tasks.
    const logs = await db.worklog.count({ where: { request: { subject: { startsWith: P } }, minutes: 90 } });
    const entries = await db.timeEntry.count({ where: { minutes: 90, OR: [{ change: { title: { startsWith: P } } }, { project: { title: { startsWith: P } } }] } });
    expect(logs + entries).toBe(3);
    expect(await db.taskComment.count({ where: { body: "Gone soon" } })).toBe(0);
  });

  it("refuse people without the edit right", async () => {
    const [[kind, first]] = await pairs();
    const viewOnly: Grant[] = [{ module: "requests", action: "view", scope: "ALL" }];
    await expect(closeTask(asUser(people.member, viewOnly), kind, first)).rejects.toThrow("cannot change this task");
    await expect(logTaskTime(asUser(people.member, viewOnly), kind, first, { minutes: 5, description: null, typeId: null, otherCharges: 0 })).rejects.toThrow("cannot change this task");
  });
});
