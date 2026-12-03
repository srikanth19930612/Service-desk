// Phase 301: changing a technician to a requester, as the reference does: their requests, problems and
// changes that are not closed (resolved ones included) become unassigned, closed and canceled ones stay
// theirs; they leave their technician groups and get the Requester role.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createRequest, type Actor } from "@/lib/requests/service";
import { changeToRequester } from "@/lib/users/to-requester";

const MARK = "@p301.int.test";
const P = "INTP301 ";
let admin: Actor & { id: string; name: string };
let requesterId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const all = [...reqs, ...changes, ...problems, ...users].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: all } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: all } }, { subject: { contains: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P301 Requester" } })).id;
  const a = await db.user.create({ data: { email: `admin${MARK}`, name: "P301 Admin", userType: "TECHNICIAN" } });
  admin = { id: a.id, name: a.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;

describe("changing a technician to a requester", () => {
  it("unassigns what is not closed, keeps what is, and makes them a requester", async () => {
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P301 Tech", userType: "TECHNICIAN" } });
    const role = await db.role.findFirstOrThrow({ where: { name: { not: "Requester" } } });
    await db.userRole.create({ data: { userId: tech.id, roleId: role.id } });
    await db.technicianGroup.create({ data: { name: `${P}L1`, members: { create: { userId: tech.id } } } });

    const make = async (subject: string, key: string) => {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, admin, { source: "console" });
      await db.request.update({ where: { id: r.id }, data: { technicianId: tech.id, statusId: await statusId(key) } });
      return r.id;
    };
    const open = await make("open", "open");
    const resolved = await make("resolved", "resolved");
    const closed = await make("closed", "closed");
    const canceled = await make("canceled", "canceled");

    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
    const openProblem = await db.problem.create({ data: { number: Number(nextval), title: `${P}Open problem`, technicianId: tech.id } });
    const [{ nextval: n2 }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
    const closedProblem = await db.problem.create({ data: { number: Number(n2), title: `${P}Closed problem`, technicianId: tech.id, status: "CLOSED", closedAt: new Date() } });

    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change: openChange } = await createChange({ title: `${P}Open change`, workflowId: standard, ownerId: tech.id }, admin, { canChooseWorkflow: true });
    const { change: doneChange } = await createChange({ title: `${P}Done change`, workflowId: standard, ownerId: tech.id }, admin, { canChooseWorkflow: true });
    await db.change.update({ where: { id: doneChange.id }, data: { completedAt: new Date() } });

    // Phase 326 adds the project counts (none here).
    expect(await changeToRequester(tech.id, admin)).toEqual({ requests: 2, problems: 1, changes: 1, releases: 0, tasks: 0, projectTasks: 0, milestones: 0, projects: 0 });

    const techOf = async (id: string) => (await db.request.findUniqueOrThrow({ where: { id } })).technicianId;
    expect([await techOf(open), await techOf(resolved), await techOf(closed), await techOf(canceled)]).toEqual([null, null, tech.id, tech.id]);
    expect((await db.problem.findUniqueOrThrow({ where: { id: openProblem.id } })).technicianId).toBeNull();
    expect((await db.problem.findUniqueOrThrow({ where: { id: closedProblem.id } })).technicianId).toBe(tech.id);
    expect((await db.change.findUniqueOrThrow({ where: { id: openChange.id } })).ownerId).toBeNull();
    expect((await db.change.findUniqueOrThrow({ where: { id: doneChange.id } })).ownerId).toBe(tech.id);

    const person = await db.user.findUniqueOrThrow({ where: { id: tech.id }, include: { roles: { include: { role: true } }, technicianGroups: true } });
    expect(person.userType).toBe("REQUESTER");
    expect(person.roles.map((r) => r.role.name)).toEqual(["Requester"]);
    expect(person.technicianGroups).toHaveLength(0);

    // Each unassigned record says so in its history.
    const history = await db.auditLog.findFirstOrThrow({ where: { entityId: open, action: "request.updated" }, orderBy: { createdAt: "desc" } });
    expect(history.changes).toMatchObject({ changes: [{ field: "technicianId", from: "P301 Tech", to: null }], reason: "Technician changed to requester" });
    expect(await db.auditLog.count({ where: { entityId: openChange.id, action: "change.updated" } })).toBe(1);

    // A second time, and on oneself, it is refused.
    await expect(changeToRequester(tech.id, admin)).rejects.toThrow("They are already a requester.");
    await expect(changeToRequester(admin.id, admin)).rejects.toThrow("You cannot change yourself to a requester.");
  });
});
