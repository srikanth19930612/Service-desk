// Phase 144: Share and Move from the solution list apply at once, with history; a waiting
// proposal moves with its article; neither touches a solution in the trash.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createSolution, moveSolution, shareSolution, trashSolution, type Actor } from "@/lib/solutions/service";

const MARK = "@p144.int.test";
const P = "INTP144 ";
let actor: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const solutions = await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: solutions.map((s) => s.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: solutions.map((s) => s.id) } } });
  await db.solution.deleteMany({ where: { id: { in: solutions.map((s) => s.id) } } });
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `author${MARK}`, name: "P144 author", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const detail = async (id: string, action: string) => ((await db.auditLog.findFirstOrThrow({ where: { entityId: id, action }, orderBy: { createdAt: "desc" } })).changes as { detail: string }).detail;

describe("solution list actions", () => {
  it("share with technician groups, or with everyone again", async () => {
    const s = await createSolution({ title: `${P}Reset a token`, content: "Use the self-service page." }, actor);
    const group = await db.technicianGroup.create({ data: { name: `${P}Network` } });
    await shareSolution(s.id, [group.id, "no-such-group"], actor);
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).sharedGroupIds).toEqual([group.id]);
    expect(await detail(s.id, "solution.shared")).toBe(`Shared with ${P}Network`);
    await shareSolution(s.id, [], actor);
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).sharedGroupIds).toEqual([]);
    expect(await detail(s.id, "solution.shared")).toBe("Shared with all technicians");
  });

  it("move to a topic with a waiting proposal, and leave trashed ones alone", async () => {
    const topic = await db.solutionTopic.create({ data: { name: `${P}Printers` } });
    const s = await createSolution({ title: `${P}Printer jams`, content: "Check the rollers." }, actor, { submit: true, canApprove: true });
    await db.solutionRevision.create({ data: { solutionId: s.id, status: "PENDING", title: s.title, content: "Check the rollers twice.", keywords: [], isPublic: false, authorId: actor.id } });
    await moveSolution(s.id, topic.id, actor);
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).topicId).toBe(topic.id);
    expect((await db.solutionRevision.findFirstOrThrow({ where: { solutionId: s.id, status: "PENDING" } })).topicId).toBe(topic.id);
    expect(await detail(s.id, "solution.moved")).toBe(`Moved to ${P}Printers`);
    await expect(moveSolution(s.id, "no-such-topic", actor)).rejects.toThrow(/no longer exists/);

    await trashSolution(s.id, actor);
    await expect(moveSolution(s.id, null, actor)).rejects.toThrow(/in the trash/);
    await expect(shareSolution(s.id, [], actor)).rejects.toThrow(/in the trash/);
  });
});
