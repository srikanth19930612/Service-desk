import { notifyFollowerChange } from "./followers";
import { notifyTaskSaved, notifyTimeLogged, shapeOfTask, taskAudit } from "@/lib/tasks/notices";
import { NOTIFICATION_EVENTS, pickedFor } from "./notification-events";
// Request sub-records: tasks, worklogs, approvals, links, followers, merge, trash.
import { runTriggers } from "@/lib/automation/triggers";
import { labourCost, rateOf } from "@/lib/costs";
import { actingForApproval, adHocDelegateOf, delegatesOf } from "@/lib/delegation";
import { DECIDABLE_REQUEST, isDecidable } from "@/lib/my-approvals";
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { removeFiles } from "@/lib/storage";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { applyRecordFields } from "@/lib/record-fields";
import { completeMessage, missingToComplete, taskDateErrors, TaskFieldsSchema } from "@/lib/tasks/fields";
import { dependencyMessage, openPredecessors } from "@/lib/tasks/dependency";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { createTemplateTasks } from "./template-plan";
import { formatRef } from "./ref";
import { deleteRules, RequestError, runRuleActions, SYSTEM_ACTOR, updateRequest, type Actor } from "./service";
import { autoCompleteRequest } from "./auto-complete";
import { appTimeZone } from "@/lib/time";
import { businessMinutesBetween, type BusinessCalendar } from "./business-hours";
import { loadCalendar } from "./calendar";
import { inReminderSlot, reminderDue } from "./approval-reminder-time";

type Tx = Prisma.TransactionClient;

