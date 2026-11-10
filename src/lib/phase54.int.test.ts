// Phase 54: the reference's task notification rules, on all three kinds of task.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { addMilestone } from "@/lib/projects/milestones";
import { defaultMemberRoleId, saveProject, saveTask as saveProjectTask, setMember } from "@/lib/projects/service";
import { saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";
import { sendTaskOverdueNotices, taskEvents } from "@/lib/tasks/notices";
import { addTask, setTaskStatus, updateTask } from "@/lib/work/items";

const MARK = "@p54.int.test";
const P = "INTP54 ";
const EVENTS = [
  "task.reassigned.owner",
  "task.rescheduled.owner",
  "task.closed.creator",
  "task.group.assigned",
  "task.overdue.owner",
  "task.parent.rescheduled",
  "task.parent.completed",
  "task.parent.allCompleted",
  "task.parent.overdue",
];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let groupId = "";
const DAY = 86_400_000;

const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const setRule = (event: string) => {
  const data = { enabled: true, subject: `${P}${event}`, body: "{{task.title}} {{task.parent}} {{task.dueBy}}" };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${event}` } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true, milestones: { select: { id: true } } } });
  const ids = [...reqs, ...changes, ...projects, ...projects.flatMap((p) => p.milestones)].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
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
  for (const name of ["actor", "owner", "owner2", "tech", "member", "changeowner", "pm", "msowner"]) people[name] = { id: "", name: `P54 ${name}`, email: `${name}${MARK}` };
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

describe("request tasks", () => {
  it("tell the previous owner, the owner of a reschedule, the group, the creator and the request's technician", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId: people.owner2.id, technicianId: people.tech.id }, actorOf(people.actor), { source: "console" });
    const t = await saveRequestTask(r.id, null, { title: `${P}Swap toner`, ownerId: people.owner.id, groupId, dueAt: new Date("2031-01-10") }, actorOf(people.actor));
    // The group is told, but not the task's owner (who has the "assigned" mail).
    expect(await count("member", "task.group.assigned")).toBe(1);
    expect(await count("owner", "task.group.assigned")).toBe(0);
    await saveRequestTask(r.id, t.id, { title: t.title, ownerId: people.owner2.id, groupId, dueAt: new Date("2031-01-10") }, actorOf(people.actor));
    expect(await count("owner", "task.reassigned.owner")).toBe(1);
    // Saving the same dates again is no reschedule.
    await saveRequestTask(r.id, t.id, { title: t.title, ownerId: people.owner2.id, groupId, dueAt: new Date("2031-01-10") }, actorOf(people.actor));
    expect(await count("owner2", "task.rescheduled.owner")).toBe(0);
    await saveRequestTask(r.id, t.id, { title: t.title, ownerId: people.owner2.id, groupId, dueAt: new Date("2031-01-12") }, actorOf(people.actor));
    expect(await count("owner2", "task.rescheduled.owner")).toBe(1);
    expect(await count("tech", "task.parent.rescheduled")).toBe(1);
    // The owner completes it: the creator and the technician hear, and it was the last open task.
    await saveRequestTask(r.id, t.id, { title: t.title, ownerId: people.owner2.id, groupId, dueAt: new Date("2031-01-12"), status: "COMPLETED" }, actorOf(people.owner2));
    expect(await count("actor", "task.closed.creator")).toBe(1);
    expect(await count("tech", "task.parent.completed")).toBe(1);
    expect(await count("tech", "task.parent.allCompleted")).toBe(1);
    // Nobody hears of their own action.
    expect(await count("owner2", "task.closed.creator")).toBe(0);
  });
});

describe("change tasks", () => {
  it("tell the change owner when a task is rescheduled, completed, and when the last open one finishes", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Upgrade`, workflowId: standard, ownerId: people.changeowner.id }, actorOf(people.actor), { canChooseWorkflow: true });
    const owner = { kind: "change" as const, id: change.id };
    const before = await db.workTask.count({ where: { changeId: change.id, status: { in: ["OPEN", "IN_PROGRESS", "ON_HOLD"] } } });
    const a = await addTask(owner, { title: `${P}Back up`, ownerId: people.owner.id, scheduledEnd: new Date("2031-02-01") }, actorOf(people.actor));
    const b = await addTask(owner, { title: `${P}Patch`, ownerId: people.owner.id }, actorOf(people.actor));
    await updateTask(owner, a.id, { title: a.title, ownerId: people.owner.id, scheduledEnd: new Date("2031-02-03") }, actorOf(people.actor));
    expect(await count("changeowner", "task.parent.rescheduled")).toBe(1);
    expect(await count("owner", "task.rescheduled.owner")).toBe(1);
    // Close any template tasks the change came with, so ours are the last open ones.
    if (before) await db.workTask.updateMany({ where: { changeId: change.id, NOT: { id: { in: [a.id, b.id] } } }, data: { status: "COMPLETED" } });
    await setTaskStatus(owner, a.id, "COMPLETED", actorOf(people.actor));
    expect(await count("changeowner", "task.parent.completed")).toBe(1);
    expect(await count("changeowner", "task.parent.allCompleted")).toBe(0);
    // A canceled task counts as finished: canceling the last one completes the set.
    await setTaskStatus(owner, b.id, "CANCELED", actorOf(people.actor));
    expect(await count("changeowner", "task.parent.completed")).toBe(1);
    expect(await count("changeowner", "task.parent.allCompleted")).toBe(1);
    expect(await count("actor", "task.closed.creator")).toBe(1);
  });
});

