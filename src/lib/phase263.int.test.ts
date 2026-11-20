// Phase 263: the reference's change and release managers delegate approvals within their modules:
// the record's own Change manager or Release manager hands someone else's waiting approval to a
// technician, who decides it on the approver's behalf; the approver is told. Never over the approver's
// own delegation (one hop), never to themself or the approver; only the current manager; the manager
// and the approver can each take back the other's delegation. Problems have no manager path.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { delegateLevelApproval, takeBackLevelApproval } from "@/lib/approval-level-delegation";
import { addChangeApprovalLevel, decideChangeApproval, pendingChangeApprovalWhereIn } from "@/lib/changes/approvals";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { actingForApproval, approvalScopeFor } from "@/lib/delegation";
import { addApprovalLevel } from "@/lib/problems/approvals";
import { createProblem } from "@/lib/problems/service";
import { addReleaseApprovalLevel, decideReleaseApproval, pendingReleaseApprovalWhereIn } from "@/lib/releases/approvals";
import { createRelease } from "@/lib/releases/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p263.int.test";
const P = "INTP263 ";
type Person = { id: string; name: string; email: string; type: "user" };
const people: Record<"manager" | "approver" | "delegate" | "other" | "successor", Person> = {
  manager: { id: "", name: "P263 manager", email: `manager${MARK}`, type: "user" },
  approver: { id: "", name: "P263 approver", email: `approver${MARK}`, type: "user" },
  delegate: { id: "", name: "P263 delegate", email: `delegate${MARK}`, type: "user" },
  other: { id: "", name: "P263 other", email: `other${MARK}`, type: "user" },
  successor: { id: "", name: "P263 successor", email: `successor${MARK}`, type: "user" },
};
type Kind = "change" | "release";
const KINDS: Kind[] = ["change", "release"];
const KEY = { change: "change.approval_", release: "release.approval_" } as const;
let delegation: Awaited<ReturnType<typeof getSetting<"delegation">>>;

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const records = [
    ...(await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } })),
    ...(await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } })),
    ...(await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } })),
  ].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: records } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: records } } });
  await db.problem.deleteMany({ where: { title: { startsWith: P } } });
  await db.change.deleteMany({ where: { title: { startsWith: P } } });
  await db.release.deleteMany({ where: { title: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  delegation = await getSetting("delegation");
  for (const p of Object.values(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: "TECHNICIAN" } })).id;
  await saveSetting("delegation", { ...delegation, enabled: true, adHoc: true, originalApproverActs: true, approvals: "none" });
});

afterAll(async () => {
  await saveSetting("delegation", delegation);
  await cleanup();
  await db.$disconnect();
});