async function statusIdForKey(tx: Tx, key: string | null) {
  if (!key) return null;
  return (await tx.status.findUnique({ where: { systemKey: key } }))?.id ?? null;
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const TaskSchema = TaskFieldsSchema.extend({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  description: z.string().max(5000).nullish(),
  ownerId: z.string().nullish(),
  groupId: z.string().nullish(),
  taskTypeId: z.string().nullish(),
  dueAt: z.coerce.date().nullish(),
  status: z.enum(["OPEN", "IN_PROGRESS", "ON_HOLD", "COMPLETED", "CANCELED"]).optional(),
  /** The task template it is made from (its form then uses the template's task layout). */
  templateId: z.string().nullish(),
});
export type TaskInput = z.input<typeof TaskSchema>;

export async function saveTask(requestId: string, taskId: string | null, input: TaskInput, actor: Actor, options: { custom?: Record<string, unknown> } = {}) {
  const parsed = TaskSchema.safeParse(input);
  if (!parsed.success) throw new RequestError("Check the task fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const data = parsed.data;
  const saved = await db.$transaction(async (tx) => {
    const completedAt = data.status === "COMPLETED" ? new Date() : data.status ? null : undefined;
    const before = taskId ? await tx.requestTask.findUnique({ where: { id: taskId } }) : null;
    const merged = { ...(before ?? {}), ...data };
    const dateErrors = taskDateErrors(merged);
    if (dateErrors) throw new RequestError("Check the task dates.", dateErrors);
    // Task closure rules: a person completing a task must have filled the mandatory fields.
    if (data.status === "COMPLETED" && before?.status !== "COMPLETED" && actor.type === "user") {
      const missing = missingToComplete(merged, (await getSetting("closureRules", tx)).task.requiredFields);
      if (missing.length) throw new RequestError(completeMessage(missing), { status: [completeMessage(missing)] });
      // Phase 183: nor while a task it waits on is still open.
      if (taskId) {
        const open = await openPredecessors(tx, "request", taskId);
        if (open.length) throw new RequestError(dependencyMessage(open), { status: [dependencyMessage(open)] });
      }
    }
    // Additional fields (module TASK) apply only when the form showed them.
    const cf = await applyRecordFields(tx, "TASK", options.custom, before?.customFields ?? {});
    if (cf?.errors) throw new RequestError("Check the highlighted fields.", cf.errors);
    const custom = cf ? { customFields: cf.values } : {};
    const task = taskId
      ? await tx.requestTask.update({ where: { id: taskId, requestId }, data: { ...data, ...custom, completedAt } })
      : await tx.requestTask.create({ data: { ...data, ...custom, requestId, createdById: actor.id, completedAt: completedAt ?? null } });
    await recordHistory(tx, requestId, actor, taskId ? "task.updated" : "task.created", { taskId: task.id, title: task.title, status: task.status });
    await notifyTaskSaved(tx, "request", requestId, before ? shapeOfTask(before) : null, shapeOfTask(task), actor, task.id);
    await tx.request.update({ where: { id: requestId }, data: { lastActivityAt: new Date() } });
    // A new owner (other than the person saving) is told.
    if (task.ownerId && task.ownerId !== actor.id && task.ownerId !== before?.ownerId) {
      const [owner, req, settings] = await Promise.all([
        tx.user.findUnique({ where: { id: task.ownerId }, select: { name: true, email: true, isActive: true } }),
        tx.request.findUniqueOrThrow({ where: { id: requestId }, select: { number: true, kind: true } }),
        getSetting("requests", tx),
      ]);
      if (owner?.isActive) {
        await notifyEvent(
          tx,
          "task.assigned.owner",
          { "task.title": task.title, "task.parent": `request ${formatRef(req, settings)}`, "task.dueBy": dayText(task.dueAt), "user.name": owner.name, "actor.name": actor.name },
          [owner.email],
          { entityType: "Request", entityId: requestId, link: { label: "Open the request", url: `${appUrl()}/requests/${req.number}?tab=tasks` } },
        );
      }
    }
    return task;
  });
  // Closure rule: a finished task may complete the request.
  if (saved.status === "COMPLETED" || saved.status === "CANCELED") await autoCompleteRequest(requestId);
  return saved;
}

export async function deleteTask(requestId: string, taskId: string, actor: Actor) {
  const files = await db.$transaction(async (tx) => {
    await tx.taskTimer.deleteMany({ where: { taskId } });
    // Phase 188: its own files go with it (the rows by cascade, the stored files once this commits).
    const files = await tx.attachment.findMany({ where: { requestTaskId: taskId, requestTask: { requestId } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
    const task = await tx.requestTask.delete({ where: { id: taskId, requestId } });
    await recordHistory(tx, requestId, actor, "task.deleted", { title: task.title });
    return files;
  });
  // Best effort: the task is gone either way.
  if (files.length) await removeFiles(files).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Worklogs
// ---------------------------------------------------------------------------

export const WorklogSchema = z.object({
  description: z.string().max(5000).nullish(),
  worklogTypeId: z.string().nullish(),
  minutes: z.coerce.number().int().min(1, { error: "Enter at least one minute." }).max(24 * 60 * 7),
  startedAt: z.coerce.date().optional(),
  otherCharges: z.coerce.number().min(0).max(100_000_000).default(0),
  /** Phase 245: the reference's Add Worklog. The technician who did the work (the person logging by default). */
  technicianId: z.string().min(1).optional(),
  /** When the work ended (with startedAt, the executed time); else startedAt plus the minutes. */
  endedAt: z.coerce.date().optional(),
  /** The cost per hour for this entry; the owner's own rate when left out. */
  ratePerHour: z.coerce.number().min(0).max(1_000_000).optional(),
  /** "Consider this worklog addition as first response". */
  firstResponse: z.boolean().optional(),
});

/**
 * Logs time on a request, or on one of its tasks (`requestTaskId`). Phase 230: with `useTimer`, time
 * logged on the request itself while the person's timer runs on it is that timer's: the timer's
 * entry becomes the logged one (from the timer's start), so the timer stops, as the reference's
 * "Adding worklog will stop the worklog timer".
 */
export async function addWorklog(
  requestId: string,
  input: z.input<typeof WorklogSchema>,
  actor: Actor,
  options: { requestTaskId?: string; useTimer?: boolean; /** Phase 248: logged with the resolution that closes the request, so the closed-request block does not apply. */ withResolution?: boolean } = {},
) {
  if (!actor.id) throw new RequestError("Only people can log time.");
  if (!options.withResolution && (await getSetting("requests")).blockWorklogOnClosed) {
    const r = await db.request.findUnique({ where: { id: requestId }, select: { status: { select: { systemKey: true } } } });
    if (r?.status.systemKey === "closed" || r?.status.systemKey === "canceled") throw new RequestError("Time cannot be logged on a closed request.");
  }
  const data = WorklogSchema.parse(input);
  const startedAt = data.startedAt ?? (data.endedAt ? new Date(data.endedAt.getTime() - data.minutes * 60_000) : new Date(Date.now() - data.minutes * 60_000));
  const endedAt = data.endedAt ?? new Date(startedAt.getTime() + data.minutes * 60_000);
  if (endedAt <= startedAt) throw new RequestError("The end must be after the start.");
  // Phase 245: the work may be another technician's (an active one).
  const owner = data.technicianId ?? actor.id;
  const other = owner !== actor.id ? await db.user.findFirst({ where: { id: owner, userType: "TECHNICIAN", isActive: true }, select: { name: true } }) : null;
  if (owner !== actor.id && !other) throw new RequestError("Choose an active technician as the owner.", { technicianId: ["Choose an active technician."] });
  return db.$transaction(async (tx) => {
    const rate = data.ratePerHour ?? (await rateOf(tx, owner));
    // The first response, when asked for and none was made yet (as a reply would make it).
    const markResponded = async () => {
      if (!data.firstResponse) return false;
      const done = await tx.request.updateMany({ where: { id: requestId, firstRespondedAt: null }, data: { firstRespondedAt: new Date(), isResponseOverdue: false } });
      return done.count > 0;
    };
    // The person's own timer only: logging for another technician leaves it running.
    const running = options.useTimer && !options.requestTaskId && owner === actor.id ? await tx.worklog.findFirst({ where: { requestId, technicianId: actor.id!, endedAt: null } }) : null;
    if (running) {
      const minutes = data.minutes;
      const log = await tx.worklog.update({
        where: { id: running.id },
        data: {
          description: data.description ?? null,
          worklogTypeId: data.worklogTypeId ?? null,
          minutes,
          cost: labourCost(minutes, rate).toFixed(2),
          otherCharges: data.otherCharges.toFixed(2),
          endedAt: new Date(),
        },
      });
      const responded = await markResponded();
      await recordHistory(tx, requestId, actor, "worklog.timer_stopped", responded ? { minutes, firstResponse: true } : { minutes });
      return log;
    }
    const task = options.requestTaskId ? await tx.requestTask.findFirst({ where: { id: options.requestTaskId, requestId } }) : null;
    if (options.requestTaskId && !task) throw new RequestError("That task is not on this request.");
    const log = await tx.worklog.create({
      data: {
        requestId,
        requestTaskId: task?.id ?? null,
        technicianId: owner,
        description: data.description ?? null,
        worklogTypeId: data.worklogTypeId ?? null,
        minutes: data.minutes,
        cost: labourCost(data.minutes, rate).toFixed(2),
        otherCharges: data.otherCharges.toFixed(2),
        startedAt,
        endedAt,
      },
    });
    const responded = await markResponded();
    await recordHistory(tx, requestId, actor, "worklog.added", { minutes: data.minutes, ...(other ? { onBehalfOf: other.name } : {}), ...(responded ? { firstResponse: true } : {}) });
    if (task) {
      await taskAudit(tx, task.id, actor.id, "task.time_added", `${data.minutes} min`);
      await notifyTimeLogged(tx, "request", requestId, shapeOfTask(task), data.minutes, actor);
    }
    return log;
  });
}

/** Starts a timer for the actor, or stops their running one. */
export async function toggleTimer(requestId: string, actor: Actor) {
  if (!actor.id) throw new RequestError("Only people can log time.");
  return db.$transaction(async (tx) => {
    // Phase 230: the same lock as startTimer, so a start here and one in the Properties make one timer.
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
    const running = await tx.worklog.findFirst({ where: { requestId, technicianId: actor.id!, endedAt: null } });
    const now = new Date();
    if (running) {
      const minutes = await timerMinutes(tx, requestId, running.startedAt, now);
      await tx.worklog.update({ where: { id: running.id }, data: { endedAt: now, minutes, cost: labourCost(minutes, await rateOf(tx, actor.id!)).toFixed(2) } });
      await recordHistory(tx, requestId, actor, "worklog.timer_stopped", { minutes });
      return { running: false, minutes };
    }
    await tx.worklog.create({ data: { requestId, technicianId: actor.id!, startedAt: now } });
    await recordHistory(tx, requestId, actor, "worklog.timer_started");
    return { running: true, minutes: 0 };
  });
}

/**
 * Phase 230: starts the person's timer on the request ("Start my timer"), with the comments they
 * gave, which "Add my worklog" offers as the entry's description.
 */
export async function startTimer(requestId: string, actor: Actor, comment?: string | null) {
  if (!actor.id) throw new RequestError("Only people can log time.");
  const text = comment?.trim().slice(0, 5000) || null;
  return db.$transaction(async (tx) => {
    // Locked, so two starts at once make one timer.
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
    if (await tx.worklog.count({ where: { requestId, technicianId: actor.id!, endedAt: null } })) throw new RequestError("Your timer is already running.");
    const log = await tx.worklog.create({ data: { requestId, technicianId: actor.id!, startedAt: new Date(), description: text } });
    await recordHistory(tx, requestId, actor, "worklog.timer_started");
    return log;
  });
}

/**
 * Phase 230: stops the person's timer without logging its time ("Stop my timer"; the reference
 * warns that the worklog data is lost and offers "Add my worklog" instead).
 */
export async function discardTimer(requestId: string, actor: Actor) {
  if (!actor.id) throw new RequestError("Only people can log time.");
  return db.$transaction(async (tx) => {
    const running = await tx.worklog.findFirst({ where: { requestId, technicianId: actor.id!, endedAt: null } });
    if (!running) throw new RequestError("Your timer is not running.");
    await tx.worklog.delete({ where: { id: running.id } });
    await recordHistory(tx, requestId, actor, "worklog.timer_discarded");
  });
}

/** Phase 230: how much time a timer started at `from` would log if stopped now. */
export async function timerMinutesNow(requestId: string, from: Date) {
  return timerMinutes(db, requestId, from, new Date());
}

/**
 * The time a stopped timer logs: clock time, or only the operational hours of the request's
 * site when Request settings leave non-operational hours out. At least a minute either way.
 */
async function timerMinutes(tx: Prisma.TransactionClient, requestId: string, from: Date, to: Date) {
  if ((await getSetting("requests", tx)).worklogIncludeNonOperational) return Math.max(1, Math.round((to.getTime() - from.getTime()) / 60_000));
  const r = await tx.request.findUnique({ where: { id: requestId }, select: { siteId: true } });
  return Math.max(1, businessMinutesBetween(from, to, await loadCalendar(r?.siteId ?? null, tx)));
}

/**
 * "Auto-start the worklog timer when the owner views the request": starts the technician's
 * timer when it is their request, it is not completed and no timer of theirs runs on it. Start
 * only (never stops one), with the request locked, so a second call does nothing.
 */
export async function autoStartTimer(requestId: string, actor: Actor) {
  if (!actor.id || !(await getSetting("requests")).worklogAutoStart) return false;
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
    const r = await tx.request.findUnique({ where: { id: requestId }, select: { technicianId: true, isDeleted: true, archivedAt: true, status: { select: { statusType: true } } } });
    if (!r || r.isDeleted || r.archivedAt || r.technicianId !== actor.id || r.status.statusType === "COMPLETED") return false;
    if (await tx.worklog.count({ where: { requestId, technicianId: actor.id!, endedAt: null } })) return false;
    await tx.worklog.create({ data: { requestId, technicianId: actor.id!, startedAt: new Date() } });
    await recordHistory(tx, requestId, actor, "worklog.timer_started", { reason: "Started on opening the request" });
    return true;
  });
}

export async function deleteWorklog(requestId: string, worklogId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const log = await tx.worklog.delete({ where: { id: worklogId, requestId } });
    await recordHistory(tx, requestId, actor, "worklog.deleted", { minutes: log.minutes });
  });
}

// ---------------------------------------------------------------------------
// Approvals
// ---------------------------------------------------------------------------

/** Starts a multi-stage approval. `stages` lists approver user ids per stage, in order. */
export async function submitForApproval(requestId: string, stages: string[][], actor: Actor, options: { /** One approval completes each stage. */ anyone?: boolean } = {}) {
  const clean = stages.map((s) => [...new Set(s.filter(Boolean))]).filter((s) => s.length > 0);
  if (clean.length === 0) throw new RequestError("Add at least one approver.", { approvers: ["Add at least one approver."] });
  return db.$transaction(async (tx) => {
    const request = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: { status: { select: { statusType: true } } } });
    // Nobody could decide it: approvals wait only on requests still open.
    if (!isDecidable(request)) throw new RequestError("Reopen the request to send it for approval.");
    // PENDING without active stages means the template could not find an approver: allow setting one up.
    const active = await tx.approvalStage.count({ where: { requestId, isActive: true, status: "PENDING" } });
    if (request.approvalStatus === "PENDING" && active > 0) throw new RequestError("An approval is already in progress.");
    const [settings, approvalSettings] = [await getSetting("requests", tx), await getSetting("approvals", tx)];

    await tx.approvalStage.deleteMany({ where: { requestId } });
    for (const [i, approvers] of clean.entries()) {
      await tx.approvalStage.create({
        data: {
          requestId,
          stage: i + 1,
          isActive: i === 0,
          activatedAt: i === 0 ? new Date() : null,
          anyone: Boolean(options.anyone),
          approvals: { create: approvers.map((approverId) => ({ approverId })) },
        },
      });
    }
    await tx.request.update({ where: { id: requestId }, data: { approvalStatus: "PENDING" } });
    await recordHistory(tx, requestId, actor, "approval.submitted", { stages: clean.length });

    const pending = await statusIdForKey(tx, approvalSettings.pendingStatus);
    if (pending && pending !== request.statusId) await updateRequest(requestId, { statusId: pending }, actor, { tx, reason: "Waiting for approval", freeMove: true });

    const outcome = await settleStage(tx, requestId, 1, actor, settings, approvalSettings);
    if (outcome) await finishApproval(tx, requestId, outcome, actor, "Approved automatically", settings, approvalSettings);
  });
}

