// Phase 197: a problem's Actions > Mark as known error and Unmark known error, as the reference has
// them: for someone who may edit the problem, never on one in the trash, with the change in the
// problem's history as the Solution tab's tick records it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { setKnownError } from "@/lib/problems/known-error";
import { createProblem, trashProblem } from "@/lib/problems/service";

const MARK = "@p197.int.test";
const P = "INTP197 ";
type Person = { id: string; name: string; email: string };
const people = {} as Record<"tech" | "reader", Person>;
const g = (actions: string[]): Grant[] => actions.map((action) => ({ module: "problems", action, scope: "ALL" as const }));
const as = (p: Person, grants: Grant[]) => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });

async function cleanup() {
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: problems.map((p) => p.id) } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: problems.map((p) => p.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["tech", "reader"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P197 ${n}`, userType: "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, email: u.email };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const knownError = async (id: string) => (await db.problem.findUniqueOrThrow({ where: { id }, select: { knownError: true } })).knownError;

describe("Mark as known error", () => {
  it("needs a workaround first, as the Solution tab does", async () => {
    const { id } = await createProblem({ title: `${P}Mail queue stalls` }, actorOf(people.tech));
    await expect(setKnownError(as(people.tech, g(["view", "edit"])), id, true, actorOf(people.tech))).rejects.toThrow("A known error needs a workaround.");
    expect(await knownError(id)).toBe(false);
  });

  it("marks and unmarks the problem for someone who may edit it, each in its history", async () => {
    const { id, number } = await createProblem({ title: `${P}VPN drops at noon`, workaround: "Reconnect the VPN client." }, actorOf(people.tech));
    const tech = as(people.tech, g(["view", "edit"]));
    expect(await setKnownError(tech, id, true, actorOf(people.tech))).toEqual({ id, number });
    expect(await knownError(id)).toBe(true);
    expect(await setKnownError(tech, id, false, actorOf(people.tech))).toEqual({ id, number });
    expect(await knownError(id)).toBe(false);
    const updates = await db.auditLog.findMany({ where: { entityType: "Problem", entityId: id, action: "problem.updated" }, orderBy: { createdAt: "asc" }, select: { changes: true } });
    const known = updates.flatMap((u) => ((u.changes as { changes?: { field: string; from: string; to: string }[] }).changes ?? []).filter((c) => c.field === "knownError"));
    expect(known.map((c) => [c.from, c.to])).toEqual([
      ["No", "Yes"],
      ["Yes", "No"],
    ]);
    // Marking it again changes nothing and writes no history.
    await setKnownError(tech, id, false, actorOf(people.tech));
    expect(await db.auditLog.count({ where: { entityType: "Problem", entityId: id, action: "problem.updated" } })).toBe(updates.length);
  });

  it("is refused to someone who may only view it, and on a problem in the trash", async () => {
    const { id } = await createProblem({ title: `${P}Printer offline`, workaround: "Use the second floor printer." }, actorOf(people.tech));
    expect(await setKnownError(as(people.reader, g(["view"])), id, true, actorOf(people.reader))).toBeNull();
    expect(await knownError(id)).toBe(false);
    await trashProblem(id, actorOf(people.tech));
    expect(await setKnownError(as(people.tech, g(["view", "edit", "delete"])), id, true, actorOf(people.tech))).toBeNull();
    expect(await knownError(id)).toBe(false);
  });
});
