// Phase 443 on the real database: an administrator moves what waits on the approval of someone who
// has left; a page knows whether a mail rule is on; and Closure rules sits with the Helpdesk pages.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ADMIN_SECTIONS } from "@/app/(console)/admin/nav";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { createProblem } from "@/lib/problems/service";
import { createRelease } from "@/lib/releases/service";
import { eventIsOn } from "@/lib/requests/event-on";
import { createRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";
import { movableApprovals, moveApprovals } from "@/lib/users/move-approvals";
import { workWithPerson } from "@/lib/users/work-with-person";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const MARK = "@p443.int.test";
const P = "INTP443 ";
type Person = Actor & { id: string; name: string; type: "user" };
const who = {} as Record<"admin" | "leaver" | "next" | "other" | "customer", Person>;
let delegation: Awaited<ReturnType<typeof getSetting<"delegation">>>;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const named = { where: { title: { startsWith: P } }, select: { id: true } } as const;
  const [reqs, problems, changes, releases, orders] = await Promise.all([
    db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } }),
    db.problem.findMany(named),
    db.change.findMany(named),
    db.release.findMany(named),
    db.purchaseOrder.findMany(named),
  ]);
  const ids = (rows: { id: string }[]) => ({ where: { id: { in: rows.map((r) => r.id) } } });
  const records = [...reqs, ...problems, ...changes, ...releases, ...orders].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...records, ...uids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: records } }, { subject: { contains: P } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany(ids(reqs));
  await db.problem.deleteMany(ids(problems));
  await db.change.deleteMany(ids(changes));
  await db.release.deleteMany(ids(releases));
  await db.purchaseOrder.deleteMany(ids(orders));
  await db.role.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  delegation = await getSetting("delegation");
  for (const key of ["admin", "leaver", "next", "other", "customer"] as const) {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P443 ${key}`, userType: key === "customer" ? "REQUESTER" : "TECHNICIAN", isActive: key !== "leaver" } });
    who[key] = { id: u.id, name: u.name, type: "user" };
  }
});

afterAll(async () => {
  await saveSetting("delegation", delegation);
  await cleanup();
  await db.$disconnect();
});

const request = (subject: string, requesterId = who.customer.id) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, who.admin, { source: "console" });
type Asked = { approverId: string; delegatedToId?: string };
const stage = (requestId: string, n: number, approvals: Asked[], isActive = true) => db.approvalStage.create({ data: { requestId, stage: n, isActive, approvals: { create: approvals } }, include: { approvals: true } });
const mailsTo = (key: keyof typeof who, entityId: string) => db.emailMessage.count({ where: { entityId, toAddresses: { has: `${key}${MARK}` } } });
const move = (to: keyof typeof who = "next") => moveApprovals(who.leaver.id, `${to}${MARK}`, who.admin);
const nameOf = async (id: string) => (await db.approval.findUniqueOrThrow({ where: { id }, include: { approver: true } })).approver.name;

describe("moving the approvals of someone who has left", () => {
  it("moves request approvals, later stages too, and tells the new approver only of what waits now", async () => {
    // Moving is not delegating: it works with delegation switched off.
    await saveSetting("delegation", { ...delegation, enabled: false });
    const r = await request("Two stages");
    await db.request.update({ where: { id: r.id }, data: { approvalStatus: "PENDING" } });
    const now = await stage(r.id, 1, [{ approverId: who.leaver.id }]);
    const later = await stage(r.id, 2, [{ approverId: who.leaver.id }], false);
    await db.approval.update({ where: { id: now.approvals[0].id }, data: { reminderCount: 3, remindedAt: new Date() } });
    expect(await movableApprovals(who.leaver.id)).toBe(2);

    expect(await move()).toEqual({ to: "P443 next", moved: 2, returned: 0, left: [] });
    expect(await nameOf(now.approvals[0].id)).toBe("P443 next");
    expect(await nameOf(later.approvals[0].id)).toBe("P443 next");
    expect(await db.approval.findUniqueOrThrow({ where: { id: now.approvals[0].id } })).toMatchObject({ status: "PENDING", reminderCount: 0, remindedAt: null });
    expect(await mailsTo("next", r.id)).toBe(1);
    const history = await db.auditLog.findMany({ where: { entityId: r.id, action: "approval.moved" } });
    expect(history).toHaveLength(2);
    expect(JSON.stringify(history[0].changes)).toContain("Moved from P443 leaver to P443 next");
    expect(await movableApprovals(who.leaver.id)).toBe(0);
    expect((await workWithPerson(who.leaver.id, { technician: true })).open).toEqual([]);
    expect(await db.auditLog.count({ where: { entityType: "User", entityId: who.leaver.id, actorId: who.admin.id } })).toBe(1);
  });

  it("gives an approval delegated to them back to its own approver", async () => {
    const r = await request("Delegated");
    const s = await stage(r.id, 1, [{ approverId: who.other.id, delegatedToId: who.leaver.id }]);
    expect(await move()).toMatchObject({ moved: 0, returned: 1, left: [] });
    expect(await db.approval.findUniqueOrThrow({ where: { id: s.approvals[0].id } })).toMatchObject({ approverId: who.other.id, delegatedToId: null, status: "PENDING" });
    expect(await mailsTo("other", r.id)).toBe(1);
    expect(await mailsTo("next", r.id)).toBe(0);
  });

  it("leaves what the new approver may not take, and says why", async () => {
    const own = await request("Raised by them", who.next.id);
    await stage(own.id, 1, [{ approverId: who.leaver.id }]);
    const both = await request("Both asked");
    const s = await stage(both.id, 1, [{ approverId: who.leaver.id }, { approverId: who.next.id }]);
    const result = await move();
    expect(result).toMatchObject({ moved: 0, returned: 0 });
    expect(result.left.map((l) => l.why)).toEqual(["P443 next raised it", "P443 next is asked for this approval already"]);
    expect(await db.approval.count({ where: { stageId: s.id, status: "PENDING" } })).toBe(2);
    // Someone else can take both.
    expect(await move("other")).toMatchObject({ moved: 2, left: [] });
  });

  it("does not touch a decided approval, nor one a working delegate has", async () => {
    const r = await request("Decided");
    const s = await db.approvalStage.create({ data: { requestId: r.id, stage: 1, isActive: true, approvals: { create: { approverId: who.leaver.id, status: "APPROVED" } } }, include: { approvals: true } });
    const away = await request("Away");
    const d = await stage(away.id, 1, [{ approverId: who.leaver.id, delegatedToId: who.other.id }]);
    expect(await move()).toMatchObject({ moved: 0, returned: 0, left: [] });
    expect(await nameOf(s.approvals[0].id)).toBe("P443 leaver");
    expect(await nameOf(d.approvals[0].id)).toBe("P443 leaver");
    await db.request.deleteMany({ where: { id: { in: [r.id, away.id] } } });
  });

  it("moves problem, change and release approvals and CAB votes, to technicians only", async () => {
    const approvals = { create: { approverId: who.leaver.id } };
    const problem = await createProblem({ title: `${P}Outage` }, who.admin);
    await db.problemApprovalLevel.create({ data: { problemId: problem.id, position: 1, name: "L1", isActive: true, approvals } });
    const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const change = (await createChange({ title: `${P}Patch`, workflowId }, who.admin, { canChooseWorkflow: true })).change;
    await db.changeApprovalLevel.create({ data: { changeId: change.id, stage: "submission", position: 1, name: "L1", isActive: true, approvals } });
    const release = await createRelease({ title: `${P}Roll-out` }, who.admin);
    await db.releaseApprovalLevel.create({ data: { releaseId: release.id, stage: "submission", position: 1, name: "L1", isActive: true, approvals } });
    const voted = (await createChange({ title: `${P}Vote`, workflowId }, who.admin, { canChooseWorkflow: true })).change;
    await db.change.update({ where: { id: voted.id }, data: { stage: "cab" } });
    const round = await db.cabRound.create({ data: { changeId: voted.id, round: 1, cabName: "CAB", rule: "ALL", votes: { create: { approverId: who.leaver.id } } } as never });

    const refused = await move("customer");
    expect(refused).toMatchObject({ moved: 0, returned: 0 });
    expect(refused.left).toHaveLength(4);
    expect(new Set(refused.left.map((l) => l.why))).toEqual(new Set(["only technicians approve these"]));

    expect(await move()).toMatchObject({ moved: 4, returned: 0, left: [] });
    expect(await db.problemApproval.count({ where: { approverId: who.next.id } })).toBe(1);
    expect(await db.changeApproval.count({ where: { approverId: who.next.id } })).toBe(1);
    expect(await db.releaseApproval.count({ where: { approverId: who.next.id } })).toBe(1);
    expect(await db.cabVote.count({ where: { roundId: round.id, approverId: who.next.id, decision: "PENDING" } })).toBe(1);
    for (const [id, action] of [[problem.id, "approval.moved"], [change.id, "change.approval_moved"], [release.id, "release.approval_moved"], [voted.id, "change.cab_vote_moved"]]) {
      expect(await db.auditLog.count({ where: { entityId: id, action } }), action).toBe(1);
      expect(await mailsTo("next", id), action).toBe(1);
    }
  });

  it("puts the new approver on purchase order steps, when they may approve purchases", async () => {
    let orderNumber = ((await db.purchaseOrder.aggregate({ _max: { number: true } }))._max.number ?? 0) + 1;
    const vendor = await db.vendor.findFirst({ select: { id: true } });
    const step = (requestedById: string, title: string) =>
      db.purchaseOrder.create({
        data: { number: orderNumber++, title: `${P}${title}`, requestedById, status: "PENDING_APPROVAL", ...(vendor ? { vendorId: vendor.id } : {}), approvals: { create: [{ levelName: "Finance", approverIds: [who.leaver.id], sortOrder: 0 }] } } as never,
      });
    const order = await step(who.other.id, "Laptops");
    expect((await move()).left).toMatchObject([{ why: "P443 next may not approve purchases" }]);

    const role = await db.role.create({ data: { name: `${P}Buyer`, permissions: { create: { module: "purchases", action: "approve", scope: "ALL" } } } });
    await db.userRole.create({ data: { userId: who.next.id, roleId: role.id } });
    const own = await step(who.next.id, "Their own order");
    const result = await move();
    expect(result).toMatchObject({ moved: 1 });
    expect(result.left).toMatchObject([{ why: "P443 next raised it" }]);
    expect((await db.purchaseApproval.findFirstOrThrow({ where: { orderId: order.id } })).approverIds).toEqual([who.next.id]);
    expect((await db.purchaseApproval.findFirstOrThrow({ where: { orderId: own.id } })).approverIds).toEqual([who.leaver.id]);
    expect(await mailsTo("next", order.id)).toBe(1);
  });

  it("is refused for someone who can still decide, for the administrator themself and for an unknown address", async () => {
    await expect(moveApprovals(who.other.id, `next${MARK}`, who.admin)).rejects.toThrow("This person can still sign in and decide");
    await expect(move("admin")).rejects.toThrow("you cannot give these approvals to yourself");
    await expect(move("leaver")).rejects.toThrow("No active person who can sign in has that email address.");
    await expect(moveApprovals(who.leaver.id, "  ", who.admin)).rejects.toThrow("Enter the new approver's email address.");
  });
});

describe("the other two", () => {
  it("knows whether the mail about a decided approval is on", async () => {
    const event = "request.approval.decided.requester";
    const before = await db.notificationTemplate.findUnique({ where: { event } });
    try {
      await db.notificationTemplate.deleteMany({ where: { event } });
      expect(await eventIsOn(event)).toBe(false);
      await db.notificationTemplate.create({ data: { event, subject: "s", body: "b", enabled: true } });
      expect(await eventIsOn(event)).toBe(true);
      await db.notificationTemplate.update({ where: { event }, data: { enabled: false } });
      expect(await eventIsOn(event)).toBe(false);
      expect(await eventIsOn("no.such.event")).toBe(false);
    } finally {
      await db.notificationTemplate.deleteMany({ where: { event } });
      if (before) await db.notificationTemplate.create({ data: { ...before, recipients: before.recipients ?? undefined } });
    }
  });

  it("lists Closure rules with the pages of the right it asks for", () => {
    const inSection = ADMIN_SECTIONS.filter((s) => s.links.some((l) => l.href === "/admin/closure-rules"));
    expect(inSection.map((s) => s.module)).toEqual(["admin.helpdesk"]);
  });
});