type ApprovalSettings = Awaited<ReturnType<typeof getSetting<"approvals">>>;

/**
 * Approves automatically what the approval settings allow in this stage, then either waits for
 * the remaining approvers (they are told) or moves on to the next stage. Returns "APPROVED"
 * when the last stage is done, otherwise null.
 */
async function settleStage(tx: Tx, requestId: string, stage: number, actor: Actor, settings: Awaited<ReturnType<typeof getSetting<"requests">>>, rules: ApprovalSettings): Promise<"APPROVED" | null> {
  for (let n = stage; ; n++) {
    const row = await tx.approvalStage.findUnique({ where: { requestId_stage: { requestId, stage: n } }, include: { approvals: true } });
    if (!row) return "APPROVED";
    if (!row.isActive) await tx.approvalStage.update({ where: { id: row.id }, data: { isActive: true, activatedAt: new Date() } });
    const request = await tx.request.findUniqueOrThrow({ where: { id: requestId }, select: { requesterId: true, technicianId: true } });
    const earlier = rules.autoApproveEarlier
      ? new Set((await tx.approval.findMany({ where: { stage: { requestId, stage: { lt: n } }, status: "APPROVED" }, select: { approverId: true } })).map((a) => a.approverId))
      : new Set<string>();
    for (const a of row.approvals.filter((x) => x.status === "PENDING")) {
      const why =
        rules.autoApproveRequester && a.approverId === request.requesterId
          ? "the approver is the requester"
          : rules.autoApproveTechnician && a.approverId === request.technicianId
            ? "the approver is the technician"
            : earlier.has(a.approverId)
              ? "the approver approved an earlier stage"
              : null;
      if (!why) continue;
      await tx.approval.update({ where: { id: a.id }, data: { status: "APPROVED", comment: `Approved automatically: ${why}.`, actedAt: new Date() } });
      await recordHistory(tx, requestId, SYSTEM_ACTOR, "approval.approved", { stage: n, comment: `Approved automatically: ${why}.` });
    }
    const after = await tx.approval.findMany({ where: { stageId: row.id }, select: { status: true } });
    const done = row.anyone ? after.some((x) => x.status === "APPROVED") : after.every((x) => x.status === "APPROVED");
    if (!done) {
      await notifyStageApprovers(tx, requestId, n, actor, settings);
      return null;
    }
    await tx.approvalStage.update({ where: { id: row.id }, data: { status: "APPROVED", isActive: false } });
  }
}

