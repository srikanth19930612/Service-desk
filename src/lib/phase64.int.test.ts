// Phase 64: notify before the scheduled end, task order, and a timer per task.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { saveProject, saveTask as saveProjectTask } from "@/lib/projects/service";
import { deleteTask as deleteRequestTask, saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";
import { sendTaskEndReminders } from "@/lib/tasks/end-reminders";
import { closeTask, startTaskTimer, stopTaskTimer, TaskActionError } from "@/lib/tasks/operations";
import { moveTask } from "@/lib/tasks/order";
import { addTask } from "@/lib/work/items";

const MARK = "@p64.int.test";
const P = "INTP64 ";
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
const HOUR = 3_600_000;

const ALL: Grant[] = ["requests", "changes", "projects"].flatMap((module) => (["view", "edit", "create", "delete"] as const).map((action) => ({ module, action, scope: "ALL" as const })));
const asUser = (p: Person): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants: ALL });
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const endMails = (taskTitle: string) => db.emailMessage.count({ where: { toAddresses: { has: `owner${MARK}` }, subject: { contains: `${P}task.end.owner ${taskTitle}` } } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...reqs, ...changes, ...projects].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { startsWith: P } }] } });
  await db.taskTimer.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: "task.end.owner" } });
  for (const name of ["actor", "owner", "requester"]) people[name] = { id: "", name: `P64 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const p of Object.values(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN" } })).id;
  const data = { enabled: true, subject: `${P}task.end.owner {{task.title}}`, body: "{{task.end}}" };
  await db.notificationTemplate.upsert({ where: { event: "task.end.owner" }, update: data, create: { event: "task.end.owner", ...data } });
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: "task.end.owner" } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

const newRequest = () => createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId: people.requester.id }, actorOf(people.actor), { source: "console" });

describe("notify before the scheduled end", () => {
  it("saves on every kind of task", async () => {
    const actor = actorOf(people.actor);
    const r = await newRequest();
    const rt = await saveRequestTask(r.id, null, { title: `${P}R`, notifyBeforeEndMinutes: 60 }, actor);
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Upgrade`, workflowId: standard }, actor, { canChooseWorkflow: true });
    const wt = await addTask({ kind: "change", id: change.id }, { title: `${P}W`, notifyBeforeEndMinutes: 60 }, actor);
    const p = await saveProject(null, { title: `${P}Rollout`, ownerId: people.actor.id }, actor);
    const pt = await saveProjectTask(p.id, null, { title: `${P}P`, notifyBeforeEndMinutes: 1440, ownerId: people.owner.id }, actor);
    expect((await db.requestTask.findUniqueOrThrow({ where: { id: rt.id } })).notifyBeforeEndMinutes).toBe(60);
    expect((await db.workTask.findUniqueOrThrow({ where: { id: wt.id } })).notifyBeforeEndMinutes).toBe(60);
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: pt.id } })).notifyBeforeEndMinutes).toBe(1440);
    // Closing a project task from its page rebuilds the row and keeps the setting.
    await closeTask(asUser(people.actor), "project", pt.id);
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: pt.id } })).notifyBeforeEndMinutes).toBe(1440);
  });

  it("reminds the owner once per end, again when the end moves, never for closed or unowned tasks", async () => {
    const actor = actorOf(people.actor);
    const r = await newRequest();
    const now = new Date();
    const end = new Date(now.getTime() + 30 * 60_000);
    const due = await saveRequestTask(r.id, null, { title: `${P}Due`, ownerId: people.owner.id, scheduledEnd: end, notifyBeforeEndMinutes: 60 }, actor);
    await saveRequestTask(r.id, null, { title: `${P}Later`, ownerId: people.owner.id, scheduledEnd: new Date(now.getTime() + 5 * HOUR), notifyBeforeEndMinutes: 60 }, actor);
    await saveRequestTask(r.id, null, { title: `${P}Done`, ownerId: people.owner.id, scheduledEnd: end, notifyBeforeEndMinutes: 60, status: "COMPLETED" }, actor);
    await saveRequestTask(r.id, null, { title: `${P}Nobody`, scheduledEnd: end, notifyBeforeEndMinutes: 60 }, actor);
    await sendTaskEndReminders(now);
    await sendTaskEndReminders(now);
    expect(await endMails(`${P}Due`)).toBe(1);
    for (const t of ["Later", "Done", "Nobody"]) expect(await endMails(`${P}${t}`)).toBe(0);
    // A new end re-arms it.
    const moved = new Date(now.getTime() + 45 * 60_000);
    await db.requestTask.update({ where: { id: due.id }, data: { scheduledEnd: moved } });
    await sendTaskEndReminders(now);
    expect(await endMails(`${P}Due`)).toBe(2);
    // Marked even with the rule off.
    await db.notificationTemplate.update({ where: { event: "task.end.owner" }, data: { enabled: false } });
    const off = await saveRequestTask(r.id, null, { title: `${P}Quiet`, ownerId: people.owner.id, scheduledEnd: end, notifyBeforeEndMinutes: 60 }, actor);
    await sendTaskEndReminders(now);
    expect((await db.requestTask.findUniqueOrThrow({ where: { id: off.id } })).endRemindedFor?.getTime()).toBe(end.getTime());
    await db.notificationTemplate.update({ where: { event: "task.end.owner" }, data: { enabled: true } });
  });
});

describe("task order", () => {
  it("moves a task among its record's tasks, numbering ties first", async () => {
    const actor = actorOf(people.actor);
    const r = await newRequest();
    const a = await saveRequestTask(r.id, null, { title: `${P}A` }, actor);
    const b = await saveRequestTask(r.id, null, { title: `${P}B` }, actor);
    const c = await saveRequestTask(r.id, null, { title: `${P}C` }, actor);
    await db.requestTask.updateMany({ where: { requestId: r.id }, data: { sortOrder: 0 } });
    expect(await moveTask("request", r.id, c.id, "up")).toBe(true);
    expect(await moveTask("request", r.id, a.id, "up")).toBe(false);
    const order = (await db.requestTask.findMany({ where: { requestId: r.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } })).map((t) => t.id);
    expect(order).toEqual([a.id, c.id, b.id]);
  });
});

describe("task timer", () => {
  it("runs once per person, logs at least a minute on the task, and goes with the task", async () => {
    const actor = actorOf(people.actor);
    const user = asUser(people.actor);
    const r = await newRequest();
    const t = await saveRequestTask(r.id, null, { title: `${P}Timed` }, actor);
    const start = new Date("2026-10-22T09:00:00Z");
    await startTaskTimer(user, "request", t.id, start);
    await expect(startTaskTimer(user, "request", t.id, start)).rejects.toBeInstanceOf(TaskActionError);
    expect(await stopTaskTimer(user, "request", t.id, new Date(start.getTime() + 25 * 60_000))).toBe(25);
    await expect(stopTaskTimer(user, "request", t.id)).rejects.toThrow(/No timer/);
    const logs = await db.worklog.findMany({ where: { requestTaskId: t.id } });
    expect(logs.map((l) => l.minutes)).toEqual([25]);

    await startTaskTimer(user, "request", t.id, new Date());
    expect(await stopTaskTimer(user, "request", t.id, new Date())).toBe(1);

    await startTaskTimer(user, "request", t.id);
    await deleteRequestTask(r.id, t.id, actor);
    expect(await db.taskTimer.count({ where: { taskId: t.id } })).toBe(0);
  });
});
