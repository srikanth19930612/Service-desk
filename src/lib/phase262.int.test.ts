// Phase 262: Phase 261's ad-hoc delegation of one approval, now for problem, change and release
// approval levels. For each kind: the approver hands it to an active technician, who decides it on
// their behalf; one hop; the approver acts as the settings allow and can always take it back; a
// delegate who cannot act, or ad-hoc delegation turned off, hands it back; the lists (scope) say
// the same as the checks (decisions); and a covered approver's own approvals leave their list.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { delegateLevelApproval, takeBackLevelApproval, type LevelKind } from "@/lib/approval-level-delegation";
import { addChangeApprovalLevel, decideChangeApproval, pendingChangeApprovalWhereIn } from "@/lib/changes/approvals";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { actingForApproval, approvalScopeFor, approverIdsFor, delegatedByScope, type ApprovalScope } from "@/lib/delegation";
import { pendingApprovalCount as countPending, pendingDecisions } from "@/lib/my-approvals";
import { addApprovalLevel, decideProblemApproval, pendingProblemApprovalWhereIn } from "@/lib/problems/approvals";
import { createProblem } from "@/lib/problems/service";
import { addReleaseApprovalLevel, decideReleaseApproval, pendingReleaseApprovalWhereIn } from "@/lib/releases/approvals";
import { createRelease } from "@/lib/releases/service";
import { getSetting, saveSetting } from "@/lib/settings";

/** The count, with Home's list (Phase 435) checked against it each time: the same decisions, no more, no fewer. */
const pendingApprovalCount = async (userId: string) => {
  const [count, list] = await Promise.all([countPending(userId), pendingDecisions(userId, 500)]);
  expect(list).toHaveLength(count);
  return count;
};