/** The approval finished: the request's approval status, template tasks and status follow. */
async function finishApproval(tx: Tx, requestId: string, outcome: "APPROVED" | "REJECTED", actor: Actor, comment: string | null, settings: Awaited<ReturnType<typeof getSetting<"requests">>>, approvalSettings: ApprovalSettings) {
  await tx.request.update({ where: { id: requestId }, data: { approvalStatus: outcome } });
  if (outcome === "APPROVED") await createTemplateTasks(tx, requestId, "approval");
  const target = await statusIdForKey(tx, outcome === "APPROVED" ? approvalSettings.approvedStatus : approvalSettings.rejectedStatus);
  if (target) {
    const patch = outcome === "REJECTED" ? { statusId: target, resolution: `Rejected in approval${comment ? `: ${comment}` : "."}` } : { statusId: target };
    try {
      await updateRequest(requestId, patch, SYSTEM_ACTOR, { tx, reason: `Approval ${outcome.toLowerCase()}` });
    } catch (err) {
      // Closure rules (e.g. open tasks) may block the status change; the decision still stands.
      if (!(err instanceof RequestError)) throw err;
    }
  }
  const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
  const to = full.technician ? [full.technician.email] : [];
  await notifyRequest(tx, "approval.decided.technician", full, to, settings, {
    "actor.name": actor.name,
    "approval.decision": outcome.toLowerCase(),
    "approval.comment": comment ?? "",
  });
  await notifyRequest(tx, "request.approval.decided.requester", full, [full.requester.email], settings, { "actor.name": actor.name, "approval.decision": outcome.toLowerCase() });
}

