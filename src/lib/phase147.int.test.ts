// Phase 147: a project's own schedule and closure rules (its Settings tab), each on its own and
// the way they meet: auto-close against "prevent closure", the order on closing, Restrict
// letting a reopen through, Strict after an auto-schedule move.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { copyProject } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { saveMilestone, toggleMilestone } from "@/lib/projects/milestones";
import { readRules } from "@/lib/projects/rules";
import { deleteTask, saveProject, saveProjectRule, saveTask } from "@/lib/projects/service";

const MARK = "@p147.int.test";
const P = "INTP147 ";
const day = (s: string) => new Date(`${s}T00:00:00Z`);
let actor: { id: string; name: string; type: "user" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true, milestones: { select: { id: true } } } });
  const ids = projects.flatMap((p) => [p.id, ...p.milestones.map((m) => m.id)]);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

/** A project from 10 to 20 November with the given rules on. */
async function project(name: string, rules: string[] = []) {
  const p = await saveProject(null, { title: `${P}${name}`, startDate: day("2026-11-10"), endDate: day("2026-11-20") }, actor);
  for (const r of rules) await saveProjectRule(p.id, r as never, true, actor);
  return p;
}
const reload = (id: string) => db.project.findUniqueOrThrow({ where: { id }, include: { milestones: true, tasks: { orderBy: { sortOrder: "asc" } } } });

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `lead${MARK}`, name: "P147 lead", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("schedule settings", () => {
  it("strict: turned on only when everything is inside the schedule, then keeps it so", async () => {
    const bare = await saveProject(null, { title: `${P}No dates` }, actor);
    await expect(saveProjectRule(bare.id, "strict", true, actor)).rejects.toThrow(/schedule start and end first/);

    const p = await project("Strict");
    const t = await saveTask(p.id, null, { title: "Late", startDate: day("2026-11-12"), dueDate: day("2026-11-25") }, actor);
    await saveTask(p.id, null, { title: "Half", startDate: day("2026-11-12") }, actor);
    await expect(saveProjectRule(p.id, "strict", true, actor)).rejects.toThrow(/2 milestones or tasks are outside/);
    await saveTask(p.id, t.id, { dueDate: day("2026-11-20") }, actor);
    const half = await db.projectTask.findFirstOrThrow({ where: { projectId: p.id, title: "Half" } });
    await deleteTask(p.id, half.id, actor);
    await saveProjectRule(p.id, "strict", true, actor);

    await expect(saveTask(p.id, null, { title: "Only start", startDate: day("2026-11-12") }, actor)).rejects.toThrow(/both a scheduled start and end/);
    await expect(saveTask(p.id, t.id, { dueDate: day("2026-11-21") }, actor)).rejects.toThrow(/2026-11-10 to 2026-11-20/);
    await expect(saveMilestone(p.id, null, { title: "Early", startDate: day("2026-11-09"), dueDate: day("2026-11-11") }, actor)).rejects.toThrow(/within the project schedule/);
    await expect(saveProject(p.id, { title: `${P}Strict`, endDate: day("2026-11-15") }, actor)).rejects.toThrow(/1 milestone or task would be outside/);
    await expect(saveProject(p.id, { title: `${P}Strict`, endDate: null }, actor)).rejects.toThrow(/needs a schedule start and end/);
    expect((await reload(p.id)).endDate).toEqual(day("2026-11-20"));
  });

  it("auto-schedule: a new start moves the children, each task once, and strict holds after the move", async () => {
    const p = await project("Moves", ["autoSchedule"]);
    const m = await saveMilestone(p.id, null, { title: "Build", startDate: day("2026-11-11"), dueDate: day("2026-11-14") }, actor);
    const inside = await saveTask(p.id, null, { title: "Inside", milestoneId: m.id, startDate: day("2026-11-12"), dueDate: day("2026-11-13") }, actor);
    const loose = await saveTask(p.id, null, { title: "Loose", startDate: day("2026-11-15"), dueDate: day("2026-11-16") }, actor);
    await saveProjectRule(p.id, "strict", true, actor);

    await saveProject(p.id, { title: `${P}Moves`, startDate: day("2026-11-12"), endDate: day("2026-11-25") }, actor);
    let r = await reload(p.id);
    expect([r.milestones[0].startDate, r.milestones[0].dueDate]).toEqual([day("2026-11-13"), day("2026-11-16")]);
    expect(r.tasks.map((t) => [t.title, t.startDate, t.dueDate])).toEqual([
      ["Inside", day("2026-11-14"), day("2026-11-15")],
      ["Loose", day("2026-11-17"), day("2026-11-18")],
    ]);

    await saveMilestone(p.id, m.id, { title: "Build", startDate: day("2026-11-14"), dueDate: day("2026-11-17") }, actor);
    r = await reload(p.id);
    expect(r.tasks.find((t) => t.id === inside.id)?.startDate).toEqual(day("2026-11-15"));
    expect(r.tasks.find((t) => t.id === loose.id)?.startDate).toEqual(day("2026-11-17"));

    // Moving the milestone's tasks past the project end is refused, and nothing moves.
    await expect(saveMilestone(p.id, m.id, { title: "Build", startDate: day("2026-11-24"), dueDate: day("2026-11-25") }, actor)).rejects.toThrow(/1 task outside/);
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: inside.id } })).startDate).toEqual(day("2026-11-15"));
  });

  it("aggregate effort: hours come from the tasks and cannot be typed", async () => {
    const p = await project("Effort");
    const m = await saveMilestone(p.id, null, { title: "Phase one", estimatedHours: 40 }, actor);
    await saveTask(p.id, null, { title: "A", milestoneId: m.id, estimatedHours: 3 }, actor);
    const b = await saveTask(p.id, null, { title: "B", estimatedHours: 2 }, actor);
    await saveProjectRule(p.id, "aggregateEffort", true, actor);
    let r = await reload(p.id);
    expect([r.estimatedHours, r.milestones[0].estimatedHours]).toEqual([5, 3]);

    await saveProject(p.id, { title: `${P}Effort`, estimatedHours: 99 }, actor);
    await saveMilestone(p.id, m.id, { title: "Phase one", estimatedHours: 99 }, actor);
    await saveTask(p.id, b.id, { milestoneId: m.id }, actor);
    r = await reload(p.id);
    expect([r.estimatedHours, r.milestones[0].estimatedHours]).toEqual([5, 5]);
    await deleteTask(p.id, b.id, actor);
    expect((await reload(p.id)).estimatedHours).toBe(3);
  });
});

