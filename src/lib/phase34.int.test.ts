// Phase 34: the rules from the deep review, end to end through the services.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createActivity, updateActivity } from "@/lib/activities";
import { checkAssetMove } from "@/lib/assets/life-cycle";
import { AssetError, createAsset, updateAsset } from "@/lib/assets/service";
import { advanceStage, createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { checkModuleFormRules } from "@/lib/form-rule-modules";
import { createProblem, revokeProblemLifeCycle, updateProblem } from "@/lib/problems/service";
import { saveProject, saveTask as saveProjectTask } from "@/lib/projects/service";
import { closePurchase, PurchaseError, savePurchase } from "@/lib/purchases/service";
import { autoCompleteRequest } from "@/lib/requests/auto-complete";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { addComment, createRequest, RequestError, SYSTEM_ACTOR, updateRequest } from "@/lib/requests/service";
import { addWorklog, decideApproval, saveTask, sendApprovalReminders, submitForApproval } from "@/lib/requests/service-extras";
import { getSetting, saveSetting, type SettingKey } from "@/lib/settings";
import { onOperationalDay } from "@/lib/requests/approval-reminder-time";
import { loadCalendar } from "@/lib/requests/calendar";
import { DateTime } from "luxon";
import { sendTaskStartReminders } from "@/lib/tasks/reminders";
import { loadUserContext } from "@/lib/auth/user-context";
import { addTask, setTaskStatus, updateTask } from "@/lib/work/items";

const MARK = "@p34.int.test";
const P = "INTP34 ";

type Who = { id: string; name: string; type: "user" };
let tech: Who;
let other: Who;
let requester: Who;
const touched: SettingKey[] = ["closureRules", "requests", "approvals", "notifications", "itsm"];
const saved: Partial<Record<SettingKey, unknown>> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  for (const [entity, delegate] of [
    ["Problem", db.problem],
    ["Change", db.change],
    ["Project", db.project],
    ["PurchaseOrder", db.purchaseOrder],
  ] as const) {
    const rows = await (delegate as typeof db.problem).findMany({ where: { title: { startsWith: P } }, select: { id: true } });
    const ids = rows.map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: entity, entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: entity, entityId: { in: ids } } });
    await (delegate as typeof db.problem).deleteMany({ where: { id: { in: ids } } });
  }
  const acts = await db.activity.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: acts.map((a) => a.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: acts.map((a) => a.id) } } });
  await db.activity.deleteMany({ where: { id: { in: acts.map((a) => a.id) } } });
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Asset", entityId: { in: assets.map((a) => a.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.assetLifeCycle.deleteMany({ where: { name: { startsWith: P } } });
  await db.problemTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.problemLifeCycle.deleteMany({ where: { name: { startsWith: P } } });
  await db.formRule.deleteMany({ where: { name: { startsWith: P } } });
  await db.notificationTemplate.deleteMany({ where: { event: { in: ["request.assigned.requester"] }, subject: { startsWith: P } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const k of touched) saved[k] = await getSetting(k);
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const mk = async (n: string, type: "TECHNICIAN" | "REQUESTER", data: Record<string, unknown> = {}) => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P34 ${n}`, userType: type, ...(type === "TECHNICIAN" ? { roles: { create: { roleId: admin.id } } } : {}), ...data } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  tech = await mk("tech", "TECHNICIAN");
  other = await mk("other", "TECHNICIAN");
  requester = await mk("requester", "REQUESTER", { reportingToId: tech.id });
});

afterAll(async () => {
  for (const k of touched) await saveSetting(k, saved[k] as never);
  await cleanup();
  await db.$disconnect();
});

async function setRules(patch: (r: Awaited<ReturnType<typeof getSetting<"closureRules">>>) => void) {
  const r = await getSetting("closureRules");
  patch(r);
  await saveSetting("closureRules", r);
}

describe("tasks", () => {
  it("every kind of task keeps the shared fields and needs the mandatory ones before completing", async () => {
    await setRules((r) => (r.task.requiredFields = ["estimatedEffort", "actualEnd"]));
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}task rules`, requesterId: requester.id }, tech);
    const priority = await db.priority.findFirstOrThrow();
    const t = await saveTask(r.id, null, { title: `${P}check`, priorityId: priority.id, scheduledStart: new Date("2026-11-01T09:00:00Z"), scheduledEnd: new Date("2026-11-01T10:00:00Z") }, tech);
    expect(t.priorityId).toBe(priority.id);
    await expect(saveTask(r.id, null, { title: `${P}bad dates`, scheduledStart: new Date("2026-11-02T09:00:00Z"), scheduledEnd: new Date("2026-11-01T09:00:00Z") }, tech)).rejects.toBeInstanceOf(RequestError);
    await expect(saveTask(r.id, t.id, { title: t.title, status: "COMPLETED" }, tech)).rejects.toThrow(/Estimated effort, Actual end time/);
    await saveTask(r.id, t.id, { title: t.title, estimatedMinutes: 90, actualEnd: new Date() }, tech);
    const done = await saveTask(r.id, t.id, { title: t.title, status: "COMPLETED" }, tech);
    expect(done.status).toBe("COMPLETED");
    // Automation is not held back.
    const t2 = await saveTask(r.id, null, { title: `${P}auto` }, tech);
    await expect(saveTask(r.id, t2.id, { title: t2.title, status: "COMPLETED" }, SYSTEM_ACTOR)).resolves.toBeTruthy();

    const problem = await createProblem({ title: `${P}work tasks` }, tech);
    const owner = { kind: "problem" as const, id: problem.id };
    const wt = await addTask(owner, { title: `${P}analyse`, percentComplete: 10 }, tech);
    await expect(setTaskStatus(owner, wt.id, "COMPLETED", tech)).rejects.toThrow(/Estimated effort/);
    await updateTask(owner, wt.id, { title: wt.title, estimatedMinutes: 30, actualEnd: new Date() }, tech);
    await setTaskStatus(owner, wt.id, "COMPLETED", tech);
    expect((await db.workTask.findUniqueOrThrow({ where: { id: wt.id } })).status).toBe("COMPLETED");

    const actor = { id: tech.id, name: tech.name, userType: "TECHNICIAN" as const, groupIds: [] };
    const a = await createActivity({ title: `${P}renew certificate` }, actor);
    await expect(updateActivity(a.id, { status: "COMPLETED" }, actor)).rejects.toThrow(/Estimated effort/);
    await updateActivity(a.id, { estimatedMinutes: 60, actualEnd: new Date(), status: "COMPLETED" }, actor);

    const project = await saveProject(null, { title: `${P}rollout` }, tech);
    await expect(saveProjectTask(project.id, null, { title: "Cabling", percent: 100 }, tech)).rejects.toThrow(/Estimated effort/);
    const pt = await saveProjectTask(project.id, null, { title: "Cabling", percent: 100, estimatedHours: 2, actualEnd: new Date() }, tech);
    expect(pt).toBeTruthy();
    await setRules((r) => (r.task.requiredFields = []));
  });

  it("reminds the owner before the scheduled start, once per start", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}reminder`, requesterId: requester.id }, tech);
    const start = new Date(Date.now() + 20 * 60_000);
    const t = await saveTask(r.id, null, { title: `${P}call vendor`, ownerId: other.id, scheduledStart: start, notifyBeforeMinutes: 30 }, tech);
    const count = () => db.emailMessage.count({ where: { entityId: r.id, subject: { contains: "Starting soon" } } });
    const before = await count();
    await sendTaskStartReminders();
    expect(await count()).toBe(before + 1);
    await sendTaskStartReminders();
    expect(await count()).toBe(before + 1);
    expect((await db.requestTask.findUniqueOrThrow({ where: { id: t.id } })).startRemindedFor?.getTime()).toBe(start.getTime());
  });
});

describe("closure rules", () => {
  it("hold a request back until the mandatory fields, checklists and acknowledgement are there", async () => {
    await setRules((r) => {
      r.request.requiredFields = ["modeId", "worklog"];
      r.request.confirmAcknowledgement = true;
      r.request.requireClosureComments = true;
    });
    try {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}closing`, requesterId: requester.id, description: "x" }, tech);
      const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
      const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
      const err = await updateRequest(r.id, { statusId: resolved.id, resolution: "Fixed" }, tech).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(RequestError);
      const fe = (err as RequestError).fieldErrors ?? {};
      expect(fe.modeId).toBeTruthy();
      expect(fe.acknowledged).toBeTruthy();
      expect((err as RequestError).message).toContain("Worklog");
      const mode = await db.mode.findFirstOrThrow();
      await addWorklog(r.id, { minutes: 15 }, tech);
      await updateRequest(r.id, { modeId: mode.id }, tech);
      await updateRequest(r.id, { statusId: resolved.id, resolution: "Fixed" }, tech, { acknowledged: true });
      await expect(updateRequest(r.id, { statusId: closed.id }, tech, { acknowledged: true })).rejects.toMatchObject({ fieldErrors: { closureComments: expect.any(Array) } });
      await updateRequest(r.id, { statusId: closed.id, closureComments: "Done" }, tech, { acknowledged: true });
      // The system is never held back.
      const r2 = await createRequest({ kind: "INCIDENT", subject: `${P}closing by system`, requesterId: requester.id }, tech);
      await updateRequest(r2.id, { statusId: resolved.id, resolution: "Auto" }, SYSTEM_ACTOR);
    } finally {
      await setRules((r) => {
        r.request.requiredFields = [];
        r.request.confirmAcknowledgement = false;
        r.request.requireClosureComments = false;
      });
    }
  });

  it("move a request on its own when every task is finished", async () => {
    await setRules((r) => {
      r.request.autoComplete = "RESOLVED";
      r.request.autoCompleteWhen = "TASKS";
    });
    try {
      const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}auto complete`, requesterId: requester.id }, tech);
      await updateRequest(r.id, { resolution: "Handled by the tasks" }, tech);
      const a = await saveTask(r.id, null, { title: `${P}one` }, tech);
      const b = await saveTask(r.id, null, { title: `${P}two` }, tech);
      await saveTask(r.id, a.id, { title: a.title, status: "COMPLETED" }, tech);
      expect((await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } })).status.systemKey).not.toBe("resolved");
      await saveTask(r.id, b.id, { title: b.title, status: "COMPLETED" }, tech);
      expect((await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } })).status.systemKey).toBe("resolved");
      expect(await autoCompleteRequest(r.id)).toBe(false);
    } finally {
      await setRules((r) => (r.request.autoComplete = "NONE"));
    }
  });

  it("hold a problem back until a change is associated, and a change until its stage fields are filled", async () => {
    await setRules((r) => {
      r.problem.needChange = true;
      r.change = { submission: { fields: ["categoryId"], tasksDone: true, approvalsApproved: false } };
    });
    try {
      const p = await createProblem({ title: `${P}needs a change`, rootCause: "x", resolution: "y" }, tech);
      await expect(updateProblem(p.id, { status: "CLOSED" }, tech)).rejects.toThrow(/at least one change/);
      const standard = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } });
      const { change } = await createChange({ title: `${P}stage fields`, workflowId: standard.id }, tech, { canChooseWorkflow: true });
      await expect(advanceStage(change.id, null, tech)).rejects.toThrow(/Category before leaving Submission/);
      const category = await db.category.findFirstOrThrow();
      await db.change.update({ where: { id: change.id }, data: { categoryId: category.id } });
      await advanceStage(change.id, null, tech);
      await db.changeProblemLink.create({ data: { changeId: change.id, problemId: p.id } });
      await updateProblem(p.id, { status: "CLOSED" }, tech);
    } finally {
      await setRules((r) => {
        r.problem.needChange = false;
        r.change = {};
      });
    }
  });

  it("hold a purchase order back until the cost centre is on every line", async () => {
    await setRules((r) => (r.purchase.requiredFields = ["costCenter"]));
    try {
      const po = await savePurchase(null, { title: `${P}cables`, lines: [{ description: "Cable", quantity: 3, unitPrice: 5 }] }, tech);
      await db.purchaseOrder.update({ where: { id: po.id }, data: { status: "RECEIVED" } });
      await expect(closePurchase(po.id, tech)).rejects.toBeInstanceOf(PurchaseError);
      const cc = await db.costCenter.findFirstOrThrow();
      await db.purchaseLine.updateMany({ where: { orderId: po.id }, data: { costCenterId: cc.id } });
      await closePurchase(po.id, tech);
      expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe("CLOSED");
    } finally {
      await setRules((r) => (r.purchase.requiredFields = []));
    }
  });
});

describe("life cycles", () => {
  it("limit a problem's moves to its template's cycle until it is revoked", async () => {
    const lc = await db.problemLifeCycle.create({
      data: { name: `${P}analysis first`, transitions: { create: [{ fromStatus: "OPEN", toStatus: "IN_PROGRESS", label: "Analyse root cause" }, { fromStatus: "IN_PROGRESS", toStatus: "RESOLVED", requiredFields: ["workaround"] }] } },
    });
    const tpl = await db.problemTemplate.create({ data: { name: `${P}with a cycle`, lifeCycleId: lc.id } });
    const p = await createProblem({ title: `${P}cycled` }, tech, { templateId: tpl.id });
    expect(p.lifeCycleId).toBe(lc.id);
    await expect(updateProblem(p.id, { status: "PENDING" }, tech)).rejects.toThrow(/does not allow/);
    await updateProblem(p.id, { status: "IN_PROGRESS" }, tech);
    await expect(updateProblem(p.id, { status: "RESOLVED", rootCause: "r", resolution: "s" }, tech)).rejects.toThrow(/Fill in the fields/);
    await revokeProblemLifeCycle(p.id, tech);
    await updateProblem(p.id, { status: "PENDING" }, tech);
  });

  it("limit an asset's state changes for its product type", async () => {
    const product = await db.product.findFirstOrThrow({ where: { name: "Standard business laptop 14-inch" } });
    const [inStore, inUse, inRepair] = await Promise.all(["in_store", "in_use", "in_repair"].map((k) => db.assetState.findFirst({ where: { systemKey: k } })));
    if (!inStore || !inUse || !inRepair) return;
    await db.assetLifeCycle.create({ data: { name: `${P}laptops`, productTypeIds: [product.productTypeId], transitions: { create: [{ fromStateId: inStore.id, toStateId: inUse.id }] } } });
    const asset = await createAsset({ name: `${P}laptop`, productId: product.id }, tech);
    expect((await db.$transaction((tx) => checkAssetMove(tx, { stateId: asset.stateId, productTypeId: product.productTypeId }, inRepair.id, tech.id))).ok).toBe(false);
    await expect(updateAsset(asset.id, { stateId: inRepair.id }, tech)).rejects.toBeInstanceOf(AssetError);
    await updateAsset(asset.id, { stateId: inUse.id }, tech);
  });
});

describe("form rules for problems, changes and releases", () => {
  it("fill in and require fields on the server too", async () => {
    const priority = await db.priority.findFirstOrThrow();
    await db.formRule.create({
      data: {
        name: `${P}problem rule`,
        module: "PROBLEM",
        conditions: { match: "all", conditions: [{ field: "description", operator: "contains", value: "outage" }] },
        actions: [
          { type: "require", field: "groupId" },
          { type: "set", field: "priorityId", value: priority.id },
        ],
      },
    });
    const form = new FormData();
    form.set("title", "x");
    form.set("description", "Big outage");
    form.set("groupId", "");
    const errors = await checkModuleFormRules("PROBLEM", null, true, form);
    expect(errors?.groupId).toBeTruthy();
    expect(form.get("priorityId")).toBe(priority.id);
    const quiet = new FormData();
    quiet.set("description", "small thing");
    expect(await checkModuleFormRules("PROBLEM", null, true, quiet)).toBeNull();
    // Request forms never see module rules.
    expect(await db.formRule.count({ where: { module: "REQUEST", name: { startsWith: P } } })).toBe(0);
  });
});

describe("settings, approvals and notifications", () => {
  it("asks for a reason when the status changes and blocks worklogs on closed requests", async () => {
    const before = await getSetting("requests");
    await saveSetting("requests", { ...before, statusChangeReason: "ANY", statusReasonRequired: true, blockWorklogOnClosed: true });
    try {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}reasons`, requesterId: requester.id }, tech);
      const onHold = await db.status.findUniqueOrThrow({ where: { systemKey: "on_hold" } });
      await expect(updateRequest(r.id, { statusId: onHold.id }, tech)).rejects.toMatchObject({ fieldErrors: { reason: expect.any(Array) } });
      await updateRequest(r.id, { statusId: onHold.id }, tech, { reason: "Waiting for the vendor" });
      const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
      await updateRequest(r.id, { statusId: closed.id, resolution: "Done" }, SYSTEM_ACTOR);
      await expect(addWorklog(r.id, { minutes: 5 }, tech)).rejects.toThrow(/closed request/);
    } finally {
      await saveSetting("requests", before);
    }
  });

  it("approves automatically, tells the other approvers and reminds those still pending", async () => {
    const before = await getSetting("approvals");
    // Phase 251: reminders go at 10:00 on operational days, after more than one operational day.
    await saveSetting("approvals", { ...before, autoApproveRequester: true, notifyOtherApprovers: true, reminderDays: 2, reminderWaitDays: 1, reminderHour: 10, reminderMinute: 0 });
    try {
      const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}approvals`, requesterId: tech.id }, tech);
      // 10:05 on an operational day of the request site's calendar, whatever day the test runs.
      const cal = await loadCalendar(r.siteId);
      let at = DateTime.now().setZone(cal.timeZone).set({ hour: 10, minute: 5, second: 0, millisecond: 0 });
      while (!onOperationalDay(at.toJSDate(), cal)) at = at.plus({ days: 1 });
      const now = at.toJSDate();
      const longAgo = new Date(now.getTime() - 10 * 86_400_000);
      // Stage 1: the requester is the approver, so it is approved at once; stage 2 waits.
      await submitForApproval(r.id, [[tech.id], [other.id, requester.id]], tech);
      const stages = await db.approvalStage.findMany({ where: { requestId: r.id }, orderBy: { stage: "asc" }, include: { approvals: true } });
      expect(stages[0].status).toBe("APPROVED");
      expect(stages[1].isActive).toBe(true);
      // One approver acting tells the other one.
      const otherApproval = stages[1].approvals.find((a) => a.approverId === other.id)!;
      const pendingApproval = stages[1].approvals.find((a) => a.approverId === requester.id)!;
      await db.approval.update({ where: { id: pendingApproval.id }, data: { createdAt: longAgo } });
      await db.approvalStage.update({ where: { id: stages[1].id }, data: { activatedAt: longAgo } });
      const reqUser = await db.user.findUniqueOrThrow({ where: { id: requester.id } });
      const told = () => db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: reqUser.email } } });
      const before1 = await told();
      await decideApproval(otherApproval.id, "APPROVED", null, other);
      expect(await told()).toBeGreaterThan(before1);
      // The one still pending is reminded once a day.
      const sent = await sendApprovalReminders(now);
      expect(sent).toBeGreaterThanOrEqual(1);
      expect((await db.approval.findUniqueOrThrow({ where: { id: pendingApproval.id } })).reminderCount).toBe(1);
      await sendApprovalReminders(now);
      expect((await db.approval.findUniqueOrThrow({ where: { id: pendingApproval.id } })).reminderCount).toBe(1);
    } finally {
      await saveSetting("approvals", before);
    }
  });

  it("keeps the noisy events off until switched on, and the junk filter silences matching requests", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}quiet`, requesterId: requester.id }, tech);
    const reqUser = await db.user.findUniqueOrThrow({ where: { id: requester.id } });
    const mails = () => db.emailMessage.count({ where: { entityId: r.id, toAddresses: { has: reqUser.email } } });
    const n0 = await mails();
    await updateRequest(r.id, { technicianId: other.id }, tech);
    expect(await mails()).toBe(n0);
    // A fresh desk has a row for every event, the noisy ones switched off; an older one has none.
    const event = "request.assigned.requester";
    const row = await db.notificationTemplate.findUnique({ where: { event } });
    const on = { enabled: true, subject: `${P}assigned to {{technician.name}}`, body: "x" };
    await db.notificationTemplate.upsert({ where: { event }, create: { event, ...on }, update: on });
    try {
      await updateRequest(r.id, { technicianId: tech.id }, other);
      expect(await mails()).toBe(n0 + 1);
    } finally {
      if (row) await db.notificationTemplate.update({ where: { event }, data: { enabled: row.enabled, subject: row.subject, body: row.body } });
    }

    const notes = await getSetting("notifications");
    await saveSetting("notifications", { junkCriteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "quiet" }] } });
    try {
      await addComment(r.id, { kind: "REPLY", body: "Hello" }, tech);
      expect(await mails()).toBe(n0 + 1);
    } finally {
      await saveSetting("notifications", notes);
    }
  });

  it("lists requests raised by my direct reportees", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}from a reportee`, requesterId: requester.id }, requester);
    const ctx = await loadUserContext(tech.id);
    const rows = await db.request.findMany({ where: buildListWhere(ctx!, parseListParams({ view: "reportees" }))!, select: { id: true } });
    expect(rows.map((x) => x.id)).toContain(r.id);
  });
});