/**
 * "Select users to notify whenever an approver acts": who sent the request for approval (the
 * latest person to do so; nobody when a template sent it) and the requester, as picked on the
 * rule, never the approver who acted.
 */
async function notifyApprovalParties(tx: Tx, requestId: string, decision: string, comment: string | null, actor: Actor, settings: Awaited<ReturnType<typeof getSetting<"requests">>>) {
  const def = NOTIFICATION_EVENTS.find((e) => e.event === "request.approval.acted.picked")!;
  const row = await tx.notificationTemplate.findUnique({ where: { event: def.event }, select: { recipients: true } });
  const parties = pickedFor(def, row);
  if (!parties.length) return;
  const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
  const ids = new Set<string>();
  if (parties.includes("approvalSender")) {
    const sent = await tx.auditLog.findFirst({ where: { entityType: "Request", entityId: requestId, action: "approval.submitted", actorType: "user" }, orderBy: { createdAt: "desc" }, select: { actorId: true } });
    if (sent?.actorId) ids.add(sent.actorId);
  }
  if (parties.includes("requester")) ids.add(full.requesterId);
  if (actor.id) ids.delete(actor.id);
  if (!ids.size) return;
  const people = await tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { email: true } });
  await notifyRequest(tx, def.event, full, people.map((p) => p.email), settings, { "actor.name": actor.name, "approval.decision": decision.toLowerCase(), "approval.comment": comment ?? "" });
}

