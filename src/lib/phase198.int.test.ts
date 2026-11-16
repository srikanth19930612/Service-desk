// Phase 198: Add task from template on problems, changes and releases, as in the reference: the task
// templates offered for each kind of record, tasks made from the ticked ones through the record's own
// task save, each remembering its template (its page shows it), for someone who may add its tasks.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createProblem, trashProblem } from "@/lib/problems/service";
import { createRelease } from "@/lib/releases/service";
import { taskContext } from "@/lib/tasks/context";
import { addWorkTasksFromTemplates, workTaskTemplates } from "@/lib/work/task-templates";

const MARK = "@p198.int.test";
const P = "INTP198 ";
type Person = { id: string; name: string; email: string };
const people = {} as Record<"tech" | "reader", Person>;
const tpl = {} as Record<"all" | "problems" | "changes" | "off" | "requests", string>;
const ids = {} as Record<"problem" | "change" | "release", string>;
const MODULES = ["problems", "changes", "releases"];
const grants = (actions: string[]): Grant[] => MODULES.flatMap((module) => actions.map((action) => ({ module, action, scope: "ALL" as const })));
const as = (p: Person, g: Grant[]): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants: g });
const tech = () => as(people.tech, grants(["view", "edit", "create", "delete"]));
const reader = () => as(people.reader, grants(["view"]));
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const recordIds = [...problems, ...changes, ...releases].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: recordIds } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: recordIds } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const template = (name: string, modules: string[], extra: Record<string, unknown> = {}) =>
  db.taskTemplate.create({ data: { name: `${P}${name}`, title: `${P}${name} task`, modules, sortOrder: 9000, ...extra } }).then((t) => t.id);
const ours = (rows: { name: string }[]) => rows.map((r) => r.name).filter((n) => n.startsWith(P)).map((n) => n.slice(P.length));
const tasksOf = (where: Record<string, string>) =>
  db.workTask.findMany({ where, orderBy: { createdAt: "asc" }, select: { id: true, title: true, templateId: true, dueAt: true, estimatedMinutes: true, additionalCost: true, ownerId: true, stage: true } });

beforeAll(async () => {
  await cleanup();
  for (const n of ["tech", "reader"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P198 ${n}`, userType: "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, email: u.email };
  }
  tpl.all = await template("Restore backup", [], { description: "From last night", dueInHours: 24, estimatedMinutes: 90, additionalCost: 15 });
  tpl.problems = await template("Find root cause", ["PROBLEM"]);
  tpl.changes = await template("Plan rollback", ["CHANGE", "RELEASE"]);
  tpl.off = await template("Retired", [], { isActive: false });
  tpl.requests = await template("Reset password", ["REQUEST"]);
  const actor = actorOf(people.tech);
  ids.problem = (await createProblem({ title: `${P}Printers jam` }, actor)).id;
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  ids.change = (await createChange({ title: `${P}New switch`, workflowId: standard }, actor, { canChooseWorkflow: true })).change.id;
  ids.release = (await createRelease({ title: `${P}Storage release` }, actor)).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the templates each kind of record offers", () => {
  it("are those switched on for its module or for every module, in Setup order (then by name)", async () => {
    expect(ours(await workTaskTemplates("problem"))).toEqual(["Find root cause", "Restore backup"]);
    expect(ours(await workTaskTemplates("change"))).toEqual(["Plan rollback", "Restore backup"]);
    expect(ours(await workTaskTemplates("release"))).toEqual(["Plan rollback", "Restore backup"]);
  });
});

describe("Add task from template", () => {
  it("makes a task of each ticked template the record offers, remembering it, with the history", async () => {
    const before = Date.now();
    // A template the problem does not offer is left out.
    expect(await addWorkTasksFromTemplates(tech(), "problem", ids.problem, [tpl.all, tpl.problems, tpl.changes])).toEqual({ added: 2, path: expect.stringMatching(/^\/problems\/\d+$/) });
    const tasks = await tasksOf({ problemId: ids.problem });
    // In the templates' Setup order.
    expect(tasks.map((t) => [t.title, t.templateId])).toEqual([
      [`${P}Find root cause task`, tpl.problems],
      [`${P}Restore backup task`, tpl.all],
    ]);
    const restore = tasks[1];
    expect(restore.ownerId).toBeNull();
    expect(restore.stage).toBeNull();
    expect(restore.estimatedMinutes).toBe(90);
    expect(Number(restore.additionalCost)).toBe(15);
    const due = restore.dueAt!.getTime() - before;
    expect(due).toBeGreaterThanOrEqual(24 * 3_600_000 - 1000);
    expect(due).toBeLessThan(24 * 3_600_000 + 60_000);
    expect(await db.auditLog.count({ where: { entityType: "Problem", entityId: ids.problem, action: "task.created" } })).toBe(2);
    // The task's page names its template.
    const ctx = await taskContext(tech(), "work", restore.id);
    expect((ctx?.row as { template?: { name: string } | null }).template?.name).toBe(`${P}Restore backup`);
  });

  it("works on changes and releases too, with their own templates", async () => {
    expect(await addWorkTasksFromTemplates(tech(), "change", ids.change, [tpl.changes, tpl.problems])).toEqual({ added: 1, path: expect.stringMatching(/^\/changes\/\d+$/) });
    expect((await tasksOf({ changeId: ids.change })).map((t) => t.templateId)).toEqual([tpl.changes]);
    expect(await addWorkTasksFromTemplates(tech(), "release", ids.release, [tpl.all, tpl.changes])).toEqual({ added: 2, path: expect.stringMatching(/^\/releases\/\d+$/) });
    expect((await tasksOf({ releaseId: ids.release })).map((t) => t.templateId)).toEqual([tpl.changes, tpl.all]);
  });

  it("is refused without the right to add tasks, without a choice, or with only templates not offered", async () => {
    expect(await addWorkTasksFromTemplates(reader(), "problem", ids.problem, [tpl.all])).toEqual({ error: "You cannot add tasks to this record." });
    expect(await addWorkTasksFromTemplates(tech(), "problem", ids.problem, [])).toEqual({ error: "Select at least one task template." });
    expect(await addWorkTasksFromTemplates(tech(), "problem", ids.problem, Array.from({ length: 21 }, (_, i) => `t${i}`))).toEqual({ error: "Select at most 20 task templates at a time." });
    expect(await addWorkTasksFromTemplates(tech(), "problem", ids.problem, [tpl.off, tpl.requests, "no-such-template"])).toEqual({ error: "Those task templates are no longer available." });
    expect(await addWorkTasksFromTemplates(tech(), "project" as never, ids.problem, [tpl.all])).toEqual({ error: "Tasks cannot be added here." });
    expect(await addWorkTasksFromTemplates(tech(), "problem", "no-such-problem", [tpl.all])).toEqual({ error: "You cannot add tasks to this record." });
    expect(await tasksOf({ problemId: ids.problem })).toHaveLength(2);
  });

  it("adds nothing to a problem in the trash", async () => {
    const { id } = await createProblem({ title: `${P}Old printer` }, actorOf(people.tech));
    await trashProblem(id, actorOf(people.tech));
    expect(await addWorkTasksFromTemplates(tech(), "problem", id, [tpl.all])).toEqual({ error: "You cannot add tasks to this record." });
    expect(await tasksOf({ problemId: id })).toEqual([]);
  });

  it("keeps the tasks when their template is deleted, without its name", async () => {
    await db.taskTemplate.delete({ where: { id: tpl.problems } });
    const tasks = await tasksOf({ problemId: ids.problem });
    expect(tasks.map((t) => t.templateId)).toEqual([null, tpl.all]);
  });
});
