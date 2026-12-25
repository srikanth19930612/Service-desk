// Phase 44: problem approvals (levels, rules, delegation) and the problem's conversations.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { pendingApprovalCount as countPending, pendingDecisions } from "@/lib/my-approvals";
import { addApprovalLevel, decideProblemApproval, deleteApprovalLevel } from "@/lib/problems/approvals";
import { problemConversations } from "@/lib/problems/conversations";
import { sendProblemNotification } from "@/lib/problems/notify";
import { createProblem, restoreProblem, trashProblem, updateProblem, type ProblemActor } from "@/lib/problems/service";

/** The count, with Home's list (Phase 435) checked against it each time: the same decisions, no more, no fewer. */
const pendingApprovalCount = async (userId: string) => {
  const [count, list] = await Promise.all([countPending(userId), pendingDecisions(userId, 500)]);
  expect(list).toHaveLength(count);
  return count;
};

const MARK = "@p44.int.test";
const P = "INTP44 ";
type Person = ProblemActor & { id: string };
let lead: Person;
let a1: Person;
let a2: Person;
let deputy: Person;
let requesterId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = problems.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: pids } }, { subject: { contains: P } }] } });
  await db.problem.deleteMany({ where: { id: { in: pids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.approvalDelegation.deleteMany({ where: { delegatorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (local: string, name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => {
    const u = await db.user.create({ data: { email: `${local}${MARK}`, name, userType } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  lead = await mk("lead", "P44 Lead");
  a1 = await mk("a1", "P44 Approver One");
  a2 = await mk("a2", "P44 Approver Two");
  deputy = await mk("deputy", "P44 Deputy");
  requesterId = (await mk("req", "P44 Requester", "REQUESTER")).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const statusOf = async (id: string) => (await db.problem.findUniqueOrThrow({ where: { id }, select: { approvalStatus: true } })).approvalStatus;
const approvalOf = (levelId: string, approverId: string) => db.problemApproval.findFirstOrThrow({ where: { levelId, approverId } });
const asked = (approver: string, problemId: string) => db.emailMessage.count({ where: { entityType: "Problem", entityId: problemId, toAddresses: { has: `${approver}${MARK}` }, subject: { startsWith: "Approval needed" } } });

describe("problem approvals", () => {
  it("send levels one after another and follow each level's rule", async () => {
    const p = await createProblem({ title: `${P}VPN drops`, technicianId: lead.id }, lead);
    expect(await statusOf(p.id)).toBe("NOT_CONFIGURED");
    const l1 = await addApprovalLevel(p.id, { name: "Team leads", rule: "EVERYONE", approvers: [a1.id, a2.id] }, lead);
    const l2 = await addApprovalLevel(p.id, { name: "Manager", rule: "ANYONE", approvers: [a1.id, deputy.id] }, lead);
    expect(await statusOf(p.id)).toBe("PENDING");
    // Only the first level is sent.
    expect([await asked("a1", p.id), await asked("a2", p.id), await asked("deputy", p.id)]).toEqual([1, 1, 0]);
    expect(await pendingApprovalCount(a1.id)).toBe(1);
    expect(await pendingApprovalCount(deputy.id)).toBe(0);
    await expect(decideProblemApproval((await approvalOf(l2.id, deputy.id)).id, "APPROVED", null, deputy)).rejects.toThrow(/no longer waiting/);

    // Everyone: one approval is not enough; the second sends the next level.
    await decideProblemApproval((await approvalOf(l1.id, a1.id)).id, "APPROVED", null, a1);
    expect(await statusOf(p.id)).toBe("PENDING");
    expect(await asked("deputy", p.id)).toBe(0);
    await decideProblemApproval((await approvalOf(l1.id, a2.id)).id, "APPROVED", "Fine by me", a2);
    expect(await asked("deputy", p.id)).toBe(1);
    // Anyone: one approval approves the level and the whole approval.
    await decideProblemApproval((await approvalOf(l2.id, deputy.id)).id, "APPROVED", null, deputy);
    expect(await statusOf(p.id)).toBe("APPROVED");
    expect((await approvalOf(l2.id, a1.id)).status).toBe("PENDING");
    expect(await pendingApprovalCount(a1.id)).toBe(0);
    // The technician hears the outcome.
    expect(await db.emailMessage.count({ where: { entityId: p.id, toAddresses: { has: `lead${MARK}` }, subject: { startsWith: "Approval approved" } } })).toBe(1);
    // A new level after an approval waits again.
    const l3 = await addApprovalLevel(p.id, { name: "Security", rule: "FIRST_RESPONSE", approvers: [a2.id] }, lead);
    expect(await statusOf(p.id)).toBe("PENDING");
    await expect(deleteApprovalLevel(p.id, l1.id, lead)).rejects.toThrow(/approved level/);
    // Deleting the waiting level settles it back to approved.
    await deleteApprovalLevel(p.id, l3.id, lead);
    expect(await statusOf(p.id)).toBe("APPROVED");
    expect(await pendingApprovalCount(a2.id)).toBe(0);
  });

  it("stop at a rejection, refuse new levels until it is deleted, and let delegates decide", async () => {
    const p = await createProblem({ title: `${P}Disk alerts` }, lead);
    const l1 = await addApprovalLevel(p.id, { name: "First look", rule: "FIRST_RESPONSE", approvers: [a1.id, a2.id] }, lead);
    const l2 = await addApprovalLevel(p.id, { name: "Sign-off", rule: "ANYONE", approvers: [a2.id] }, lead);
    await expect(decideProblemApproval((await approvalOf(l1.id, a1.id)).id, "REJECTED", null, a2)).rejects.toThrow(/someone else/);
    // First response: a rejection decides the level, and the approval is rejected.
    await decideProblemApproval((await approvalOf(l1.id, a1.id)).id, "REJECTED", "Needs a root cause first", a1);
    expect(await statusOf(p.id)).toBe("REJECTED");
    expect((await db.problemApprovalLevel.findUniqueOrThrow({ where: { id: l2.id } })).isActive).toBe(false);
    expect(await pendingApprovalCount(a2.id)).toBe(0);
    await expect(addApprovalLevel(p.id, { name: "Again", rule: "ANYONE", approvers: [a1.id] }, lead)).rejects.toThrow(/Delete the rejected level/);
    // Deleting the rejected level sends the next one.
    await deleteApprovalLevel(p.id, l1.id, lead);
    expect(await statusOf(p.id)).toBe("PENDING");
    expect((await db.problemApprovalLevel.findUniqueOrThrow({ where: { id: l2.id } })).isActive).toBe(true);
    // a2 delegated to the deputy, who decides for them.
    const now = Date.now();
    await db.approvalDelegation.create({ data: { delegatorId: a2.id, delegateId: deputy.id, startsAt: new Date(now - 60_000), endsAt: new Date(now + 3_600_000) } });
    expect(await pendingApprovalCount(deputy.id)).toBe(1);
    await decideProblemApproval((await approvalOf(l2.id, a2.id)).id, "APPROVED", null, deputy);
    expect(await statusOf(p.id)).toBe("APPROVED");
    const history = await db.auditLog.findFirstOrThrow({ where: { entityId: p.id, action: "approval.approved" } });
    expect(JSON.stringify(history.changes)).toContain("on behalf of P44 Approver Two");
    // Deleting every level leaves it not configured.
    await addApprovalLevel(p.id, { name: "Late", rule: "ANYONE", approvers: [a1.id] }, lead);
    const late = await db.problemApprovalLevel.findFirstOrThrow({ where: { problemId: p.id, name: "Late" } });
    await deleteApprovalLevel(p.id, late.id, lead);
    expect(await statusOf(p.id)).toBe("APPROVED");
  });

  it("only while the problem is open, and only technicians approve", async () => {
    const p = await createProblem({ title: `${P}Printer queue` }, lead);
    await expect(addApprovalLevel(p.id, { name: "x", rule: "ANYONE", approvers: [requesterId] }, lead)).rejects.toThrow(/active technicians/);
    const l1 = await addApprovalLevel(p.id, { name: "Leads", rule: "ANYONE", approvers: [a1.id] }, lead);
    await updateProblem(p.id, { status: "RESOLVED", rootCause: "Driver", resolution: "Rolled back" } as never, { ...lead, type: "system" });
    expect(await pendingApprovalCount(a1.id)).toBe(0);
    await expect(decideProblemApproval((await approvalOf(l1.id, a1.id)).id, "APPROVED", null, a1)).rejects.toThrow(/no longer waiting/);
    await expect(addApprovalLevel(p.id, { name: "y", rule: "ANYONE", approvers: [a1.id] }, lead)).rejects.toThrow(/Reopen/);
    await updateProblem(p.id, { status: "OPEN" } as never, { ...lead, type: "system" });
    expect(await pendingApprovalCount(a1.id)).toBe(1);
    await trashProblem(p.id, lead);
    expect(await pendingApprovalCount(a1.id)).toBe(0);
    await restoreProblem(p.id, lead);
    expect(await pendingApprovalCount(a1.id)).toBe(1);
  });
});

describe("problem conversations", () => {
  it("list notes, sent notifications and system notifications, oldest first", async () => {
    const p = await createProblem({ title: `${P}Wi-Fi`, technicianId: a1.id }, lead);
    await db.workNote.create({ data: { problemId: p.id, authorId: lead.id, body: "Checked the controller." } });
    await sendProblemNotification(p.id, { audience: "addresses", to: [`watcher${MARK}`], subject: `${P}update`, message: "Working on it." }, lead);
    const all = await problemConversations(p.id, { emails: true, system: true, notes: true });
    expect(all.map((e) => e.kind)).toEqual(expect.arrayContaining(["note", "email", "system"]));
    const sent = all.find((e) => e.kind === "email");
    expect(sent).toMatchObject({ subject: `${P}update`, to: [`watcher${MARK}`] });
    // The assignment mail to the technician is a system notification.
    expect(all.some((e) => e.kind === "system")).toBe(true);
    expect((await problemConversations(p.id, { emails: true, system: false, notes: true })).some((e) => e.kind === "system")).toBe(false);
    const times = all.map((e) => e.at.getTime());
    expect([...times].sort((x, y) => x - y)).toEqual(times);
  });
});