async function notifyStageApprovers(tx: Tx, requestId: string, stage: number, actor: Actor, settings: Awaited<ReturnType<typeof getSetting<"requests">>>) {
  const row = await tx.approvalStage.findUnique({
    where: { requestId_stage: { requestId, stage } },
    include: { approvals: { include: { approver: { select: { email: true } } } } },
  });
  if (!row) return;
  const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
  // Whoever covers for an approver right now hears about it too.
  const delegates = await delegatesOf(tx, row.approvals.map((a) => a.approverId));
  const to = [...new Set([...row.approvals.map((a) => a.approver.email), ...delegates.map((d) => d.email)])];
  await notifyRequest(tx, "approval.requested.approver", full, to, settings, { "actor.name": actor.name });
}

export async function decideApproval(approvalId: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: Actor) {
  return db.$transaction(async (tx) => {
    const approval = await tx.approval.findUniqueOrThrow({
      where: { id: approvalId },
      include: { stage: { include: { request: { select: { isDeleted: true, status: { select: { statusType: true } } } } } } },
    });
    // Phase 261: its ad-hoc delegate first, then the approver and those who cover them.
    const acting = await actingForApproval(tx, approval, actor.id);
    if (!acting) throw new RequestError("This approval is assigned to someone else.");
    if (approval.status !== "PENDING" || !approval.stage.isActive) throw new RequestError("This approval is no longer waiting for you.");
    // A request canceled, closed or resolved meanwhile (or put in the trash) no longer needs the decision;
    // approving it would move it back to the approved status.
    if (!isDecidable(approval.stage.request)) throw new RequestError("This request is no longer waiting for approval.");
    const approvalSettings = await getSetting("approvals", tx);
    const settings = await getSetting("requests", tx);
    if (approvalSettings.requireComments && !comment?.trim()) throw new RequestError("Add a comment.", { comment: ["Add a comment."] });

    await tx.approval.update({ where: { id: approvalId }, data: { status: decision, comment: comment?.trim() || null, actedAt: new Date() } });
    const requestId = approval.stage.requestId;
    await notifyApprovalParties(tx, requestId, decision, comment?.trim() || null, actor, settings);
    await recordHistory(tx, requestId, actor, `approval.${decision.toLowerCase()}`, { stage: approval.stage.stage, comment, ...(acting.onBehalfOf ? { onBehalfOf: acting.onBehalfOf } : {}) });

    // The other approvers of this stage hear that someone acted (Approval settings).
    if (approvalSettings.notifyOtherApprovers) {
      const others = await tx.approval.findMany({ where: { stageId: approval.stageId, status: "PENDING", id: { not: approvalId } }, include: { approver: { select: { email: true } } } });
      if (others.length) {
        const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
        await notifyRequest(tx, "approval.acted.approvers", full, others.map((o) => o.approver.email), settings, { "actor.name": actor.name, "approval.decision": decision.toLowerCase(), "approval.comment": comment ?? "" });
      }
    }

    let outcome: "APPROVED" | "REJECTED" | null = null;
    if (decision === "REJECTED") {
      await tx.approvalStage.update({ where: { id: approval.stageId }, data: { status: "REJECTED", isActive: false } });
      outcome = "REJECTED";
    } else {
      const remaining = approval.stage.anyone ? 0 : await tx.approval.count({ where: { stageId: approval.stageId, status: "PENDING" } });
      if (remaining === 0) {
        await tx.approvalStage.update({ where: { id: approval.stageId }, data: { status: "APPROVED", isActive: false } });
        outcome = await settleStage(tx, requestId, approval.stage.stage + 1, actor, settings, approvalSettings);
      }
    }

    if (outcome) await finishApproval(tx, requestId, outcome, actor, comment, settings, approvalSettings);
  });
}

