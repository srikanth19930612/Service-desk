// Phase 302: the problem, change and release lists take ?person=, and "Still with this person" links
// its counts to them; each count is what its link lists.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { changePersonWhere, changeViewWhere } from "@/lib/changes/list";
import { db } from "@/lib/db";
import { problemPersonWhere, problemViewWhere } from "@/lib/problems/list";
import { createRelease } from "@/lib/releases/service";
import { releasePersonWhere, releaseViewWhere } from "@/lib/releases/list";
import { workWithPerson } from "@/lib/users/work-with-person";

const MARK = "@p302.int.test";
const P = "INTP302 ";
let actorId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const all = [...changes, ...releases, ...problems].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: all } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: all } }, { subject: { contains: P } }] } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  actorId = (await db.user.create({ data: { email: `actor${MARK}`, name: "P302 Actor", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const problem = async (title: string, technicianId: string, status: "OPEN" | "IN_PROGRESS" | "PENDING" | "RESOLVED") => {
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
  return db.problem.create({ data: { number: Number(nextval), title: `${P}${title}`, technicianId, status } });
};

describe("a person's counts and the lists they link to", () => {
  it("count what the problem, change and release lists show for them", async () => {
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P302 Tech", userType: "TECHNICIAN" } });
    const actor = { id: actorId, name: "P302 Actor", type: "user" as const };
    await problem("open", tech.id, "OPEN");
    await problem("working", tech.id, "IN_PROGRESS");
    await problem("waiting", tech.id, "PENDING");
    await problem("resolved", tech.id, "RESOLVED");
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    await createChange({ title: `${P}owned`, workflowId: standard, ownerId: tech.id }, actor, { canChooseWorkflow: true });
    const done = (await createChange({ title: `${P}done`, workflowId: standard, ownerId: tech.id }, actor, { canChooseWorkflow: true })).change;
    await db.change.update({ where: { id: done.id }, data: { completedAt: new Date() } });
    const release = await createRelease({ title: `${P}managed` }, actor);
    await db.release.update({ where: { id: release.id }, data: { engineerId: tech.id } });

    const work = await workWithPerson(tech.id, { technician: true });
    const byKey = Object.fromEntries(work.open.map((w) => [w.key, w]));
    expect(byKey.problems).toMatchObject({ count: 2, href: `/problems?view=open&person=${tech.id}` });
    expect(byKey.pendingProblems).toMatchObject({ count: 1, href: `/problems?view=pending&person=${tech.id}` });
    expect(byKey.changes).toMatchObject({ count: 1, href: `/changes?view=open&person=${tech.id}` });
    expect(byKey.releases).toMatchObject({ count: 1, href: `/releases?view=open&person=${tech.id}` });

    // The lists' own queries with ?person= find the same records.
    const ctx = { userId: actorId };
    const notDeleted = { isDeleted: false };
    expect(await db.problem.count({ where: { AND: [notDeleted, problemViewWhere("open", ctx), problemPersonWhere(tech.id)] } })).toBe(byKey.problems.count);
    expect(await db.problem.count({ where: { AND: [notDeleted, problemViewWhere("pending", ctx), problemPersonWhere(tech.id)] } })).toBe(byKey.pendingProblems.count);
    expect(await db.change.count({ where: { AND: [notDeleted, changeViewWhere("open", { ...ctx, now: new Date(), maintenanceIds: [] }), changePersonWhere(tech.id)] } })).toBe(byKey.changes.count);
    expect(await db.release.count({ where: { AND: [notDeleted, releaseViewWhere("open", ctx), releasePersonWhere(tech.id)] } })).toBe(byKey.releases.count);
  });
});
