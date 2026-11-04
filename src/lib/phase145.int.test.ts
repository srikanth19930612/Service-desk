// Phase 145: the Project Gantt chart shows each person only the milestones and tasks their
// project role lets them see, as the project itself does.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { ganttProjects } from "@/lib/projects/gantt-data";
import { addMilestone } from "@/lib/projects/milestones";
import { saveProject, saveTask, setMember } from "@/lib/projects/service";

const MARK = "@p145.int.test";
const P = "INTP145 ";
type Person = { id: string; name: string };
const people: Record<string, Person> = {};
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const view: Grant[] = [{ module: "projects", action: "view", scope: "OWN" }];
const all: Grant[] = (["view", "create", "edit", "delete"] as const).map((action) => ({ module: "projects", action, scope: "ALL" }));
const scoped = (p: Person, grants: Grant[]) => ({ id: p.id, name: p.name, grants, groupIds: [], siteIds: [] });
const ops = { view: true, add: false, edit: false, delete: false, full: false };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true, milestones: { select: { id: true } }, tasks: { select: { id: true } } } });
  const ids = projects.flatMap((p) => [p.id, ...p.milestones.map((m) => m.id), ...p.tasks.map((t) => t.id)]);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

let projectId = "";
beforeAll(async () => {
  await cleanup();
  for (const name of ["manager", "leader", "doer", "outsider"]) {
    const u = await db.user.create({ data: { email: `${name}${MARK}`, name: `P145 ${name}`, userType: "TECHNICIAN" } });
    people[name] = { id: u.id, name: u.name };
  }
  const tasksOnly = await db.projectRole.create({ data: { name: `${P}Doer`, visibility: "TASKS", permissions: { projects: ops, milestones: ops, tasks: ops } } });
  const p = await saveProject(null, { title: `${P}Rollout`, ownerId: people.manager.id }, actorOf(people.manager));
  projectId = p.id;
  await setMember(p.id, people.leader.id, "prole_leader", actorOf(people.manager));
  await setMember(p.id, people.doer.id, tasksOnly.id, actorOf(people.manager));
  const led = await addMilestone(p.id, `${P}Led`, null, actorOf(people.manager), people.leader.id);
  const other = await addMilestone(p.id, `${P}Other`, null, actorOf(people.manager), people.manager.id);
  await saveTask(p.id, null, { title: `${P}Under led`, milestoneId: led.id, ownerId: people.manager.id }, actorOf(people.manager));
  await saveTask(p.id, null, { title: `${P}Under other`, milestoneId: other.id, ownerId: people.manager.id }, actorOf(people.manager));
  await saveTask(p.id, null, { title: `${P}Doer's own`, milestoneId: other.id, ownerId: people.doer.id }, actorOf(people.manager));
  // The leader's own task under a milestone they do not lead: the chart hangs it under the project.
  await saveTask(p.id, null, { title: `${P}Leader's own`, milestoneId: other.id, ownerId: people.leader.id }, actorOf(people.manager));
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const seen = async (who: Person, grants: Grant[]) => {
  const { projects } = await ganttProjects(scoped(who, grants), { view: "all", projectIds: [projectId] });
  const p = projects.find((x) => x.id === projectId);
  return p ? { milestones: p.milestones.map((m) => m.title.slice(P.length)).sort(), tasks: p.tasks.map((t) => t.title.slice(P.length)).sort() } : null;
};

describe("the Gantt chart's rows", () => {
  it("show the manager everything", async () => {
    expect(await seen(people.manager, view)).toEqual({ milestones: ["Led", "Other"], tasks: ["Doer's own", "Leader's own", "Under led", "Under other"] });
  });

  it("show a team leader their milestones, those milestones' tasks and their own tasks", async () => {
    expect(await seen(people.leader, view)).toEqual({ milestones: ["Led"], tasks: ["Leader's own", "Under led"] });
  });

  it("show a member limited to tasks only their own tasks, under the milestones as on the project", async () => {
    expect(await seen(people.doer, view)).toEqual({ milestones: ["Led", "Other"], tasks: ["Doer's own"] });
  });

  it("leave out projects a person is not part of, unless they see all projects", async () => {
    expect(await seen(people.outsider, view)).toBeNull();
    expect((await seen(people.outsider, all))?.tasks).toHaveLength(4);
  });
});