/**
 * Approval reminders, the reference's Approval Reminder Settings (Phase 251): once an approver has
 * taken no action for more than the set number of operational days since being asked, they are
 * reminded at the set time on the set number of consecutive operational days. Operational days and
 * the time follow the request site's calendar (working days that are not holidays, its time zone).
 * Runs every 15 minutes (worker job approvals.reminders), once in each quarter-hour slot.
 */
export async function sendApprovalReminders(now = new Date()) {
  const rules = await getSetting("approvals");
  if (!rules.reminderDays) return 0;
  // Nothing to do unless some calendar's clock shows the reminder time.
  const zones = new Set([appTimeZone(), ...(await db.site.findMany({ select: { timeZone: true }, distinct: ["timeZone"] })).map((s) => s.timeZone)]);
  if (![...zones].some((zone) => inReminderSlot(now, zone, rules.reminderHour, rules.reminderMinute))) return 0;
  // Lower bounds only: operational time never runs ahead of the clock. The rest is decided per approval.
  const waited = new Date(now.getTime() - rules.reminderWaitDays * 86_400_000);
  const dayAgo = new Date(now.getTime() - 20 * 60 * 60_000);
  const calendars = new Map<string, Promise<BusinessCalendar>>();
  const calendarOf = (siteId: string | null) => {
    if (!calendars.has(siteId ?? "")) calendars.set(siteId ?? "", loadCalendar(siteId));
    return calendars.get(siteId ?? "")!;
  };
  const settings = await getSetting("requests");
  let sent = 0;
  // In pages by id, so approvals not yet due cannot crowd out those that are.
  for (let after = ""; ; ) {
    const page = await db.approval.findMany({
      where: {
        id: { gt: after },
        status: "PENDING",
        reminderCount: { lt: rules.reminderDays },
        createdAt: { lt: waited },
        OR: [{ remindedAt: null }, { remindedAt: { lt: dayAgo } }],
        stage: { isActive: true, OR: [{ activatedAt: null }, { activatedAt: { lt: waited } }], request: { ...DECIDABLE_REQUEST, approvalStatus: "PENDING" } },
        // Waiting for the requester's answer (Need more info): no reminders until it comes.
        NOT: { infoRequestedAt: { not: null }, infoAnsweredAt: null },
      },
      include: { approver: { select: { email: true } }, stage: { select: { requestId: true, activatedAt: true, request: { select: { siteId: true } } } } },
      orderBy: { id: "asc" },
      take: 500,
    });
    for (const a of page) {
      // Asked when the stage became active (later stages wait for the earlier ones), or when added.
      const sentAt = a.stage.activatedAt && a.stage.activatedAt > a.createdAt ? a.stage.activatedAt : a.createdAt;
      const cal = await calendarOf(a.stage.request.siteId);
      if (!reminderDue({ sentAt, remindedAt: a.remindedAt, reminderCount: a.reminderCount, now, cal, rules })) continue;
      await db.$transaction(async (tx) => {
        const full = await tx.request.findUniqueOrThrow({ where: { id: a.stage.requestId }, include: NOTIFY_INCLUDE });
        // Phase 261: the ad-hoc delegate who must act hears it too.
        const delegate = await adHocDelegateOf(tx, a.delegatedToId);
        await notifyRequest(tx, "approval.reminder.approver", full, [a.approver.email, ...(delegate ? [delegate.email] : [])], settings, { "actor.name": "Service Desk" });
        await tx.approval.update({ where: { id: a.id }, data: { remindedAt: now, reminderCount: { increment: 1 } } });
      });
      sent++;
    }
    if (page.length < 500) break;
    after = page[page.length - 1].id;
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Followers, merge, trash (links: ./links)
// ---------------------------------------------------------------------------

export async function toggleFollow(requestId: string, userId: string) {
  return db.$transaction(async (tx) => {
    const existing = await tx.requestFollower.findUnique({ where: { requestId_userId: { requestId, userId } } });
    if (existing) await tx.requestFollower.delete({ where: { requestId_userId: { requestId, userId } } });
    else await tx.requestFollower.create({ data: { requestId, userId } });
    const me = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
    if (me) await notifyFollowerChange(tx, requestId, userId, me.name, existing ? "removed" : "added", { id: userId, name: me.name, type: "user" });
    return !existing;
  });
}

/** Closes `childIds` as merged into `parentId`. Their conversations stay on the children. */
export async function mergeRequests(parentId: string, childIds: string[], actor: Actor) {
  const children = childIds.filter((id) => id !== parentId);
  if (children.length === 0) throw new RequestError("Pick requests to merge.");
  return db.$transaction(async (tx) => {
    const settings = await getSetting("requests", tx);
    const parent = await tx.request.findUniqueOrThrow({ where: { id: parentId } });
    // Phase 507: the other customer's people could not read the request the work goes on in, nor hear when it is solved.
    if (parent.customerId) {
      const other = await tx.request.findFirst({ where: { id: { in: children }, customerId: { not: parent.customerId } }, select: { number: true, kind: true } });
      if (other) throw new RequestError(`${formatRef(other, settings)} belongs to another customer than ${formatRef(parent, settings)}, so they cannot be merged. Work on each, or link them.`);
    }
    const closed = await statusIdForKey(tx, "closed");
    for (const id of children) {
      await tx.requestTask.updateMany({ where: { requestId: id, status: { notIn: ["COMPLETED", "CANCELED"] } }, data: { status: "CANCELED" } });
      await tx.request.update({ where: { id }, data: { mergedIntoId: parentId } });
      await updateRequest(
        id,
        { statusId: closed ?? undefined, resolution: `Merged into ${formatRef(parent, settings)}.` },
        actor,
        { tx, reason: "Merged", freeMove: true },
      );
      await recordHistory(tx, parentId, actor, "request.merged_in", { childId: id });
    }
  });
}

/**
 * Moves requests to the trash. Business rules that run on delete may refuse one (abort): it
 * stays where it is, and the reason comes back with its number.
 */
export async function trashRequests(ids: string[], actor: Actor) {
  const refused: { id: string; number: number; message: string }[] = [];
  const done: { id: string; custom: Awaited<ReturnType<typeof deleteRules>>["custom"] }[] = [];
  await db.$transaction(async (tx) => {
    for (const id of ids) {
      const rules = await deleteRules(tx, id, actor);
      if (rules.abort) {
        const r = await tx.request.findUnique({ where: { id }, select: { number: true } });
        refused.push({ id, number: r?.number ?? 0, message: rules.abort.message });
        continue;
      }
      await tx.request.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
      await recordHistory(tx, id, actor, "request.trashed", rules.applied.length ? { rulesApplied: rules.applied } : undefined);
      done.push({ id, custom: rules.custom });
    }
  });
  for (const d of done) {
    await runRuleActions(d.custom, d.id, actor);
    await runTriggers("delete", d.id, actor);
  }
  return { trashed: done.map((d) => d.id), refused };
}

export async function restoreRequests(ids: string[], actor: Actor) {
  await db.$transaction(async (tx) => {
    await tx.request.updateMany({ where: { id: { in: ids } }, data: { isDeleted: false, deletedAt: null } });
    for (const id of ids) await recordHistory(tx, id, actor, "request.restored");
  });
}

