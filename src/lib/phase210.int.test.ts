// Phase 210: the problem list sorted by the reference's columns, on real problems: technicians by
// name with none last both ways, a pick list in its Setup order, status and approval status by the
// words the list shows, and the Changes and Requests columns counting only what the person may see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createProblem, type ProblemActor } from "@/lib/problems/service";
import { problemLinkCounts, problemSortIds } from "@/lib/problems/sort-ids";

const MARK = "@p210.int.test";
const P = "INTP210 ";
let actor: ProblemActor;
let requesterId = "";
const ids: Record<string, string> = {};
const mine: Prisma.ProblemWhereInput = { title: { startsWith: P }, isDeleted: false };
const named = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id));

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const requests = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const all = [...problems, ...changes, ...requests].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: all } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: all } } });
  await db.request.deleteMany({ where: { id: { in: requests.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.urgency.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

async function newRequest(subject: string, problemId: string, isDeleted = false) {
  const open = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
  const last = await db.request.aggregate({ _max: { number: true } });
  return db.request.create({ data: { number: (last._max.number ?? 0) + 1, kind: "INCIDENT", subject: `${P}${subject}`, requesterId, statusId: open.id, problemId, isDeleted } });
}

beforeAll(async () => {
  await cleanup();
  const u = (key: string, name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => db.user.create({ data: { email: `${key}${MARK}`, name, userType } });
  const [tech, bob, ann, requester] = await Promise.all([u("tech", "P210 Tech"), u("bob", "bob P210"), u("ann", "Ann P210"), u("req", "P210 Requester", "REQUESTER")]);
  actor = { id: tech.id, name: tech.name, type: "user" };
  requesterId = requester.id;
  // Ranked by Setup order, against their names: "Z first" comes first.
  const zFirst = await db.urgency.create({ data: { name: `${P}Z first`, sortOrder: -900 } });
  const aLast = await db.urgency.create({ data: { name: `${P}A last`, sortOrder: 900 } });
  for (const [key, data] of [
    ["one", { technicianId: bob.id, urgencyId: aLast.id, status: "PENDING", approvalStatus: "APPROVED" }],
    ["two", { technicianId: null, urgencyId: zFirst.id, status: "CANCELLED", approvalStatus: "REJECTED" }],
    ["three", { technicianId: ann.id, urgencyId: null, status: "OPEN" }],
  ] as const) {
    const p = await createProblem({ title: `${P}${key}` }, actor);
    ids[key] = p.id;
    await db.problem.update({ where: { id: p.id }, data });
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the problem list's sorts worked out per problem", () => {
  it("put technicians by name, case aside, with none last whichever way", async () => {
    expect(named(await problemSortIds(mine, "technician", "asc"))).toEqual(["three", "one", "two"]);
    expect(named(await problemSortIds(mine, "technician", "desc"))).toEqual(["one", "three", "two"]);
  });

  it("put a pick list in its Setup order, not by name", async () => {
    expect(named(await problemSortIds(mine, "urgency", "asc"))).toEqual(["two", "one", "three"]);
    expect(named(await problemSortIds(mine, "urgency", "desc"))).toEqual(["one", "two", "three"]);
  });

  it("put status and approval status by the words the list shows, keeping the list's own filter", async () => {
    // Cancelled, Open, Pending.
    expect(named(await problemSortIds(mine, "status", "asc"))).toEqual(["two", "three", "one"]);
    // Approved, Not configured, Rejected.
    expect(named(await problemSortIds(mine, "approval", "asc"))).toEqual(["one", "three", "two"]);
    expect(named(await problemSortIds({ AND: [mine, { status: { not: "CANCELLED" } }] }, "status", "desc"))).toEqual(["one", "three"]);
  });
});

describe("the Changes and Requests columns", () => {
  it("count only the changes and requests the person may see, never the trash", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const change = async (title: string) => (await createChange({ title: `${P}${title}`, workflowId: standard }, { id: actor.id, name: actor.name, type: "user" }, { canChooseWorkflow: true })).change;
    const [seen, hidden, trashed] = await Promise.all([change("seen"), change("hidden"), change("trashed")]);
    await db.change.update({ where: { id: trashed.id }, data: { isDeleted: true } });
    await db.changeProblemLink.createMany({ data: [seen, hidden, trashed].map((c) => ({ changeId: c.id, problemId: ids.one })) });
    await newRequest("first", ids.one);
    await newRequest("second", ids.one);
    await newRequest("binned", ids.one, true);
    await newRequest("other", ids.two);

    const rows = [ids.one, ids.two, ids.three];
    const scoped = await problemLinkCounts(rows, { changes: { isDeleted: false, id: { not: hidden.id } }, requests: { isDeleted: false } });
    expect(scoped.changes?.get(ids.one)).toBe(1);
    expect(scoped.changes?.get(ids.two) ?? 0).toBe(0);
    expect(scoped.requests?.get(ids.one)).toBe(2);
    expect(scoped.requests?.get(ids.two)).toBe(1);
    expect(scoped.requests?.get(ids.three) ?? 0).toBe(0);
    // No access to a module: no count for it.
    const none = await problemLinkCounts(rows, { changes: null, requests: { isDeleted: false } });
    expect(none.changes).toBeNull();
    expect((await problemLinkCounts([], { changes: { isDeleted: false }, requests: null })).changes?.size).toBe(0);
  });
});
