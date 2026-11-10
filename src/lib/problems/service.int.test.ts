import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addNote, addTask, openTaskCount, setTaskStatus } from "@/lib/work/items";
import { problemWhereFor } from "./scope";
import { createProblem, linkRequest, ProblemError, unlinkRequest, updateProblem, type ProblemActor } from "./service";

const MARK = "@pb.int.test";
let tech: ProblemActor;
let other: ProblemActor;
let requestId: string;

async function cleanup() {
  const problems = await db.problem.findMany({ where: { title: { startsWith: "INTPB " } }, select: { id: true } });
  const ids = problems.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Problem", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Problem", entityId: { in: ids } } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: "INTPB " } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.problem.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `tech${MARK}`, name: "PB Tech", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `other${MARK}`, name: "PB Other", userType: "TECHNICIAN" } });
  tech = { id: a.id, name: a.name, type: "user" };
  other = { id: b.id, name: b.name, type: "user" };
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  requestId = (await db.request.create({ data: { number: Number(nextval), subject: "INTPB printer offline", requesterId: b.id, statusId: open.id } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("problems", () => {
  it("numbers problems, records history and emails the assignee", async () => {
    const p1 = await createProblem({ title: "INTPB Print spooler crashes", technicianId: other.id }, tech);
    const p2 = await createProblem({ title: "INTPB Second" }, tech);
    expect(p2.number).toBe(p1.number + 1);
    expect(p1.reportedById).toBe(tech.id);
    const mail = await db.emailMessage.findFirst({ where: { entityType: "Problem", entityId: p1.id } });
    expect(mail?.toAddresses).toEqual([`other${MARK}`]);
    const history = await db.auditLog.findMany({ where: { entityType: "Problem", entityId: p1.id } });
    expect(history.map((h) => h.action)).toContain("problem.created");
  });

  it("needs a root cause and resolution to resolve, and a workaround for a known error", async () => {
    const p = await createProblem({ title: "INTPB Disk fills up" }, tech);
    await expect(updateProblem(p.id, { status: "RESOLVED" }, tech)).rejects.toBeInstanceOf(ProblemError);
    await expect(updateProblem(p.id, { knownError: true }, tech)).rejects.toThrow(/needs a workaround/);
    await updateProblem(p.id, { workaround: "Delete old logs.", knownError: true }, tech);
    const done = await updateProblem(p.id, { rootCause: "Log rotation was off.", resolution: "Turned rotation on.", status: "RESOLVED" }, tech);
    expect(done.resolvedAt).not.toBeNull();
    const entry = await db.auditLog.findFirst({ where: { entityId: p.id, action: "problem.updated" }, orderBy: { createdAt: "desc" } });
    const changes = (entry?.changes as { changes: { field: string; to: string }[] }).changes;
    expect(changes.find((c) => c.field === "status")?.to).toBe("Resolved");
  });

  it("links and unlinks a request, once per request", async () => {
    const a = await createProblem({ title: "INTPB Linked one" }, tech);
    const b = await createProblem({ title: "INTPB Linked two" }, tech);
    await linkRequest(a.id, requestId, tech);
    await expect(linkRequest(b.id, requestId, tech)).rejects.toThrow(/already linked/);
    expect((await db.request.findUniqueOrThrow({ where: { id: requestId } })).problemId).toBe(a.id);
    await unlinkRequest(a.id, requestId, tech);
    expect((await db.request.findUniqueOrThrow({ where: { id: requestId } })).problemId).toBeNull();
    const reqHistory = await db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId } });
    expect(reqHistory.map((h) => h.action)).toEqual(expect.arrayContaining(["problem.linked", "problem.unlinked"]));
  });

  it("keeps notes and tasks on the problem and enforces one owner per row", async () => {
    const p = await createProblem({ title: "INTPB Work items" }, tech);
    const owner = { kind: "problem" as const, id: p.id };
    await addNote(owner, "Checked the event log.", tech);
    const task = await addTask(owner, { title: "Collect crash dumps" }, tech);
    expect(await openTaskCount(db, owner)).toBe(1);
    await setTaskStatus(owner, task.id, "COMPLETED", tech);
    expect(await openTaskCount(db, owner)).toBe(0);
    await expect(db.$executeRaw`INSERT INTO "WorkNote" (id, body) VALUES ('intpb-orphan', 'x')`).rejects.toThrow(/WorkNote_one_owner/);
  });

  it("scopes group technicians to their groups and their own problems", async () => {
    const user = { id: tech.id!, grants: [{ module: "problems", action: "edit", scope: "GROUP" as const }], groupIds: ["g-none"], siteIds: [] };
    const where = problemWhereFor(user, "edit")!;
    const mine = await createProblem({ title: "INTPB Mine", technicianId: tech.id }, other);
    const theirs = await createProblem({ title: "INTPB Theirs" }, other);
    const visible = await db.problem.findMany({ where: { AND: [where, { id: { in: [mine.id, theirs.id] } }] }, select: { id: true } });
    expect(visible.map((v) => v.id)).toEqual([mine.id]);
    expect(problemWhereFor(user, "delete")).toBeNull();
  });
});
