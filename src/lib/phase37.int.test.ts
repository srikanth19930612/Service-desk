// Phase 37: the rules behind the requester portal's new screens, through the helpers they share.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { pendingApprovalCount as countPending, pendingDecisions } from "@/lib/my-approvals";
import { ownTabWhere, parseSummaryFilter, portalRequestWhere, requesterMaySeeSolution, SUMMARY_FILTERS, type SummaryFilter } from "@/lib/portal";
import { reopensOnReply } from "@/lib/requests/reopen";
import { addComment, createRequest, updateRequest } from "@/lib/requests/service";
import { decideApproval, submitForApproval } from "@/lib/requests/service-extras";
import { getSetting } from "@/lib/settings";
import { createSolution } from "@/lib/solutions/service";

/** The count, with Home's list (Phase 435) checked against it each time: the same decisions, no more, no fewer. */
const pendingApprovalCount = async (userId: string) => {
  const [count, list] = await Promise.all([countPending(userId), pendingDecisions(userId, 500)]);
  expect(list).toHaveLength(count);
  return count;
};

const MARK = "@p37.int.test";
const P = "INTP37 ";
const DAY = 86_400_000;

type Who = { id: string; name: string; type: "user" };
let tech: Who;
let requester: Who;
/** Owns only the My summary test's requests, so its counts are exact. */
let owner: Who;
let colleague: Who;
let approver: Who;
let delegator: Who;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const cids = changes.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { entityType: "Change", entityId: { in: cids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Change", entityId: { in: cids } } });
  await db.change.deleteMany({ where: { id: { in: cids } } });
  await db.status.deleteMany({ where: { name: { startsWith: P } } });
  const solutions = await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const sids = solutions.map((s) => s.id);
  await db.auditLog.deleteMany({ where: { entityType: "Solution", entityId: { in: sids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Solution", entityId: { in: sids } } });
  await db.solution.deleteMany({ where: { id: { in: sids } } });
  await db.userGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const mk = async (n: string, type: "TECHNICIAN" | "REQUESTER") => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P37 ${n}`, userType: type, ...(type === "TECHNICIAN" ? { roles: { create: { roleId: admin.id } } } : {}) } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  tech = await mk("tech", "TECHNICIAN");
  requester = await mk("requester", "REQUESTER");
  owner = await mk("owner", "REQUESTER");
  colleague = await mk("colleague", "REQUESTER");
  approver = await mk("approver", "REQUESTER");
  delegator = await mk("delegator", "REQUESTER");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
const idsOf = async (where: Prisma.RequestWhereInput) => (await db.request.findMany({ where, select: { id: true } })).map((r) => r.id).sort();

describe("a requester's reply that reopens a request", () => {
  const now = new Date("2026-10-20T12:00:00Z");
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  const settings = { reopenWithinHours: 240, reopenFromStatusIds: [] as string[] };
  const resolved = (over: Partial<Parameters<typeof reopensOnReply>[0]> = {}): Parameters<typeof reopensOnReply>[0] => ({
    statusId: "resolved-id",
    status: { statusType: "COMPLETED", systemKey: "resolved", stopTimer: true },
    closedAt: null,
    resolvedAt: ago(3),
    updatedAt: ago(1),
    editorWaitingSince: null,
    ...over,
  });

  const closed = (over: Partial<Parameters<typeof reopensOnReply>[0]> = {}) => resolved({ statusId: "closed-id", status: { statusType: "COMPLETED", systemKey: "closed", stopTimer: true }, closedAt: ago(3), ...over });

  it("reopens within the window and not after it", () => {
    expect(reopensOnReply(resolved(), settings, now)).toBe(true);
    expect(reopensOnReply(closed({ closedAt: ago(10) }), settings, now)).toBe(true);
    expect(reopensOnReply(closed({ closedAt: ago(11) }), settings, now)).toBe(false);
    expect(reopensOnReply(closed(), { ...settings, reopenWithinHours: 0 }, now)).toBe(false);
    // Phase 439: resolved and not closed yet: the requester is still asked, however late they answer.
    expect(reopensOnReply(resolved({ resolvedAt: ago(60) }), settings, now)).toBe(true);
  });

  it("counts from closing, else resolving, else the last update", () => {
    expect(reopensOnReply(closed({ closedAt: ago(20), resolvedAt: ago(2) }), settings, now)).toBe(false);
    expect(reopensOnReply(closed({ closedAt: ago(2), resolvedAt: ago(20) }), settings, now)).toBe(true);
    expect(reopensOnReply(closed({ closedAt: null, resolvedAt: null, updatedAt: ago(2) }), settings, now)).toBe(true);
    expect(reopensOnReply(closed({ closedAt: null, resolvedAt: null, updatedAt: ago(30) }), settings, now)).toBe(false);
  });

  it("leaves canceled requests alone unless the list names Canceled", () => {
    const canceled = resolved({ statusId: "canceled-id", status: { statusType: "COMPLETED", systemKey: "canceled", stopTimer: true }, closedAt: ago(1) });
    expect(reopensOnReply(canceled, settings, now)).toBe(false);
    expect(reopensOnReply(canceled, { ...settings, reopenFromStatusIds: ["canceled-id"] }, now)).toBe(true);
  });

  it("reopens only from the statuses listed, when there is a list", () => {
    const onlyResolved = { ...settings, reopenFromStatusIds: ["resolved-id"] };
    expect(reopensOnReply(closed({ closedAt: ago(1) }), onlyResolved, now)).toBe(false);
    expect(reopensOnReply(resolved(), onlyResolved, now)).toBe(true);
  });

  it("never applies to a request still in progress", () => {
    expect(reopensOnReply(resolved({ status: { statusType: "IN_PROGRESS", systemKey: "open", stopTimer: false } }), settings, now)).toBe(false);
  });

  it("agrees with what a requester's message does to the request", async () => {
    // The request page tells the requester whether a reply reopens; the reply itself must do the same.
    const settingsNow = await getSetting("requests");
    for (const [key, label] of [
      ["resolved", "fixed yesterday"],
      ["canceled", "withdrawn yesterday"],
    ] as const) {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}${label}`, requesterId: requester.id, description: "x" }, tech);
      await db.request.update({ where: { id: r.id }, data: { statusId: await statusId(key), resolvedAt: new Date(Date.now() - DAY), closedAt: key === "canceled" ? new Date(Date.now() - DAY) : null } });
      const before = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } });
      const expected = reopensOnReply(before, settingsNow);
      await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "It is broken again." }, requester);
      const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } });
      expect(after.status.statusType === "IN_PROGRESS").toBe(expected);
      if (key === "canceled" && !settingsNow.reopenFromStatusIds.includes(before.statusId)) expect(expected).toBe(false);
    }
  });
});