const MARK = "@p262.int.test";
const P = "INTP262 ";
type Person = { id: string; name: string; email: string; type: "user" };
const people: Record<"approver" | "delegate" | "other" | "owner" | "requester", Person> = {
  approver: { id: "", name: "P262 approver", email: `approver${MARK}`, type: "user" },
  delegate: { id: "", name: "P262 delegate", email: `delegate${MARK}`, type: "user" },
  other: { id: "", name: "P262 other", email: `other${MARK}`, type: "user" },
  owner: { id: "", name: "P262 owner", email: `owner${MARK}`, type: "user" },
  requester: { id: "", name: "P262 requester", email: `requester${MARK}`, type: "user" },
};
const KINDS: LevelKind[] = ["problem", "change", "release"];
/** Who may act besides the approver: the record's manager on changes and releases (Phase 263). */
const only = (kind: LevelKind, what: string) => `Only the approver${kind === "problem" ? "" : ` or the ${kind} manager`} can ${what}.`;
/** Each module's own history keys. */
const KEY = { problem: "approval.", change: "change.approval_", release: "release.approval_" } as const;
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
  await db.approvalDelegation.deleteMany({ where: { delegatorId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  delegation = await getSetting("delegation");
  for (const [key, p] of Object.entries(people)) {
    p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  }
});

afterAll(async () => {
  await saveSetting("delegation", delegation);
  await cleanup();
  await db.$disconnect();
});

const set = (over: Partial<typeof delegation>) => saveSetting("delegation", { ...delegation, enabled: true, adHoc: true, originalApproverActs: true, approvals: "none", ...over });

/** A record of this kind with one approval waiting for the approver; returns the record and the approval. */
async function waiting(kind: LevelKind, title: string) {
  const owner = people.owner;
  if (kind === "problem") {
    const p = await createProblem({ title: `${P}${title}`, technicianId: owner.id }, owner);
    await addApprovalLevel(p.id, { name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, owner);
    return { recordId: p.id, approvalId: (await db.problemApproval.findFirstOrThrow({ where: { level: { problemId: p.id } } })).id };
  }
  if (kind === "change") {
    const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}${title}`, workflowId, ownerId: owner.id }, owner, { canChooseWorkflow: true });
    await addChangeApprovalLevel(change.id, { stage: change.stage, name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, owner);
    return { recordId: change.id, approvalId: (await db.changeApproval.findFirstOrThrow({ where: { level: { changeId: change.id } } })).id };
  }
  const r = await createRelease({ title: `${P}${title}`, managerId: owner.id }, owner);
  await addReleaseApprovalLevel(r.id, { stage: "submission", name: "Lead", rule: "ANYONE", approvers: [people.approver.id] }, owner);
  return { recordId: r.id, approvalId: (await db.releaseApproval.findFirstOrThrow({ where: { level: { releaseId: r.id } } })).id };
}

const decide = (kind: LevelKind, approvalId: string, who: Person) =>
  kind === "problem" ? decideProblemApproval(approvalId, "APPROVED", null, who) : kind === "change" ? decideChangeApproval(approvalId, "APPROVED", null, who) : decideReleaseApproval(approvalId, "APPROVED", null, who);

const load = (kind: LevelKind, id: string) =>
  kind === "problem"
    ? db.problemApproval.findUniqueOrThrow({ where: { id } })
    : kind === "change"
      ? db.changeApproval.findUniqueOrThrow({ where: { id } })
      : db.releaseApproval.findUniqueOrThrow({ where: { id } });

/** Whether a waiting approval of this kind is in this filter. */
const inList = async (kind: LevelKind, approvalId: string, scope: ApprovalScope) =>
  Boolean(
    kind === "problem"
      ? await db.problemApproval.count({ where: { AND: [pendingProblemApprovalWhereIn(scope), { id: approvalId }] } })
      : kind === "change"
        ? await db.changeApproval.count({ where: { AND: [pendingChangeApprovalWhereIn(scope), { id: approvalId }] } })
        : await db.releaseApproval.count({ where: { AND: [pendingReleaseApprovalWhereIn(scope), { id: approvalId }] } }),
  );

/** Whether the list (scope) and the check (decisions) agree for this person and approval. */
async function canAct(kind: LevelKind, approvalId: string, who: Person) {
  const check = Boolean(await actingForApproval(db, await load(kind, approvalId), who.id));
  expect(await inList(kind, approvalId, await approvalScopeFor(db, who.id))).toBe(check);
  return check;
}

describe.each(KINDS)("ad-hoc delegation of a %s approval", (kind) => {
  it("is refused while turned off, to anyone but the approver, and to a requester or the approver themself", async () => {
    await set({ adHoc: false });
    const { approvalId } = await waiting(kind, `${kind} off`);
    await expect(delegateLevelApproval(kind, approvalId, people.delegate.id, people.approver)).rejects.toThrow("Ad-hoc delegation of approvals is turned off.");
    await set({});
    await expect(delegateLevelApproval(kind, approvalId, people.delegate.id, people.other)).rejects.toThrow(only(kind, "delegate this approval"));
    await expect(delegateLevelApproval(kind, approvalId, people.approver.id, people.approver)).rejects.toThrow("Choose someone else.");
    await expect(delegateLevelApproval(kind, approvalId, people.requester.id, people.approver)).rejects.toThrow("Choose an active technician who can sign in.");
  });

  it("lets the delegate decide on the approver's behalf, one hop only, with history and mail", async () => {
    await set({});
    const { recordId, approvalId } = await waiting(kind, `${kind} decide`);
    await delegateLevelApproval(kind, approvalId, people.delegate.id, people.approver);
    expect(await db.emailMessage.count({ where: { entityId: recordId, toAddresses: { has: people.delegate.email }, textBody: { contains: "delegated their approval" } } })).toBe(1);
    expect(await canAct(kind, approvalId, people.delegate)).toBe(true);
    expect(await canAct(kind, approvalId, people.other)).toBe(false);
    expect(await canAct(kind, approvalId, people.approver)).toBe(true);
    expect(await pendingApprovalCount(people.delegate.id)).toBeGreaterThanOrEqual(1);
    // The delegate cannot pass it on.
    await expect(delegateLevelApproval(kind, approvalId, people.other.id, people.delegate)).rejects.toThrow(only(kind, "delegate this approval"));
    await decide(kind, approvalId, people.delegate);
    const history = await db.auditLog.findMany({ where: { entityId: recordId, action: { in: [`${KEY[kind]}delegated`, `${KEY[kind]}approved`] } }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => h.action)).toEqual([`${KEY[kind]}delegated`, `${KEY[kind]}approved`]);
    expect(JSON.stringify(history[0].changes)).toContain("Delegated to P262 delegate");
    expect(JSON.stringify(history[1].changes)).toContain("on behalf of P262 approver");
    // Decided, it cannot be delegated again, nor taken back: the delegation stays on record.
    expect((await load(kind, approvalId)).status).toBe("APPROVED");
    await expect(delegateLevelApproval(kind, approvalId, people.other.id, people.approver)).rejects.toThrow("This approval is no longer waiting for a decision.");
    await expect(takeBackLevelApproval(kind, approvalId, people.approver)).rejects.toThrow("This approval has been decided.");
    expect((await load(kind, approvalId)).delegatedToId).toBe(people.delegate.id);
    expect(await inList(kind, approvalId, delegatedByScope(people.approver.id))).toBe(false);
  });

  it("keeps the approver out while they may not act, hands it back when the delegate cannot, and is always taken back", async () => {
    await set({ originalApproverActs: false });
    const { recordId, approvalId } = await waiting(kind, `${kind} original waits`);
    await delegateLevelApproval(kind, approvalId, people.delegate.id, people.approver);
    expect(await canAct(kind, approvalId, people.approver)).toBe(false);
    await expect(decide(kind, approvalId, people.approver)).rejects.toThrow("This approval is assigned to someone else.");
    // Out of their own list, it is still in "Your delegated approvals" on My approvals, to take back.
    expect(await inList(kind, approvalId, delegatedByScope(people.approver.id))).toBe(true);
    // A delegate who can no longer sign in hands it back.
    await db.user.update({ where: { id: people.delegate.id }, data: { loginEnabled: false } });
    try {
      expect(await canAct(kind, approvalId, people.approver)).toBe(true);
      expect(await canAct(kind, approvalId, people.delegate)).toBe(false);
    } finally {
      await db.user.update({ where: { id: people.delegate.id }, data: { loginEnabled: true } });
    }
    // Ad-hoc delegation turned off: it counts for nothing, and taking it back still works.
    await set({ adHoc: false, originalApproverActs: false });
    expect(await canAct(kind, approvalId, people.delegate)).toBe(false);
    expect(await canAct(kind, approvalId, people.approver)).toBe(true);
    await expect(takeBackLevelApproval(kind, approvalId, people.delegate)).rejects.toThrow(only(kind, "take this approval back"));
    await takeBackLevelApproval(kind, approvalId, people.approver);
    expect((await load(kind, approvalId)).delegatedToId).toBeNull();
    expect(await inList(kind, approvalId, delegatedByScope(people.approver.id))).toBe(false);
    expect(await canAct(kind, approvalId, people.approver)).toBe(true);
    await expect(takeBackLevelApproval(kind, approvalId, people.approver)).rejects.toThrow("This approval is not delegated.");
    expect(await db.auditLog.count({ where: { entityId: recordId, action: `${KEY[kind]}delegation_taken_back` } })).toBe(1);
  });
});

describe("an approver covered by a delegation, with the original approver kept out", () => {
  it("finds their own problem, change and release approvals with the delegate, as the count does", async () => {
    await set({ originalApproverActs: false });
    const now = Date.now();
    const d = await db.approvalDelegation.create({ data: { delegatorId: people.approver.id, delegateId: people.delegate.id, startsAt: new Date(now - 60_000), endsAt: new Date(now + 86_400_000) } });
    try {
      // Approver-only lists (CAB votes, sign-offs) go by approverIdsFor, which leaves them out too.
      expect(await approverIdsFor(db, people.approver.id)).not.toContain(people.approver.id);
      for (const kind of KINDS) {
        const { approvalId } = await waiting(kind, `${kind} covered`);
        expect(await canAct(kind, approvalId, people.approver)).toBe(false);
        expect(await canAct(kind, approvalId, people.delegate)).toBe(true);
      }
    } finally {
      await db.approvalDelegation.delete({ where: { id: d.id } });
    }
  });
});
