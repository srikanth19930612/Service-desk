// Phase 140: linked changes are a parent and its children. A child has one parent, and a change
// is a parent or a child, never both; the comment given goes into the history of both.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ChangeError, createChange, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { linkChanges, unlinkChanges } from "@/lib/record-links";

const MARK = "@p140.int.test";
const P = "INTP140 ";
let actor: ChangeActor;
let workflowId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: changes.map((c) => c.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `actor${MARK}`, name: "P140 actor", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
  workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const newChange = async (title: string) => (await createChange({ title: `${P}${title}`, workflowId }, actor, { canChooseWorkflow: true })).change;
const refusal = (p: Promise<unknown>) => p.then(() => null, (e) => (e instanceof ChangeError ? e.message : String(e)));

describe("parent and child changes", () => {
  it("keep one level: one parent per child, and no change both parent and child", async () => {
    const [parent, child, other, grandchild] = await Promise.all([newChange("Datacentre move"), newChange("Move racks"), newChange("Move power"), newChange("Label cables")]);
    await linkChanges(parent.id, child.id, actor, { comment: "Part of the move" });
    await linkChanges(parent.id, other.id, actor);
    expect(await db.changeLink.count({ where: { fromId: parent.id } })).toBe(2);

    // A child takes no children, a child keeps its one parent, a parent takes no parent.
    expect(await refusal(linkChanges(child.id, grandchild.id, actor))).toMatch(/is a child of .* so it cannot have child changes/);
    expect(await refusal(linkChanges(grandchild.id, child.id, actor))).toMatch(/already has the parent change/);
    expect(await refusal(linkChanges(grandchild.id, parent.id, actor))).toMatch(/has child changes of its own/);
    expect(await refusal(linkChanges(child.id, parent.id, actor))).toMatch(/already linked/);
    // The database holds the one-parent rule too.
    await expect(db.changeLink.create({ data: { fromId: grandchild.id, toId: child.id } })).rejects.toThrow();

    const childHistory = await db.auditLog.findFirstOrThrow({ where: { entityId: child.id, action: "change.parent_linked" } });
    expect((childHistory.changes as { detail: string }).detail).toMatch(/linked as the parent of this change\. Comments: Part of the move$/);
    expect(await db.auditLog.count({ where: { entityId: parent.id, action: "change.child_linked" } })).toBe(2);

    // Detached from either end; then the former child may become a parent.
    await unlinkChanges(child.id, parent.id, actor);
    expect(await db.auditLog.count({ where: { entityId: child.id, action: "change.parent_unlinked" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: parent.id, action: "change.child_unlinked" } })).toBe(1);
    await linkChanges(child.id, grandchild.id, actor);
    expect(await db.changeLink.findUnique({ where: { toId: grandchild.id } })).toMatchObject({ fromId: child.id });
  });
});