describe("My summary", () => {
  it("parses only the known filters", () => {
    expect(parseSummaryFilter("pending")).toBe("pending");
    expect(parseSummaryFilter("confirm")).toBe("confirm");
    for (const v of ["constructor", "toString", "", "PENDING", undefined, ["pending"]]) expect(parseSummaryFilter(v)).toBeNull();
  });

  it("counts the requester's own requests per filter, and each count is its list's total", async () => {
    const [open, onHold, resolved, closed, canceled] = await Promise.all(["open", "on_hold", "resolved", "closed", "canceled"].map(statusId));
    // A completed status without a system key, as an administrator may add.
    const archived = (await db.status.create({ data: { name: `${P}Archived`, statusType: "COMPLETED", stopTimer: true } })).id;
    const raise = async (label: string, status: string, opts: { awaiting?: boolean; for?: Who; by?: Who; deleted?: boolean } = {}) => {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}${label}`, requesterId: (opts.for ?? owner).id, description: "x" }, opts.by ?? tech);
      await db.request.update({ where: { id: r.id }, data: { statusId: status, awaitingSince: opts.awaiting ? new Date() : null, isDeleted: opts.deleted ?? false } });
      return r.id;
    };
    const r = {
      open: await raise("open", open),
      openAwaiting: await raise("open awaiting", open, { awaiting: true }),
      heldAwaiting: await raise("on hold awaiting", onHold, { awaiting: true }),
      held: await raise("on hold", onHold),
      resolved: await raise("resolved", resolved),
      closed: await raise("closed", closed),
      canceled: await raise("canceled", canceled),
      archived: await raise("archived", archived),
      // Raised by the requester for a colleague: theirs to follow as well.
      forColleague: await raise("for a colleague", open, { for: colleague, by: owner }),
    };
    const colleagues = await raise("the colleague's own", open, { for: colleague });
    await raise("in the trash", open, { deleted: true });

    const want: Record<SummaryFilter, string[]> = {
      pending: [r.open, r.openAwaiting, r.forColleague],
      on_hold: [r.heldAwaiting, r.held],
      awaiting: [r.openAwaiting, r.heldAwaiting],
      done: [r.closed, r.canceled, r.archived],
      confirm: [r.resolved],
    };
    for (const k of Object.keys(SUMMARY_FILTERS) as SummaryFilter[]) {
      const where = ownTabWhere(owner.id, SUMMARY_FILTERS[k].tab, k);
      const list = await idsOf(where);
      expect(list, k).toEqual([...want[k]].sort());
      expect(await db.request.count({ where }), k).toBe(list.length);
    }

    const openTab = await idsOf(ownTabWhere(owner.id, "open"));
    const closedTab = await idsOf(ownTabWhere(owner.id, "closed"));
    expect(openTab).toEqual([r.open, r.openAwaiting, r.heldAwaiting, r.held, r.forColleague].sort());
    expect(closedTab).toEqual([r.resolved, r.closed, r.canceled, r.archived].sort());
    // Without a filter a tab is the requester's own requests of that status type.
    expect(openTab).toEqual(await idsOf({ AND: [portalRequestWhere(owner.id), { status: { statusType: "IN_PROGRESS" } }] }));
    // Completed and To confirm split the closed tab; Pending and On hold split the open one.
    expect([...want.done, ...want.confirm].sort()).toEqual(closedTab);
    expect(want.done.filter((id) => want.confirm.includes(id))).toEqual([]);
    expect([...want.pending, ...want.on_hold].sort()).toEqual(openTab);
    // A filter that belongs to the other tab is ignored.
    expect(await idsOf(ownTabWhere(owner.id, "open", "done"))).toEqual(openTab);
    expect(await idsOf(ownTabWhere(owner.id, "closed", "pending"))).toEqual(closedTab);
    // The colleague sees the request raised for them, never the requester's own.
    expect(await idsOf(ownTabWhere(colleague.id, "open", "pending"))).toEqual([r.forColleague, colleagues].sort());
  });
});

describe("articles for requesters", () => {
  it("follow the article's user groups, for its page, its vote and its files alike", async () => {
    const group = await db.userGroup.create({ data: { name: `${P}Finance` } });
    const s = await createSolution({ title: `${P}Expense claims`, content: "File them by Friday.", isPublic: true }, tech, { submit: true, canApprove: true, userGroupIds: [group.id] });
    const open = (await getSetting("solutions")).portalSearch;
    expect(await requesterMaySeeSolution(requester.id, s)).toBe(false);
    await db.userGroupMember.create({ data: { groupId: group.id, userId: requester.id } });
    // Only while the knowledge base is open to the portal.
    expect(await requesterMaySeeSolution(requester.id, s)).toBe(open);
  });
});

describe("approvals waiting on a person", () => {
  it("counts pending request approvals and CAB votes, a delegator's included", async () => {
    const raise = (label: string) => createRequest({ kind: "SERVICE_REQUEST", subject: `${P}${label}`, requesterId: requester.id, description: "x" }, tech);
    const stage = async (label: string, approverId: string, data: { isActive?: boolean; decided?: boolean; deleted?: boolean } = {}) => {
      const req = await raise(label);
      await db.approvalStage.create({
        data: {
          requestId: req.id,
          stage: 1,
          isActive: data.isActive ?? true,
          approvals: { create: { approverId, ...(data.decided ? { status: "APPROVED" as const, actedAt: new Date() } : {}) } },
        },
      });
      if (data.deleted) await db.request.update({ where: { id: req.id }, data: { isDeleted: true } });
    };
    await stage("approve mine", approver.id);
    await stage("approve delegated", delegator.id);
    // Not counted: a stage not reached yet, a decided approval and a request in the trash.
    await stage("approve later", approver.id, { isActive: false });
    await stage("approve decided", approver.id, { decided: true });
    await stage("approve trashed", approver.id, { deleted: true });

    const workflow = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } });
    const { change } = await createChange({ title: `${P}cab vote`, workflowId: workflow.id }, tech, { canChooseWorkflow: true });
    await db.change.update({ where: { id: change.id }, data: { stage: "cab" } });
    // An earlier round's vote no longer counts; the current round has one vote each.
    await db.cabRound.create({ data: { changeId: change.id, round: 1, cabName: `${P}board`, rule: "ALL", status: "REJECTED", isCurrent: false, votes: { create: [{ approverId: approver.id }] } } });
    await db.cabRound.create({ data: { changeId: change.id, round: 2, cabName: `${P}board`, rule: "ALL", votes: { create: [{ approverId: approver.id }, { approverId: delegator.id }] } } });

    expect(await pendingApprovalCount(approver.id)).toBe(2);
    expect(await pendingApprovalCount(delegator.id)).toBe(2);

    // While the delegator is away, their approval and vote wait on the approver too.
    const delegation = await db.approvalDelegation.create({
      data: { delegatorId: delegator.id, delegateId: approver.id, startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + DAY) },
    });
    expect(await pendingApprovalCount(approver.id)).toBe(4);
    expect(await pendingApprovalCount(delegator.id)).toBe(2);

    await db.approvalDelegation.update({ where: { id: delegation.id }, data: { endsAt: new Date(Date.now() - 60_000) } });
    expect(await pendingApprovalCount(approver.id)).toBe(2);

    // A change that left the CAB stage no longer waits on its voters.
    await db.change.update({ where: { id: change.id }, data: { stage: "implementation" } });
    expect(await pendingApprovalCount(approver.id)).toBe(1);
    expect(await pendingApprovalCount(colleague.id)).toBe(0);
  });

  it("drops a request canceled while it waits, and its approval can no longer be decided", async () => {
    const req = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}canceled while waiting`, requesterId: requester.id, description: "x" }, tech);
    await submitForApproval(req.id, [[colleague.id]], tech);
    expect(await pendingApprovalCount(colleague.id)).toBe(1);
    const canceled = await db.status.findFirstOrThrow({ where: { systemKey: "canceled" } });
    await updateRequest(req.id, { statusId: canceled.id }, requester);
    expect(await pendingApprovalCount(colleague.id)).toBe(0);

    // Approving it anyway (a page left open) is refused, and the request stays canceled.
    const approval = await db.approval.findFirstOrThrow({ where: { stage: { requestId: req.id }, approverId: colleague.id } });
    await expect(decideApproval(approval.id, "APPROVED", null, colleague)).rejects.toThrow("no longer waiting for approval");
    const after = await db.request.findUniqueOrThrow({ where: { id: req.id }, include: { status: true } });
    expect(after.status.systemKey).toBe("canceled");
    expect((await db.approval.findUniqueOrThrow({ where: { id: approval.id } })).status).toBe("PENDING");
    // Nor can a finished request be sent for approval.
    const done = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}closed then sent`, requesterId: requester.id, description: "x" }, tech);
    const closed = await db.status.findFirstOrThrow({ where: { systemKey: "closed" } });
    await updateRequest(done.id, { statusId: closed.id, resolution: "Done." }, tech);
    await expect(submitForApproval(done.id, [[colleague.id]], tech)).rejects.toThrow("Reopen the request");

    // Reopened, the canceled request's approval waits again and can be decided.
    const open = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
    await updateRequest(req.id, { statusId: open.id }, tech);
    expect(await pendingApprovalCount(colleague.id)).toBe(1);
    await decideApproval(approval.id, "APPROVED", null, colleague);
    expect((await db.approval.findUniqueOrThrow({ where: { id: approval.id } })).status).toBe("APPROVED");
  });
});
