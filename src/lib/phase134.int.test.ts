// Phase 134: a release stage's approval levels. Levels go out one after another while the release
// is in their stage, each rule decides, a rejection stops the stage until the level is deleted,
// the stage cannot be left while a level waits, delegates may decide, and My approvals counts them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { pendingApprovalCount as countPending, pendingDecisions } from "@/lib/my-approvals";
import { addReleaseApprovalLevel, decideReleaseApproval, deleteReleaseApprovalLevel } from "@/lib/releases/approvals";
import { advanceRelease, createRelease, type ReleaseActor } from "@/lib/releases/service";

/** The count, with Home's list (Phase 435) checked against it each time: the same decisions, no more, no fewer. */
const pendingApprovalCount = async (userId: string) => {
  const [count, list] = await Promise.all([countPending(userId), pendingDecisions(userId, 500)]);
  expect(list).toHaveLength(count);
  return count;
};

const MARK = "@p134.int.test";
const P = "INTP134 ";
const people: Record<string, { id: string; name: string }> = {};
const as = (key: string): ReleaseActor => ({ id: people[key].id, name: people[key].name, type: "user" });
const level = (releaseId: string, name: string) => db.releaseApprovalLevel.findFirstOrThrow({ where: { releaseId, name: `${P}${name}` }, include: { approvals: true } });
const approvalOf = async (releaseId: string, name: string, key: string) => (await level(releaseId, name)).approvals.find((a) => a.approverId === people[key].id)!.id;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: releases.map((r) => r.id) } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: releases.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.approvalDelegation.deleteMany({ where: { delegatorId: { in: uids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const key of ["owner", "ann", "bob", "deputy"]) {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P134 ${key}`, userType: "TECHNICIAN" } });
    people[key] = { id: u.id, name: u.name };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a release stage's approvals", () => {
  it("go out in order, follow their rules, and hold the stage until approved", async () => {
    const r = await createRelease({ title: `${P}Payroll 8`, managerId: people.owner.id }, as("owner"));
    await addReleaseApprovalLevel(r.id, { stage: "submission", name: `${P}Leads`, rule: "EVERYONE", approvers: [people.ann.id, people.bob.id] }, as("owner"));
    await addReleaseApprovalLevel(r.id, { stage: "submission", name: `${P}Board`, rule: "ANYONE", approvers: [people.bob.id] }, as("owner"));
    expect((await level(r.id, "Leads")).isActive).toBe(true);
    expect((await level(r.id, "Board")).isActive).toBe(false);
    expect(await pendingApprovalCount(people.ann.id)).toBeGreaterThanOrEqual(1);
    await expect(advanceRelease(r.id, null, as("owner"))).rejects.toThrow(/waits for its approvals/);

    // Everyone: one approval is not enough; the second sends the next level.
    await decideReleaseApproval(await approvalOf(r.id, "Leads", "ann"), "APPROVED", null, as("ann"));
    expect((await level(r.id, "Leads")).status).toBe("PENDING");
    await decideReleaseApproval(await approvalOf(r.id, "Leads", "bob"), "APPROVED", null, as("bob"));
    expect((await level(r.id, "Leads")).status).toBe("APPROVED");
    expect((await level(r.id, "Board")).isActive).toBe(true);

    // A delegate decides for the approver.
    await db.approvalDelegation.create({ data: { delegatorId: people.bob.id, delegateId: people.deputy.id, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 86_400_000) } });
    await decideReleaseApproval(await approvalOf(r.id, "Board", "bob"), "APPROVED", "Fine by me", as("deputy"));
    expect((await level(r.id, "Board")).status).toBe("APPROVED");
    await advanceRelease(r.id, null, as("owner"));
    expect((await db.release.findUniqueOrThrow({ where: { id: r.id } })).stage).toBe("planning");
  });

  it("stop at a rejection until the rejected level is deleted, and wait for their own stage", async () => {
    const r = await createRelease({ title: `${P}Network 3`, managerId: people.owner.id }, as("owner"));
    await addReleaseApprovalLevel(r.id, { stage: "submission", name: `${P}Security`, rule: "FIRST_RESPONSE", approvers: [people.ann.id] }, as("owner"));
    // A later stage's level waits until the release gets there.
    await addReleaseApprovalLevel(r.id, { stage: "planning", name: `${P}Plan check`, rule: "ANYONE", approvers: [people.ann.id] }, as("owner"));
    expect((await level(r.id, "Plan check")).isActive).toBe(false);
    await decideReleaseApproval(await approvalOf(r.id, "Security", "ann"), "REJECTED", "Not yet", as("ann"));
    await expect(advanceRelease(r.id, null, as("owner"))).rejects.toThrow(/rejected/);
    await expect(addReleaseApprovalLevel(r.id, { stage: "submission", name: `${P}Again`, rule: "ANYONE", approvers: [people.bob.id] }, as("owner"))).rejects.toThrow(/rejected/);
    await deleteReleaseApprovalLevel(r.id, (await level(r.id, "Security")).id, as("owner"));
    await advanceRelease(r.id, null, as("owner"));
    expect((await level(r.id, "Plan check")).isActive).toBe(true);
    // Someone not asked cannot decide.
    await expect(decideReleaseApproval(await approvalOf(r.id, "Plan check", "ann"), "APPROVED", null, as("bob"))).rejects.toThrow(/someone else/);
  });
});
