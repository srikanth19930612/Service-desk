// Phase 55: task pages and task comments, with the reference's five comment rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { saveProject, saveTask as saveProjectTask } from "@/lib/projects/service";
import { saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";
import { addTaskComment, deleteTaskComment, editTaskComment, taskCommentsFor, taskContext, TaskCommentError, type TaskPageKind } from "@/lib/tasks/context";
import { addTask } from "@/lib/work/items";

const MARK = "@p55.int.test";
const P = "INTP55 ";
const EVENTS = ["task.comment.added", "task.comment.edited", "task.comment.deleted", "task.comment.replied", "task.comment.reply.updated"];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];

const ALL: Grant[] = ["requests", "changes", "projects"].flatMap((module) => (["view", "edit", "create"] as const).map((action) => ({ module, action, scope: "ALL" as const })));
const asUser = (p: Person, grants: Grant[] = ALL, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN"): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType, siteId: null, siteIds: [], groupIds: [], grants });
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const setRule = (event: string) => {
  const data = { enabled: true, subject: `${P}${event}`, body: "{{task.title}} {{comment.body}}" };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${event}` } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true, tasks: { select: { id: true } } } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true, tasks: { select: { id: true } } } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true, tasks: { select: { id: true } } } });
  const taskIds = [...reqs, ...changes, ...projects].flatMap((r) => r.tasks.map((t) => t.id));
  const ids = [...reqs, ...changes, ...projects].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: [...ids, ...taskIds] } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
  for (const name of ["actor", "owner", "outsider"]) people[name] = { id: "", name: `P55 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const p of Object.values(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN" } })).id;
  for (const e of EVENTS) await setRule(e);
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

/** One task of each kind, owned by "owner". */
async function tasks(): Promise<[TaskPageKind, string][]> {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId: people.outsider.id }, actorOf(people.actor), { source: "console" });
  const rt = await saveRequestTask(r.id, null, { title: `${P}Swap toner`, ownerId: people.owner.id }, actorOf(people.actor));
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const { change } = await createChange({ title: `${P}Upgrade`, workflowId: standard }, actorOf(people.actor), { canChooseWorkflow: true });
  const wt = await addTask({ kind: "change", id: change.id }, { title: `${P}Back up`, ownerId: people.owner.id }, actorOf(people.actor));
  const p = await saveProject(null, { title: `${P}Rollout`, ownerId: people.actor.id }, actorOf(people.actor));
  const pt = await saveProjectTask(p.id, null, { title: `${P}Image laptops`, ownerId: people.actor.id }, actorOf(people.actor));
  await db.projectTask.update({ where: { id: pt.id }, data: { ownerId: people.owner.id } });
  return [
    ["request", rt.id],
    ["work", wt.id],
    ["project", pt.id],
  ];
}

describe("task comments", () => {
  it("tell the task's owner of comments, replies, edits and deletions, on every kind of task", async () => {
    const list = await tasks();
    for (const [kind, id] of list) {
      const actor = asUser(people.actor);
      const c = await addTaskComment(actor, kind, id, { body: `Note on ${kind}` });
      const reply = await addTaskComment(actor, kind, id, { body: "And more" }, c.id);
      await editTaskComment(actor, c.id, { body: `Note on ${kind}, edited` });
      await editTaskComment(actor, reply.id, { body: "And more, edited" });
      expect((await taskCommentsFor(kind, id))[0].replies.map((r) => r.body)).toEqual(["And more, edited"]);
      await deleteTaskComment(actor, c.id);
      expect(await taskCommentsFor(kind, id)).toHaveLength(0);
    }
    for (const event of EVENTS) expect(await count("owner", event), event).toBe(3);
    // The owner's own comment tells nobody.
    await addTaskComment(asUser(people.owner), list[0][0], list[0][1], { body: "Mine" });
    expect(await count("owner", "task.comment.added")).toBe(3);
    // The task's history keeps its own lines.
    expect(await db.auditLog.count({ where: { entityType: "Task", entityId: list[0][1], action: "task.created" } })).toBe(1);
  });

  it("refuse people who cannot see the record, requesters, and someone else's comment", async () => {
    const [[kind, id]] = await tasks();
    expect(await taskContext(asUser(people.outsider, []), kind, id)).toBeNull();
    expect(await taskContext(asUser(people.outsider, ALL, "REQUESTER"), kind, id)).toBeNull();
    await expect(addTaskComment(asUser(people.outsider, []), kind, id, { body: "Hi" })).rejects.toBeInstanceOf(TaskCommentError);
    const c = await addTaskComment(asUser(people.actor), kind, id, { body: "Hello" });
    // No edit right on requests: only the author may change it.
    const viewOnly: Grant[] = [{ module: "requests", action: "view", scope: "ALL" }];
    await expect(editTaskComment(asUser(people.outsider, viewOnly), c.id, { body: "Mine now" })).rejects.toThrow("only change your own");
    // A reply must be on the same task.
    const [, [kind2, id2]] = await tasks();
    await expect(addTaskComment(asUser(people.actor), kind2, id2, { body: "Wrong task" }, c.id)).rejects.toThrow("no longer exists");
  });

  it("go with the record when it is deleted", async () => {
    const [[kind, id]] = await tasks();
    await addTaskComment(asUser(people.actor), kind, id, { body: "Soon gone" });
    const task = await db.requestTask.findUniqueOrThrow({ where: { id } });
    await db.request.delete({ where: { id: task.requestId } });
    expect(await db.taskComment.count({ where: { requestTaskId: id } })).toBe(0);
  });
});
