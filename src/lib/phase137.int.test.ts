// Phase 137: a change stage's approval levels, as on releases: sent while the change is in the
// stage, holding it until approved, decided by the approver (or a delegate), counted in My
// approvals; the CAB stage has none (it keeps CAB voting).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addChangeApprovalLevel, CHANGE_APPROVAL_STAGES, decideChangeApproval } from "@/lib/changes/approvals";
import { advanceStage, createChange, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { pendingApprovalCount as countPending, pendingDecisions } from "@/lib/my-approvals";

/** The count, with Home's list (Phase 435) checked against it each time: the same decisions, no more, no fewer. */
const pendingApprovalCount = async (userId: string) => {
  const [count, list] = await Promise.all([countPending(userId), pendingDecisions(userId, 500)]);
  expect(list).toHaveLength(count);
  return count;
};

const MARK = "@p137.int.test";
const P = "INTP137 ";
const people: Record<string, { id: string; name: string }> = {};
const as = (key: string): ChangeActor => ({ id: people[key].id, name: people[key].name, type: "user" });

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
  for (const key of ["owner", "ann"]) {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P137 ${key}`, userType: "TECHNICIAN" } });
    people[key] = { id: u.id, name: u.name };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a change stage's approvals", () => {
  it("hold the stage until approved, and are counted for the approver", async () => {
    expect(CHANGE_APPROVAL_STAGES).not.toContain("cab");
    expect(CHANGE_APPROVAL_STAGES).not.toContain("close");
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Open port 8443`, workflowId: standard, ownerId: people.owner.id }, as("owner"), { canChooseWorkflow: true });
    const stage = change.stage;
    await addChangeApprovalLevel(change.id, { stage, name: `${P}Security`, rule: "ANYONE", approvers: [people.ann.id] }, as("owner"));
    const level = await db.changeApprovalLevel.findFirstOrThrow({ where: { changeId: change.id }, include: { approvals: true } });
    expect(level.isActive).toBe(true);
    expect(await pendingApprovalCount(people.ann.id)).toBeGreaterThanOrEqual(1);
    await expect(advanceStage(change.id, null, as("owner"))).rejects.toThrow(/waits for its approvals/);
    await expect(addChangeApprovalLevel(change.id, { stage: "cab", name: `${P}CAB`, rule: "ANYONE", approvers: [people.ann.id] }, as("owner"))).rejects.toMatchObject({ fieldErrors: { stage: ["Pick a stage."] } });

    await decideChangeApproval(level.approvals[0].id, "APPROVED", null, as("ann"));
    expect((await db.changeApprovalLevel.findUniqueOrThrow({ where: { id: level.id } })).status).toBe("APPROVED");
    await advanceStage(change.id, null, as("owner"));
    expect((await db.change.findUniqueOrThrow({ where: { id: change.id } })).stage).not.toBe(stage);
  });
});