describe("closure settings", () => {
  it("restrict: a complete item takes only a status change, and nothing is added under it", async () => {
    const p = await project("Restrict", ["restrictCompleted"]);
    const m = await saveMilestone(p.id, null, { title: "Done part" }, actor);
    const t = await saveTask(p.id, null, { title: "Finished", percent: 100 }, actor);
    await expect(saveTask(p.id, t.id, { title: "Renamed" }, actor)).rejects.toThrow(/only its progress can change/);
    await saveTask(p.id, t.id, { percent: 40 }, actor);
    await toggleMilestone(p.id, m.id, actor);
    await expect(saveTask(p.id, null, { title: "Late add", milestoneId: m.id }, actor)).rejects.toThrow(/cannot be added/);
    await expect(saveMilestone(p.id, m.id, { title: "Renamed part" }, actor)).rejects.toThrow(/only its status can change/);

    await saveProject(p.id, { title: `${P}Restrict`, statusId: "pstatus_closed" }, actor);
    await expect(saveProject(p.id, { title: `${P}Restrict renamed`, statusId: "pstatus_closed" }, actor)).rejects.toThrow(/only its status can change/);
    await expect(saveMilestone(p.id, null, { title: "Another" }, actor)).rejects.toThrow(/cannot be added to a completed project/);
    await expect(saveTask(p.id, t.id, { title: "Renamed" }, actor)).rejects.toThrow(/only its progress/);
    const back = await saveProject(p.id, { title: `${P}Restrict`, statusId: "pstatus_in_progress" }, actor);
    expect(back.statusId).toBe("pstatus_in_progress");
  });

  it("auto-close, then actual time and cost from the children; a reopen clears the actual end", async () => {
    const p = await project("Close all", ["autoClose", "actualTimeFromChildren", "actualCostOnClosure", "clearActualEndOnReopen"]);
    const m = await saveMilestone(p.id, null, { title: "Install" }, actor);
    const started = new Date("2026-10-20T09:00:00Z");
    const t1 = await saveTask(p.id, null, { title: "Cable", milestoneId: m.id, actualStart: started, additionalCost: 50 }, actor);
    // Started (by its record) after today: auto-closed, it ends when it started, never before.
    const later = new Date(Date.now() + 3 * 86_400_000);
    await saveTask(p.id, null, { title: "Test", actualStart: later }, actor);
    await db.timeEntry.create({ data: { projectId: p.id, projectTaskId: t1.id, minutes: 120, cost: 20, technicianId: actor.id } });

    // A milestone closing alone: its task closes, its hours come from the time logged on it.
    await toggleMilestone(p.id, m.id, actor);
    let r = await reload(p.id);
    expect(r.tasks.map((t) => [t.title, t.status])).toEqual([
      ["Cable", "COMPLETED"],
      ["Test", "OPEN"],
    ]);
    expect([r.milestones[0].actualStart, r.milestones[0].actualHours]).toEqual([started, 2]);
    expect(r.milestones[0].actualEnd).not.toBeNull();

    const before = Date.now();
    const closed = await saveProject(p.id, { title: `${P}Close all`, statusId: "pstatus_closed" }, actor);
    r = await reload(p.id);
    expect(r.tasks.every((t) => t.status === "COMPLETED" && t.percent === 100 && t.actualEnd)).toBe(true);
    expect(r.tasks.find((t) => t.title === "Test")?.actualEnd).toEqual(later);
    expect(closed.actualStart).toEqual(started);
    expect(closed.actualEnd).toEqual(later);
    expect(r.milestones[0].actualEnd!.getTime()).toBeLessThan(before);
    expect(Number(closed.actualCost)).toBe(70);

    const reopened = await saveProject(p.id, { title: `${P}Close all`, statusId: "pstatus_in_progress" }, actor);
    expect(reopened.actualEnd).toBeNull();
    expect(Number(reopened.actualCost)).toBe(70);
    // A task reopened loses its actual end too; the milestone as well.
    const t = await saveTask(p.id, t1.id, { percent: 50 }, actor);
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).actualEnd).toBeNull();
    await toggleMilestone(p.id, m.id, actor);
    expect((await db.projectMilestone.findUniqueOrThrow({ where: { id: m.id } })).actualEnd).toBeNull();
  });

  it("restrict with auto-close: items closed at a moment still reopen from their forms", async () => {
    const p = await project("Forms", ["restrictCompleted", "autoClose"]);
    const m = await saveMilestone(p.id, null, { title: "Fit-out", startDate: day("2026-11-11"), dueDate: day("2026-11-12") }, actor);
    const t = await saveTask(p.id, null, { title: "Paint", milestoneId: m.id }, actor);
    await saveProject(p.id, { title: `${P}Forms`, statusId: "pstatus_closed" }, actor);
    await saveProject(p.id, { title: `${P}Forms`, statusId: "pstatus_in_progress" }, actor);
    const closed = await db.projectMilestone.findUniqueOrThrow({ where: { id: m.id } });
    const task = await db.projectTask.findUniqueOrThrow({ where: { id: t.id } });
    expect([closed.done, task.status]).toEqual([true, "COMPLETED"]);
    // As the milestone form posts them: dates as days, only the status changed.
    const asDay = (d: Date | null) => (d ? day(d.toISOString().slice(0, 10)) : null);
    await saveMilestone(
      p.id,
      m.id,
      { title: "Fit-out", startDate: closed.startDate, dueDate: closed.dueDate, actualStart: asDay(closed.actualStart), actualEnd: asDay(closed.actualEnd), statusId: "pstatus_open" },
      actor,
    );
    expect((await db.projectMilestone.findUniqueOrThrow({ where: { id: m.id } })).done).toBe(false);
    // As the task form posts them: times to the minute, only the progress changed.
    const toMinute = new Date(Math.floor(task.actualEnd!.getTime() / 60_000) * 60_000);
    expect((await saveTask(p.id, t.id, { title: "Paint", actualEnd: toMinute, percent: 0 }, actor)).id).toBe(t.id);
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("OPEN");
  });

  it("prevent closure turns auto-close off, and stops a close while anything is open", async () => {
    const p = await project("Prevent", ["autoClose"]);
    await saveProjectRule(p.id, "preventOpenClosure", true, actor);
    const rules = readRules((await reload(p.id)).settings);
    expect([rules.preventOpenClosure, rules.autoClose]).toEqual([true, false]);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: p.id, action: "project.settings" }, orderBy: { createdAt: "desc" } });
    expect(log.changes).toEqual({ detail: "Turned on: Prevent closure with open child entities. Turned off: Auto-close child entities" });

    const m = await saveMilestone(p.id, null, { title: "Open part" }, actor);
    const t = await saveTask(p.id, null, { title: "Open task", milestoneId: m.id }, actor);
    await expect(toggleMilestone(p.id, m.id, actor)).rejects.toThrow(/1 open/);
    await expect(saveProject(p.id, { title: `${P}Prevent`, statusId: "pstatus_closed" }, actor)).rejects.toThrow(/2 open/);
    // With the task and the milestone closed, the project closes.
    await saveTask(p.id, t.id, { percent: 100 }, actor);
    await toggleMilestone(p.id, m.id, actor);
    expect((await saveProject(p.id, { title: `${P}Prevent`, statusId: "pstatus_closed" }, actor)).statusId).toBe("pstatus_closed");
  });

  it("an unchanged cost is no change: Restrict lets the form's reopen through, history stays quiet", async () => {
    const p = await saveProject(null, { title: `${P}Costed`, estimatedCost: 1500.5 }, actor);
    await saveProjectRule(p.id, "restrictCompleted", true, actor);
    await saveProject(p.id, { title: `${P}Costed`, estimatedCost: 1500.5, statusId: "pstatus_closed" }, actor);
    await saveProject(p.id, { title: `${P}Costed`, estimatedCost: 1500.5, statusId: "pstatus_in_progress" }, actor);
    const logs = await db.auditLog.findMany({ where: { entityId: p.id, action: "project.updated" } });
    expect(logs.flatMap((l) => (l.changes as { changes: { field: string }[] }).changes.map((c) => c.field))).toEqual(["statusId", "statusId"]);
  });

  it("a copy keeps the settings", async () => {
    const p = await project("Original", ["strict", "aggregateEffort"]);
    const copy = await copyProject(p.id, actor, { title: `${P}Copy` });
    expect(readRules((await reload(copy.id)).settings)).toMatchObject({ strict: true, aggregateEffort: true, autoClose: false });
  });
});