describe("project tasks", () => {
  it("tell the creator at 100% and both the project and milestone owners", async () => {
    const p = await saveProject(null, { title: `${P}Rollout`, ownerId: people.pm.id }, actorOf(people.actor));
    const role = (await defaultMemberRoleId())!;
    for (const who of ["owner", "msowner"]) await setMember(p.id, people[who].id, role, actorOf(people.pm));
    const m = await addMilestone(p.id, `${P}Phase 1`, null, actorOf(people.pm), people.msowner.id);
    const t = await saveProjectTask(p.id, null, { title: `${P}Image laptops`, ownerId: people.owner.id, milestoneId: m.id, dueDate: new Date("2031-03-01") }, actorOf(people.owner));
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).createdById).toBe(people.owner.id);
    await saveProjectTask(p.id, t.id, { title: t.title, ownerId: people.owner.id, milestoneId: m.id, dueDate: new Date("2031-03-01"), percent: 100 }, actorOf(people.pm));
    expect(await count("owner", "task.closed.creator")).toBe(1);
    expect(await count("pm", "task.parent.completed")).toBe(0);
    expect(await count("msowner", "task.parent.completed")).toBe(1);
  });
});

describe("overdue tasks", () => {
  it("are told once per deadline across all three tables, to the owner (else the group) and the record's owner", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Late`, requesterId: people.owner2.id, technicianId: people.tech.id }, actorOf(people.actor), { source: "console" });
    const rt = await saveRequestTask(r.id, null, { title: `${P}Ungrouped`, groupId, scheduledEnd: new Date("2032-01-05"), dueAt: new Date("2032-01-20") }, actorOf(people.actor));
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Late change`, workflowId: standard, ownerId: people.changeowner.id }, actorOf(people.actor), { canChooseWorkflow: true });
    const wt = await addTask({ kind: "change", id: change.id }, { title: `${P}Late step`, ownerId: people.owner.id, dueAt: new Date("2032-01-06") }, actorOf(people.actor));
    const p = await saveProject(null, { title: `${P}Late project`, ownerId: people.pm.id }, actorOf(people.actor));
    const pt = await saveProjectTask(p.id, null, { title: `${P}Late item`, dueDate: new Date("2032-01-07") }, actorOf(people.actor));
    const now = new Date("2032-01-10T08:00:00Z");
    const mails = (id: string, event: string) => db.emailMessage.count({ where: { entityId: id, subject: `${P}${event}` } });
    await sendTaskOverdueNotices(now);
    // The scheduled end (5 Jan) is the deadline, not the later due date.
    expect(await count("member", "task.overdue.owner")).toBeGreaterThanOrEqual(1);
    expect(await mails(r.id, "task.parent.overdue")).toBe(1);
    expect(await mails(change.id, "task.overdue.owner")).toBe(1);
    expect(await mails(change.id, "task.parent.overdue")).toBe(1);
    expect(await mails(p.id, "task.parent.overdue")).toBe(1);
    await sendTaskOverdueNotices(new Date(now.getTime() + DAY));
    expect(await mails(r.id, "task.parent.overdue")).toBe(1);
    // A new deadline that passes sends it again; a completed task never does.
    await db.workTask.update({ where: { id: wt.id }, data: { dueAt: new Date("2032-01-09") } });
    await db.projectTask.update({ where: { id: pt.id }, data: { status: "COMPLETED", dueDate: new Date("2032-01-08") } });
    await sendTaskOverdueNotices(new Date(now.getTime() + DAY));
    expect(await mails(change.id, "task.overdue.owner")).toBe(2);
    expect(await mails(p.id, "task.parent.overdue")).toBe(1);
    expect(rt.id).toBeTruthy();
  });

  it("work out what a save changed (pure)", () => {
    const base = { title: "x", ownerId: "a", groupId: null, createdById: "c", status: "OPEN" as const, start: null, deadline: new Date("2031-01-01") };
    expect(taskEvents(null, { ...base, status: "COMPLETED" })).toMatchObject({ previousOwner: null, rescheduled: false, closed: true, completed: true });
    expect(taskEvents(base, { ...base, ownerId: null })).toMatchObject({ previousOwner: "a" });
    expect(taskEvents({ ...base, status: "COMPLETED" }, { ...base, status: "CANCELED" })).toMatchObject({ closed: false });
  });
});
