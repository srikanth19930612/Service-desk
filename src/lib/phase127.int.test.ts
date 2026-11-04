// Phase 127: projects and milestones that started a release. Linking and unlinking write the
// release's and the project's history and tell the release engineer and the project's (or
// milestone's) owner; a link that is not there cannot be removed.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { saveProject } from "@/lib/projects/service";
import { linkReleaseMilestone, linkReleaseProject, unlinkReleaseMilestone, unlinkReleaseProject } from "@/lib/record-links";
import { createRelease, ReleaseError } from "@/lib/releases/service";

const MARK = "@p127.int.test";
const P = "INTP127 ";
const ids: Record<string, string> = {};
const actor = (key: string) => ({ id: ids[key], name: `P127 ${key}`, type: "user" as const });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const entities = [...projects.map((p) => p.id), ...releases.map((r) => r.id)];
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: entities } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: entities } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const key of ["actor", "engineer", "owner", "lead"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P127 ${key}`, userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("projects and milestones that started a release", () => {
  it("are linked and unlinked, with history on both sides and mails to the people concerned", async () => {
    const project = await saveProject(null, { title: `${P}Rollout`, ownerId: ids.owner }, actor("owner"));
    const milestone = await db.projectMilestone.create({ data: { projectId: project.id, title: `${P}Pilot`, ownerId: ids.lead } });
    const release = await createRelease({ title: `${P}Release` }, actor("actor"));
    await db.release.update({ where: { id: release.id }, data: { engineerId: ids.engineer } });

    await linkReleaseProject(release.id, project.id, actor("actor"));
    await linkReleaseMilestone(release.id, milestone.id, actor("actor"));
    expect(await db.releaseProjectLink.count({ where: { releaseId: release.id, projectId: project.id } })).toBe(1);
    expect(await db.releaseMilestoneLink.count({ where: { releaseId: release.id, milestoneId: milestone.id } })).toBe(1);
    // Linking again changes nothing.
    await linkReleaseProject(release.id, project.id, actor("actor"));
    expect(await db.releaseProjectLink.count({ where: { releaseId: release.id } })).toBe(1);

    const releaseLog = (await db.auditLog.findMany({ where: { entityId: release.id }, select: { action: true } })).map((l) => l.action);
    expect(releaseLog).toContain("release.project_linked");
    expect(releaseLog).toContain("release.milestone_linked");
    const projectLog = (await db.auditLog.findMany({ where: { entityId: project.id }, select: { action: true } })).map((l) => l.action);
    expect(projectLog).toContain("project.release_linked");
    expect(projectLog).toContain("project.milestone_release_linked");
    // The engineer and the project's owner hear of the project; the engineer and the milestone's owner of the milestone.
    const mails = await db.emailMessage.findMany({ where: { entityId: release.id }, select: { toAddresses: true, subject: true } });
    const to = (who: string) => mails.filter((m) => m.toAddresses.includes(`${who}${MARK}`)).map((m) => m.subject);
    expect(to("engineer").some((s) => s.includes("project"))).toBe(true);
    expect(to("owner").some((s) => s.includes("project"))).toBe(true);
    expect(to("lead").some((s) => s.includes("milestone"))).toBe(true);
    expect(to("actor")).toEqual([]);

    await unlinkReleaseMilestone(release.id, milestone.id, actor("actor"));
    await unlinkReleaseProject(release.id, project.id, actor("actor"));
    expect(await db.releaseProjectLink.count({ where: { releaseId: release.id } })).toBe(0);
    expect(await db.releaseMilestoneLink.count({ where: { releaseId: release.id } })).toBe(0);
    await expect(unlinkReleaseProject(release.id, project.id, actor("actor"))).rejects.toBeInstanceOf(ReleaseError);
    // A deleted project cannot start a release.
    await db.project.update({ where: { id: project.id }, data: { isDeleted: true } });
    await expect(linkReleaseProject(release.id, project.id, actor("actor"))).rejects.toBeInstanceOf(ReleaseError);
  });
});
