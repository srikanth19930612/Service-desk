// Phase 148: the side panel's association counts (releases only where the person may see them)
// and the actual end that completing a task or closing a milestone now records.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { saveMilestone, toggleMilestone } from "@/lib/projects/milestones";
import { associationCounts } from "@/lib/projects/panel";
import { saveProject, saveTask } from "@/lib/projects/service";
import { linkReleaseMilestone, linkReleaseProject } from "@/lib/record-links";
import { createRelease } from "@/lib/releases/service";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p148.int.test";
const P = "INTP148 ";
const ids: Record<string, string> = {};
const actor = (key: string) => ({ id: ids[key], name: `P148 ${key}`, type: "user" as const });
const viewer = (grants: Grant[]) => ({ id: ids.viewer, name: "P148 viewer", grants, groupIds: [], siteIds: [] });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const requests = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const entities = [...projects, ...releases, ...changes, ...requests].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: entities } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: entities } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.request.deleteMany({ where: { id: { in: requests.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const key of ["lead", "viewer"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P148 ${key}`, userType: "TECHNICIAN" } })).id;
  ids.requester = (await db.user.create({ data: { email: `requester${MARK}`, name: "P148 requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the side panel", () => {
  it("counts the project's associations, and only the releases the person may see", async () => {
    const p = await saveProject(null, { title: `${P}Counted` }, actor("lead"));
    const m = await saveMilestone(p.id, null, { title: "Pilot" }, actor("lead"));
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Slow network`, requesterId: ids.requester }, actor("lead"));
    await db.projectRequest.create({ data: { projectId: p.id, requestId: r.id } });
    const { change: started } = await createChange({ title: `${P}Started it` }, actor("lead"), { canChooseWorkflow: false });
    const { change: caused } = await createChange({ title: `${P}Caused by it` }, actor("lead"), { canChooseWorkflow: false });
    await db.projectChange.createMany({
      data: [
        { projectId: p.id, changeId: started.id, kind: "INITIATED" },
        { projectId: p.id, changeId: caused.id, kind: "CAUSED" },
      ],
    });
    // The viewer manages one release; the other is someone else's.
    const theirs = await createRelease({ title: `${P}Theirs` }, actor("lead"));
    const visible = await createRelease({ title: `${P}Visible` }, actor("lead"));
    await db.release.update({ where: { id: visible.id }, data: { managerId: ids.viewer } });
    for (const rel of [theirs, visible]) {
      await linkReleaseProject(rel.id, p.id, actor("lead"));
      await linkReleaseMilestone(rel.id, m.id, actor("lead"));
    }

    const own = viewer([{ module: "releases", action: "view", scope: "OWN" }]);
    expect(await associationCounts(own, p.id)).toEqual({ requests: 1, startedBy: 1, caused: 1, releases: 1, milestoneReleases: 1 });
    const everything = viewer([{ module: "releases", action: "view", scope: "ALL" }]);
    expect(await associationCounts(everything, p.id)).toMatchObject({ releases: 2, milestoneReleases: 2 });
    expect(await associationCounts(viewer([]), p.id)).toMatchObject({ releases: 0, milestoneReleases: 0, requests: 1 });
  });
});

describe("completion", () => {
  it("records the actual end of a completed task or closed milestone, unless one was given", async () => {
    const p = await saveProject(null, { title: `${P}Ends` }, actor("lead"));
    const before = Date.now();
    const done = await saveTask(p.id, null, { title: "Done at once", percent: 100 }, actor("lead"));
    const given = new Date("2026-10-01T10:00:00Z");
    const typed = await saveTask(p.id, null, { title: "Typed end", percent: 100, actualStart: new Date("2026-09-30T10:00:00Z"), actualEnd: given }, actor("lead"));
    const open = await saveTask(p.id, null, { title: "Later" }, actor("lead"));
    const later = new Date(Date.now() + 3 * 86_400_000);
    await saveTask(p.id, open.id, { actualStart: later, percent: 100 }, actor("lead"));
    const rows = new Map((await db.projectTask.findMany({ where: { projectId: p.id } })).map((t) => [t.id, t]));
    expect(rows.get(done.id)!.actualEnd!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(rows.get(typed.id)!.actualEnd).toEqual(given);
    // Started later than now: it ends when it started, never before.
    expect(rows.get(open.id)!.actualEnd).toEqual(later);

    const m = await saveMilestone(p.id, null, { title: "Reached" }, actor("lead"));
    await toggleMilestone(p.id, m.id, actor("lead"));
    expect((await db.projectMilestone.findUniqueOrThrow({ where: { id: m.id } })).actualEnd!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    const born = await saveMilestone(p.id, null, { title: "Closed from the start", statusId: "pstatus_closed" }, actor("lead"));
    expect(born.actualEnd).not.toBeNull();
  });
});
