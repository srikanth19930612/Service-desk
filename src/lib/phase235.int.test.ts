// Phase 235: a project's Tasks tab's Worklog timer column and sort, on real tasks and timers: who is
// timing each task (started through the task page's own timer), worded for the viewer, and the
// tasks sorted by how many are timing them, none last.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { sortTasks } from "@/lib/projects/board";
import { saveProject, saveTask } from "@/lib/projects/service";
import { projectTaskTimers } from "@/lib/projects/task-timers";
import { workingOf, workingText } from "@/lib/requests/worklog-timer";
import { startTaskTimer, stopTaskTimer } from "@/lib/tasks/operations";

const MARK = "@p235.int.test";
const P = "INTP235 ";
const ids: Record<string, string> = {};
const people: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.taskTimer.deleteMany({ where: { userId: { in: uids } } });
  await db.worklog.deleteMany({ where: { technicianId: { in: uids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: projects.map((p) => p.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: projects.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  for (const key of ["ann", "zed", "kim"]) {
    people[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `${key} P235`, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } })).id;
  }
  const actor = { id: people.ann, name: "ann P235", type: "user" as const };
  const project = await saveProject(null, { title: `${P}Office move`, ownerId: people.ann }, actor);
  for (const key of ["pack", "wire", "label"]) ids[key] = (await saveTask(project.id, null, { title: `${P}${key}` }, actor)).id;
  // Ann and Zed time "wire", Kim times "pack"; nobody times "label".
  for (const [who, task] of [["ann", "wire"], ["zed", "wire"], ["kim", "pack"]] as const) await startTaskTimer((await loadUserContext(people[who]))!, "project", ids[task]);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a project's Tasks tab: Worklog timer", () => {
  it("knows who is timing each task", async () => {
    const timers = await projectTaskTimers(Object.values(ids));
    expect([...(timers.get(ids.wire) ?? [])].sort()).toEqual([people.ann, people.zed].sort());
    expect(timers.get(ids.pack)).toEqual([people.kim]);
    expect(timers.has(ids.label)).toBe(false);
    expect((await projectTaskTimers([])).size).toBe(0);
  });

  it("words it for the viewer, as the request list does", async () => {
    const timers = await projectTaskTimers(Object.values(ids));
    const asAnn = workingOf(timers.get(ids.wire) ?? [], people.ann);
    expect(workingText(asAnn.mine, asAnn.others, "task")).toBe("I and one other technician are working on this task");
    const asKim = workingOf(timers.get(ids.wire) ?? [], people.kim);
    expect([asKim.count, workingText(asKim.mine, asKim.others, "task")]).toEqual([2, "2 technicians are working on this task"]);
  });

  it("sorts the tasks by how many are timing them, none last, and follows a stopped timer", async () => {
    const load = async () => {
      const timers = await projectTaskTimers(Object.values(ids));
      const tasks = await db.projectTask.findMany({ where: { id: { in: Object.values(ids) } }, select: { id: true, title: true, createdAt: true } });
      return tasks.map((t, i) => ({
        ...t,
        ownerId: null,
        milestoneId: null,
        priorityId: null,
        status: "OPEN",
        percent: 0,
        sortOrder: i,
        startDate: null,
        dueDate: null,
        actualStart: null,
        actualEnd: null,
        additionalCost: null,
        timers: timers.get(t.id) ?? [],
      }));
    };
    const name = (rows: { title: string }[]) => rows.map((r) => r.title.slice(P.length));
    expect(name(sortTasks(await load(), "worklogTimer", true))).toEqual(["wire", "pack", "label"]);
    expect(name(sortTasks(await load(), "worklogTimer"))).toEqual(["pack", "wire", "label"]);
    // Kim stops: nobody times "pack" now, so it goes with "label", after "wire".
    await stopTaskTimer((await loadUserContext(people.kim))!, "project", ids.pack);
    const after = name(sortTasks(await load(), "worklogTimer", true));
    expect(after[0]).toBe("wire");
    expect(after.slice(1).sort()).toEqual(["label", "pack"]);
  });
});
