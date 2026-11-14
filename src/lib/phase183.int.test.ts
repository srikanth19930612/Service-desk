// Phase 183: the task dependency rule on request, change and project tasks: a task is not closed
// while a task it waits on is open, by any of the ways a person closes it; a canceled one no longer
// holds it back, starting early stays allowed, and the system is not held back.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { moveBoardTask } from "@/lib/projects/board-move";
import { saveProject, saveTask as saveProjectTask } from "@/lib/projects/service";
import { bulkProjectTasks } from "@/lib/projects/task-bulk";
import { saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { createRequest, SYSTEM_ACTOR } from "@/lib/requests/service";
import type { TaskPageKind } from "@/lib/tasks/context";
import { addTaskLink, closeTask } from "@/lib/tasks/operations";
import { addTask, setTaskStatus } from "@/lib/work/items";

const MARK = "@p183.int.test";
const P = "INTP183 ";
let me: CurrentUser;
const ALL: Grant[] = ["requests", "changes", "projects"].flatMap((module) => (["view", "edit", "create", "delete"] as const).map((action) => ({ module, action, scope: "ALL" as const })));
const actor = () => ({ id: me.id, name: me.name, type: "user" as const });
const statusOf = async (kind: TaskPageKind, id: string) =>
  (kind === "request" ? await db.requestTask.findUniqueOrThrow({ where: { id } }) : kind === "project" ? await db.projectTask.findUniqueOrThrow({ where: { id } }) : await db.workTask.findUniqueOrThrow({ where: { id } })).status;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...reqs, ...changes, ...projects].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P183 Tech", userType: "TECHNICIAN" } });
  me = { id: u.id, email: u.email, name: u.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants: ALL };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** Three tasks of one record of each kind: "last" waits on "first" and "second". */
async function chains(): Promise<{ kind: TaskPageKind; recordId: string; first: string; second: string; last: string; names: string[] }[]> {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId: me.id }, actor(), { source: "console" });
  const [r1, r2, r3] = [await saveRequestTask(r.id, null, { title: "Order toner" }, actor()), await saveRequestTask(r.id, null, { title: "Order drum" }, actor()), await saveRequestTask(r.id, null, { title: "Fit both" }, actor())];
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const { change } = await createChange({ title: `${P}Upgrade`, workflowId: standard }, actor(), { canChooseWorkflow: true });
  const owner = { kind: "change" as const, id: change.id };
  const [w1, w2, w3] = [await addTask(owner, { title: "Back up" }, actor()), await addTask(owner, { title: "Test restore" }, actor()), await addTask(owner, { title: "Patch" }, actor())];
  const p = await saveProject(null, { title: `${P}Rollout`, ownerId: me.id }, actor());
  const [p1, p2, p3] = [await saveProjectTask(p.id, null, { title: "Order laptops" }, actor()), await saveProjectTask(p.id, null, { title: "Order docks" }, actor()), await saveProjectTask(p.id, null, { title: "Hand out" }, actor())];
  const out = [
    { kind: "request" as const, recordId: r.id, first: r1.id, second: r2.id, last: r3.id, names: ["Order toner", "Order drum"] },
    { kind: "work" as const, recordId: change.id, first: w1.id, second: w2.id, last: w3.id, names: ["Back up", "Test restore"] },
    { kind: "project" as const, recordId: p.id, first: p1.id, second: p2.id, last: p3.id, names: ["Order laptops", "Order docks"] },
  ];
  for (const c of out) {
    await addTaskLink(me, c.kind, c.last, c.first);
    await addTaskLink(me, c.kind, c.last, c.second);
  }
  return out;
}

describe("a task that waits on others", () => {
  it("is not closed while they are open, and is once they are closed or canceled", async () => {
    for (const c of await chains()) {
      await expect(closeTask(me, c.kind, c.last)).rejects.toThrow(`This task waits on "${c.names[0]}" and "${c.names[1]}", which are still open.`);
      expect(await statusOf(c.kind, c.last)).not.toBe("COMPLETED");
      await closeTask(me, c.kind, c.first);
      // One left: named alone.
      await expect(closeTask(me, c.kind, c.last)).rejects.toThrow(`This task waits on "${c.names[1]}", which is still open. Close it first`);
      // The other canceled: it no longer holds it back.
      if (c.kind === "request") await saveRequestTask(c.recordId, c.second, { title: c.names[1], status: "CANCELED" }, actor());
      else if (c.kind === "work") await setTaskStatus({ kind: "change", id: c.recordId }, c.second, "CANCELED", actor());
      else await db.projectTask.update({ where: { id: c.second }, data: { status: "CANCELED" } });
      await closeTask(me, c.kind, c.last);
      expect(await statusOf(c.kind, c.last)).toBe("COMPLETED");
    }
  });

  it("may still be started early, and the system is not held back", async () => {
    const [request, work, project] = await chains();
    await setTaskStatus({ kind: "change", id: work.recordId }, work.last, "IN_PROGRESS", actor());
    expect(await statusOf("work", work.last)).toBe("IN_PROGRESS");
    await saveProjectTask(project.recordId, project.last, { percent: 30 }, actor());
    expect(await statusOf("project", project.last)).toBe("IN_PROGRESS");
    await saveRequestTask(request.recordId, request.last, { title: "Fit both", status: "COMPLETED" }, SYSTEM_ACTOR);
    expect(await statusOf("request", request.last)).toBe("COMPLETED");
  });

  it("is held back on every way a project task closes: its form, the board and the Tasks tab", async () => {
    const [, , project] = await chains();
    const form = saveProjectTask(project.recordId, project.last, { percent: 100 }, actor());
    await expect(form).rejects.toMatchObject({ fieldErrors: { percent: [expect.stringContaining('waits on "Order laptops" and "Order docks"')] } });
    await expect(moveBoardTask(me, project.recordId, project.last, "status", "COMPLETED")).rejects.toThrow("which are still open");
    // Selected before the task it waits on, it is tried again once that one closes; the other still holds it back.
    expect(await bulkProjectTasks(me, project.recordId, [project.last, project.first], "close", null)).toEqual({
      ok: true,
      message: '1 task(s) closed. 1 could not be closed: This task waits on "Order docks", which is still open. Close it first, or remove it from the task\'s dependencies.',
    });
    expect(await statusOf("project", project.last)).toBe("OPEN");
    // The whole chain selected, in any order: all of it closes.
    expect(await bulkProjectTasks(me, project.recordId, [project.last, project.second], "close", null)).toEqual({ ok: true, message: "2 task(s) closed." });
    expect(await statusOf("project", project.last)).toBe("COMPLETED");
  });
});