/** A change or release managed by the manager, with one approval waiting for the approver. */
async function waiting(kind: Kind, title: string) {
  const m = people.manager;
  if (kind === "change") {
    const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}${title}`, workflowId, ownerId: m.id, managerId: m.id }, m, { canChooseWorkflow: true });
    await addChangeApprovalLevel(change.id, { stage: change.stage, name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, m);
    return { recordId: change.id, approvalId: (await db.changeApproval.findFirstOrThrow({ where: { level: { changeId: change.id } } })).id };
  }
  const r = await createRelease({ title: `${P}${title}`, managerId: m.id }, m);
  await addReleaseApprovalLevel(r.id, { stage: "submission", name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, m);
  return { recordId: r.id, approvalId: (await db.releaseApproval.findFirstOrThrow({ where: { level: { releaseId: r.id } } })).id };
}

const load = (kind: Kind, id: string) => (kind === "change" ? db.changeApproval.findUniqueOrThrow({ where: { id } }) : db.releaseApproval.findUniqueOrThrow({ where: { id } }));
const decide = (kind: Kind, id: string, who: Person) => (kind === "change" ? decideChangeApproval(id, "APPROVED", null, who) : decideReleaseApproval(id, "APPROVED", null, who));
const setManager = (kind: Kind, recordId: string, managerId: string) =>
  kind === "change" ? db.change.update({ where: { id: recordId }, data: { managerId } }) : db.release.update({ where: { id: recordId }, data: { managerId } });
const only = (kind: Kind, what: string) => `Only the approver or the ${kind} manager can ${what}.`;
const mailTo = (recordId: string, who: Person, subject: string) => db.emailMessage.count({ where: { entityId: recordId, toAddresses: { has: who.email }, subject: { startsWith: subject } } });

/** Whether the list (scope) and the check (decisions) agree for this person and approval. */
async function canAct(kind: Kind, approvalId: string, who: Person) {
  const check = Boolean(await actingForApproval(db, await load(kind, approvalId), who.id));
  const scope = await approvalScopeFor(db, who.id);
  const listed =
    kind === "change"
      ? await db.changeApproval.count({ where: { AND: [pendingChangeApprovalWhereIn(scope), { id: approvalId }] } })
      : await db.releaseApproval.count({ where: { AND: [pendingReleaseApprovalWhereIn(scope), { id: approvalId }] } });
  expect(Boolean(listed)).toBe(check);
  return check;
}

describe.each(KINDS)("the %s manager delegating an approval", (kind) => {
  it("hands someone else's approval to a technician, who decides it on the approver's behalf; the approver is told", async () => {
    const { recordId, approvalId } = await waiting(kind, `${kind} handed`);
    await delegateLevelApproval(kind, approvalId, people.delegate.id, people.manager);
    expect(await mailTo(recordId, people.delegate, "Approval needed:")).toBe(1);
    expect(await mailTo(recordId, people.approver, "Approval delegated:")).toBe(1);
    expect(await canAct(kind, approvalId, people.delegate)).toBe(true);
    expect(await canAct(kind, approvalId, people.manager)).toBe(false);
    expect(await canAct(kind, approvalId, people.approver)).toBe(true);
    // The delegate cannot pass it on.
    await expect(delegateLevelApproval(kind, approvalId, people.other.id, people.delegate)).rejects.toThrow(only(kind, "delegate this approval"));
    await decide(kind, approvalId, people.delegate);
    const history = await db.auditLog.findMany({ where: { entityId: recordId, action: { in: [`${KEY[kind]}delegated`, `${KEY[kind]}approved`] } }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => [h.action, h.actorId])).toEqual([
      [`${KEY[kind]}delegated`, people.manager.id],
      [`${KEY[kind]}approved`, people.delegate.id],
    ]);
    expect(JSON.stringify(history[0].changes)).toContain("P263 approver's approval delegated to P263 delegate");
    expect(JSON.stringify(history[1].changes)).toContain("on behalf of P263 approver");
  });

  it("never overrides the approver, never goes to the manager or the approver, and is only for the current manager", async () => {
    const { recordId, approvalId } = await waiting(kind, `${kind} refused`);
    await expect(delegateLevelApproval(kind, approvalId, people.manager.id, people.manager)).rejects.toThrow("Choose someone else.");
    await expect(delegateLevelApproval(kind, approvalId, people.approver.id, people.manager)).rejects.toThrow("Choose someone other than the approver.");
    await expect(delegateLevelApproval(kind, approvalId, people.delegate.id, people.other)).rejects.toThrow(only(kind, "delegate this approval"));
    // The approver's own choice stands until taken back.
    await delegateLevelApproval(kind, approvalId, people.delegate.id, people.approver);
    await expect(delegateLevelApproval(kind, approvalId, people.other.id, people.manager)).rejects.toThrow("This approval is delegated already. Take it back first.");
    // A new manager takes over; the old one no longer can.
    await setManager(kind, recordId, people.successor.id);
    await expect(takeBackLevelApproval(kind, approvalId, people.manager)).rejects.toThrow(only(kind, "take this approval back"));
    await takeBackLevelApproval(kind, approvalId, people.successor);
    expect((await load(kind, approvalId)).delegatedToId).toBeNull();
    expect(await mailTo(recordId, people.approver, "Approval back with you:")).toBe(1);
    await delegateLevelApproval(kind, approvalId, people.other.id, people.successor);
    expect((await load(kind, approvalId)).delegatedToId).toBe(people.other.id);
  });

  it("lets the manager and the approver each take back the other's delegation", async () => {
    const { recordId, approvalId } = await waiting(kind, `${kind} taken back`);
    await delegateLevelApproval(kind, approvalId, people.delegate.id, people.manager);
    await takeBackLevelApproval(kind, approvalId, people.approver);
    expect((await load(kind, approvalId)).delegatedToId).toBeNull();
    // The approver took back their own approval, so nobody else needs telling.
    expect(await mailTo(recordId, people.approver, "Approval back with you:")).toBe(0);
    await delegateLevelApproval(kind, approvalId, people.delegate.id, people.approver);
    await takeBackLevelApproval(kind, approvalId, people.manager);
    expect((await load(kind, approvalId)).delegatedToId).toBeNull();
    expect(await canAct(kind, approvalId, people.approver)).toBe(true);
    const taken = await db.auditLog.findMany({ where: { entityId: recordId, action: `${KEY[kind]}delegation_taken_back` }, orderBy: { createdAt: "asc" } });
    expect(taken.map((h) => h.actorId)).toEqual([people.approver.id, people.manager.id]);
    expect(JSON.stringify(taken[1].changes)).toContain("P263 approver's approval taken back from P263 delegate");
  });
});

describe("problems", () => {
  it("have no manager path: only the approver delegates", async () => {
    const p = await createProblem({ title: `${P}problem`, technicianId: people.manager.id }, people.manager);
    await addApprovalLevel(p.id, { name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, people.manager);
    const a = await db.problemApproval.findFirstOrThrow({ where: { level: { problemId: p.id } } });
    await expect(delegateLevelApproval("problem", a.id, people.delegate.id, people.manager)).rejects.toThrow("Only the approver can delegate this approval.");
  });
});
