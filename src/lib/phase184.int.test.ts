// Phase 184: Detach on a milestone page's Associated release: by people who may edit the milestone
// and see the release, with the release's history; nobody else.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { addMilestone } from "@/lib/projects/milestones";
import { detachMilestoneRelease } from "@/lib/projects/milestone-release";
import { saveProject, type Actor } from "@/lib/projects/service";
import { linkReleaseMilestone } from "@/lib/record-links";
import { createRelease } from "@/lib/releases/service";

const MARK = "@p184.int.test";
const P = "INTP184 ";
const who = {} as Record<"admin" | "lead" | "watcher", Actor>;
let projectId = "";
let releaseId = "";
const ms = {} as Record<"racks" | "servers", string>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...projects, ...releases].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const grants = (releases: boolean): Grant[] => [
  { module: "projects", action: "view", scope: "OWN" },
  { module: "projects", action: "edit", scope: "OWN" },
  ...(releases ? [{ module: "releases", action: "view", scope: "ALL" as const }] : []),
];
const as = (a: Actor, g: Grant[]): CurrentUser => ({ id: a.id, name: a.name, email: `${a.id}${MARK}`, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants: g });
const ops = (o: Partial<Record<"view" | "add" | "edit" | "delete" | "full", boolean>>) => ({ view: false, add: false, edit: false, delete: false, full: false, ...o });
const linked = () => db.releaseMilestoneLink.count({ where: { releaseId, milestoneId: ms.racks } });

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "lead", "watcher"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P184 ${n}`, userType: "TECHNICIAN" } });
    who[n] = { id: u.id, name: u.name, type: "user" };
  }
  projectId = (await saveProject(null, { title: `${P}Data centre move`, ownerId: who.admin.id }, who.admin)).id;
  const lead = await db.projectRole.create({ data: { name: `${P}Milestone lead`, visibility: "MILESTONES", permissions: { projects: ops({ view: true }), milestones: ops({ view: true, edit: true }), tasks: ops({ view: true }) } } });
  const watcher = await db.projectRole.create({ data: { name: `${P}Watcher`, visibility: "PROJECTS", permissions: { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({ view: true }) } } });
  await db.projectMember.createMany({
    data: [
      { projectId, userId: who.lead.id, roleId: lead.id },
      { projectId, userId: who.watcher.id, roleId: watcher.id },
    ],
  });
  ms.racks = (await addMilestone(projectId, "Racks", null, who.admin, who.lead.id)).id;
  ms.servers = (await addMilestone(projectId, "Servers", null, who.admin)).id;
  releaseId = (await createRelease({ title: `${P}Rack firmware` }, who.admin)).id;
  await linkReleaseMilestone(releaseId, ms.racks, who.admin);
  await linkReleaseMilestone(releaseId, ms.servers, who.admin);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("Detach on a milestone's Associated release", () => {
  it("is refused to people who may not edit the milestone, or may not see the release", async () => {
    expect(await detachMilestoneRelease(as(who.watcher, grants(true)), projectId, ms.racks, releaseId)).toEqual({ error: "You cannot detach this release." });
    expect(await detachMilestoneRelease(as(who.lead, grants(false)), projectId, ms.racks, releaseId)).toEqual({ error: "You cannot detach this release." });
    // The lead sees only their own milestone.
    expect(await detachMilestoneRelease(as(who.lead, grants(true)), projectId, ms.servers, releaseId)).toEqual({ error: "You cannot detach this release." });
    expect(await linked()).toBe(1);
  });

  it("takes the release off the milestone, with the release's history, and only once", async () => {
    expect(await detachMilestoneRelease(as(who.lead, grants(true)), projectId, ms.racks, releaseId)).toEqual({ ok: true });
    expect(await linked()).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: releaseId, action: "release.milestone_unlinked", actorId: who.lead.id } })).toBe(1);
    // The other milestone keeps its link.
    expect(await db.releaseMilestoneLink.count({ where: { releaseId, milestoneId: ms.servers } })).toBe(1);
    expect(await detachMilestoneRelease(as(who.lead, grants(true)), projectId, ms.racks, releaseId)).toEqual({ error: "That milestone is not linked." });
  });
});
