// Phase 327: changing a technician to a requester (Phases 301 and 326) also unassigns the releases they
// engineer that are not completed, and their open tasks on requests, problems, changes and releases;
// finished ones, a release they manage and records in the trash stay as they are.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createProblem } from "@/lib/problems/service";
import { createRelease } from "@/lib/releases/service";
import { createRequest, type Actor } from "@/lib/requests/service";
import { changeToRequester } from "@/lib/users/to-requester";

const MARK = "@p327.int.test";
const P = "INTP327 ";
let admin: Actor;
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const [reqs, problems, changes, releases] = await Promise.all([
    db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } }),
    db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } }),
    db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } }),
    db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } }),
  ]);
  const ids = [...reqs, ...problems, ...changes, ...releases].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...ids, ...uids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `admin${MARK}`, name: "P327 Admin", userType: "TECHNICIAN" } });
  admin = { id: u.id, name: u.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P327 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("changing a technician to a requester", () => {
  it("unassigns the releases they engineer and their open tasks", async () => {
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P327 Tech", userType: "TECHNICIAN" } });
    // Releases: one they engineer (open), one completed, one they manage.
    const engineered = await createRelease({ title: `${P}Engineered` }, admin);
    const finished = await createRelease({ title: `${P}Finished` }, admin);
    const managed = await createRelease({ title: `${P}Managed` }, admin);
    await db.release.update({ where: { id: engineered.id }, data: { engineerId: tech.id } });
    await db.release.update({ where: { id: finished.id }, data: { engineerId: tech.id, completedAt: new Date() } });
    await db.release.update({ where: { id: managed.id }, data: { managerId: tech.id } });
    // Tasks: open ones on a request, a problem, a change and a release; a completed one; one on a request in the trash.
    const request = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId } as never, admin, { source: "console" });
    const trashedRequest = await createRequest({ kind: "INCIDENT", subject: `${P}Trashed`, requesterId } as never, admin, { source: "console" });
    await db.request.update({ where: { id: trashedRequest.id }, data: { isDeleted: true } });
    const problem = await createProblem({ title: `${P}Spooler` }, admin);
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const change = (await createChange({ title: `${P}Patch`, workflowId: standard }, admin, { canChooseWorkflow: true })).change;
    const rt = {
      open: await db.requestTask.create({ data: { requestId: request.id, title: "Check toner", ownerId: tech.id } }),
      done: await db.requestTask.create({ data: { requestId: request.id, title: "Order toner", ownerId: tech.id, status: "COMPLETED" } }),
      trashed: await db.requestTask.create({ data: { requestId: trashedRequest.id, title: "Old", ownerId: tech.id } }),
    };
    const wt = {
      problem: await db.workTask.create({ data: { problemId: problem.id, title: "Read logs", ownerId: tech.id } }),
      change: await db.workTask.create({ data: { changeId: change.id, title: "Back up", ownerId: tech.id, status: "IN_PROGRESS" } }),
      release: await db.workTask.create({ data: { releaseId: managed.id, title: "Deploy", ownerId: tech.id } }),
      canceled: await db.workTask.create({ data: { problemId: problem.id, title: "Dropped", ownerId: tech.id, status: "CANCELED" } }),
    };

    expect(await changeToRequester(tech.id, { id: admin.id!, name: admin.name })).toMatchObject({ releases: 1, tasks: 4 });
    const engineer = async (id: string) => (await db.release.findUniqueOrThrow({ where: { id }, select: { engineerId: true, managerId: true } }));
    expect((await engineer(engineered.id)).engineerId).toBeNull();
    expect((await engineer(finished.id)).engineerId).toBe(tech.id);
    expect((await engineer(managed.id)).managerId).toBe(tech.id);
    const rOwner = async (id: string) => (await db.requestTask.findUniqueOrThrow({ where: { id } })).ownerId;
    const wOwner = async (id: string) => (await db.workTask.findUniqueOrThrow({ where: { id } })).ownerId;
    expect(await rOwner(rt.open.id)).toBeNull();
    expect(await rOwner(rt.done.id)).toBe(tech.id);
    expect(await rOwner(rt.trashed.id)).toBe(tech.id);
    expect(await wOwner(wt.problem.id)).toBeNull();
    expect(await wOwner(wt.change.id)).toBeNull();
    expect(await wOwner(wt.release.id)).toBeNull();
    expect(await wOwner(wt.canceled.id)).toBe(tech.id);

    // The histories say so, with the reason.
    const reason = "Technician changed to requester";
    expect(await db.auditLog.findFirst({ where: { entityId: engineered.id, action: "release.updated", actorId: admin.id }, select: { changes: true } })).toEqual({
      changes: { changes: [{ field: "engineerId", label: "Release engineer", from: "P327 Tech", to: null }], reason },
    });
    expect(await db.auditLog.findFirst({ where: { entityType: "Request", entityId: request.id, action: "task.updated" }, select: { changes: true } })).toEqual({ changes: { title: "Check toner: P327 Tech no longer owns it", reason } });
    expect(await db.auditLog.findFirst({ where: { entityId: change.id, action: "task.updated", actorId: admin.id }, select: { changes: true } })).toEqual({ changes: { detail: "Back up: P327 Tech no longer owns it", reason } });
  });
});
