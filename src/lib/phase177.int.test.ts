// Phase 177: a project's task dependency diagram, from real milestones, tasks and dependencies,
// narrowed to what the person's project role shows them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { projectDependencies } from "@/lib/projects/dependency-data";
import { addMilestone } from "@/lib/projects/milestones";
import { saveProject, saveTask, type Actor } from "@/lib/projects/service";

const MARK = "@p177.int.test";
const P = "INTP177 ";
let admin: Actor;
let lead: Actor;
let projectId = "";
const task: Record<string, string> = {};

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const all: Grant[] = [
  { module: "projects", action: "view", scope: "ALL" },
  { module: "projects", action: "edit", scope: "ALL" },
];
const as = (a: Actor, grants: Grant[] = all) => ({ id: a.id, name: a.name, grants, groupIds: [], siteIds: [] });

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P177 ${n}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" };
  };
  admin = await mk("admin");
  lead = await mk("lead");
  projectId = (await saveProject(null, { title: `${P}Data centre move` }, admin)).id;
  // A milestone lead who sees only their own milestones and the tasks under them.
  const role = await db.projectRole.create({ data: { name: `${P}Milestone lead`, visibility: "MILESTONES", permissions: { projects: { view: true }, milestones: { view: true, edit: true }, tasks: { view: true } } } });
  await db.projectMember.create({ data: { projectId, userId: lead.id, roleId: role.id } });
  const racks = await addMilestone(projectId, "Racks", null, admin, lead.id);
  const servers = await addMilestone(projectId, "Servers", null, admin);
  const add = async (title: string, milestoneId: string | null) => (task[title] = (await saveTask(projectId, null, { title, milestoneId }, admin)).id);
  await add("Order racks", racks.id);
  await add("Fit racks", racks.id);
  await add("Move servers", servers.id);
  await add("Hand over", null);
  const link = (taskId: string, dependsOnId: string) => db.projectTaskLink.create({ data: { taskId, dependsOnId } });
  await link(task["Fit racks"], task["Order racks"]);
  await link(task["Move servers"], task["Fit racks"]);
  await link(task["Hand over"], task["Move servers"]);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the task dependency diagram", () => {
  it("lays out the project, its milestones and a chain of tasks", async () => {
    const data = await projectDependencies(as(admin), projectId);
    expect(data?.title).toBe(`${P}Data centre move`);
    const col = Object.fromEntries(data!.graph.nodes.map((n) => [n.label, n.col]));
    expect(col).toEqual({ [`${P}Data centre move`]: 0, Racks: 1, Servers: 1, "Order racks": 2, "Fit racks": 3, "Move servers": 4, "Hand over": 5 });
    const label = new Map(data!.graph.nodes.map((n) => [n.id, n.label]));
    expect(data!.graph.edges.filter((e) => e.kind === "dependsOn").map((e) => `${label.get(e.from)} > ${label.get(e.to)}`)).toEqual([
      "Order racks > Fit racks",
      "Fit racks > Move servers",
      "Move servers > Hand over",
    ]);
    // Only Order racks, which waits on nothing, hangs from its milestone.
    expect(data!.graph.edges.filter((e) => e.kind === "member").map((e) => label.get(e.to))).toEqual(["Racks", "Servers", "Order racks"]);
  });

  it("shows a milestone lead only their milestone and its tasks", async () => {
    const data = await projectDependencies(as(lead, [{ module: "projects", action: "view", scope: "OWN" }]), projectId);
    expect(data!.graph.nodes.map((n) => n.label).sort()).toEqual([`${P}Data centre move`, "Fit racks", "Order racks", "Racks"].sort());
    expect(data!.graph.edges.filter((e) => e.kind === "dependsOn")).toHaveLength(1);
  });

  it("is not there for someone who may not see the project", async () => {
    const outsider = await db.user.create({ data: { email: `outsider${MARK}`, name: "P177 outsider", userType: "TECHNICIAN" } });
    expect(await projectDependencies({ id: outsider.id, grants: [{ module: "projects", action: "view", scope: "OWN" }], groupIds: [], siteIds: [] }, projectId)).toBeNull();
  });
});
