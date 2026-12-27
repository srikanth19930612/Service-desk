// Change service: the only code that creates or changes changes. Stage moves, CAB rounds
// and votes, schedule checks, links and notifications all live here.
import { actingFor, delegatesOf } from "@/lib/delegation";
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requestRef } from "@/lib/requests/refs";
import { lockRecord, pickUpRefusal } from "@/lib/pick-up";
import { collidingLines, collisionMessage } from "@/lib/edit-collisions";
import { applyRecordFields } from "@/lib/record-fields";
import { syncAssets } from "@/lib/assets/links";
import { syncCis } from "@/lib/cmdb/links";
import type { InvolvedWithin } from "@/lib/involved";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { decisionButtons, notifySignOffNeeded, waitingDecisions, type WaitingDecision } from "@/lib/decision-buttons";
import { diffFields, recordHistory } from "@/lib/requests/history";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { openTaskCount, recordWork, type WorkActor } from "@/lib/work/items";
import { CHANGE_ROLES, CHANGE_STAGE_LABEL, earlierStages, nextStage } from "./stages";
import { hasChangeStageSchedule, onlyStageDates, type ChangeScheduledStage } from "./stage-schedule";
import { EMPTY_SCHEDULE, scheduleChanges, scheduleProblems, type StageSchedule } from "@/lib/releases/stage-schedule";
import { CHANGE_APPROVAL_STAGES, changeApprovalsHoldingStage, settleChangeApprovals } from "./approvals";
import { RULE_LABEL } from "@/lib/approval-rule";
import { conditionFor, flowOffers, missingFieldsByPlace, parseFlow, stepFrom, type ChangeFlow, type FlowApproval, type FlowTarget } from "./flow";
import { parseTemplateDefaults, parseTemplateTasks, templateWorkflowAllowed } from "./templates";
import { checkSchedule, type Conflicts } from "./windows";
import { stageExitErrors } from "@/lib/closure-rules";
import { approveStage, checkRoleFilters, checkSignOffBeforeLeaving, clearSignOffsFrom, holdersOfKeys, StageRoleError, syncRoleHolders } from "@/lib/stage-roles";

type Tx = Prisma.TransactionClient;
export type ChangeActor = WorkActor & { name: string };

export class ChangeError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const optId = z.string().min(1).nullish();
const optText = (max: number) => z.string().max(max).nullish();
const optDate = z.coerce.date().nullish();

export const ChangeSchema = z.object({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  description: optText(50_000),
  changeTypeId: optId,
  workflowId: optId,
  priorityId: optId,
  impactId: optId,
  urgencyId: optId,
  riskId: optId,
  reasonId: optId,
  siteId: optId,
  groupId: optId,
  categoryId: optId,
  subCategoryId: optId,
  itemId: optId,
  servicesAffected: optText(2000),
  retrospective: z.boolean().optional(),
  requesterId: optId,
  ownerId: optId,
  managerId: optId,
  implementerId: optId,
  reviewerId: optId,
  lineManagerId: optId,
  uatOwnerId: optId,
  approverId: optId,
  cabId: optId,
  impactDetails: optText(20_000),
  rolloutPlan: optText(20_000),
  backoutPlan: optText(20_000),
  checklist: optText(20_000),
  scheduledStart: optDate,
  scheduledEnd: optDate,
  /** Phase 205: the Review stage's Next review on. */
  nextReviewAt: optDate,
  downtimeStart: optDate,
  downtimeEnd: optDate,
  downtimeTypeId: optId,
  closureCodeId: optId,
  closureComments: optText(5000),
  /** Assets involved: replaces the linked set when given. */
  assetIds: z.array(z.string().min(1)).max(100).optional(),
  /** CIs involved: replaces the linked set when given. */
  ciIds: z.array(z.string().min(1)).max(100).optional(),
});
export type ChangeInput = z.input<typeof ChangeSchema>;
export type ChangePatch = Partial<ChangeInput>;
type ChangeData = z.infer<typeof ChangeSchema>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  title: { label: "Title" },
  description: { label: "Description" },
  changeTypeId: { label: "Change type", ref: "changeType" },
  workflowId: { label: "Workflow", ref: "changeWorkflow" },
  priorityId: { label: "Priority", ref: "priority" },
  impactId: { label: "Impact", ref: "impact" },
  urgencyId: { label: "Urgency", ref: "urgency" },
  riskId: { label: "Risk", ref: "changeRisk" },
  reasonId: { label: "Reason for change", ref: "changeReason" },
  siteId: { label: "Site", ref: "site" },
  groupId: { label: "Group", ref: "technicianGroup" },
  categoryId: { label: "Category", ref: "category" },
  subCategoryId: { label: "Sub category", ref: "subCategory" },
  itemId: { label: "Item", ref: "item" },
  servicesAffected: { label: "Services affected" },
  retrospective: { label: "Retrospective" },
  requesterId: { label: "Requester", ref: "user" },
  ownerId: { label: "Change owner", ref: "user" },
  managerId: { label: "Change manager", ref: "user" },
  implementerId: { label: "Implementer", ref: "user" },
  reviewerId: { label: "Reviewer", ref: "user" },
  lineManagerId: { label: "Line manager", ref: "user" },
  uatOwnerId: { label: "UAT owner", ref: "user" },
  approverId: { label: "Change approver", ref: "user" },
  cabId: { label: "CAB", ref: "cab" },
  impactDetails: { label: "Impact details" },
  rolloutPlan: { label: "Rollout plan" },
  backoutPlan: { label: "Backout plan" },
  checklist: { label: "Checklist" },
  scheduledStart: { label: "Scheduled start" },
  scheduledEnd: { label: "Scheduled end" },
  nextReviewAt: { label: "Next review on" },
  downtimeStart: { label: "Downtime start" },
  downtimeEnd: { label: "Downtime end" },
  downtimeTypeId: { label: "Downtime type", ref: "downtimeType" },
  closureCodeId: { label: "Closure code", ref: "changeClosureCode" },
  closureComments: { label: "Closure comments" },
};

const owner = (id: string) => ({ kind: "change" as const, id });

export async function changeRef(number: number) {
  return `${(await getSetting("itsm")).changePrefix}${number}`;
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new ChangeError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

function checkDates(d: Partial<ChangeData>) {
  const errors: Record<string, string[]> = {};
  if (d.scheduledStart && d.scheduledEnd && d.scheduledEnd <= d.scheduledStart) errors.scheduledEnd = ["The end must be after the start."];
  if (d.downtimeStart && d.downtimeEnd && d.downtimeEnd <= d.downtimeStart) errors.downtimeEnd = ["The end must be after the start."];
  if (Object.keys(errors).length) throw new ChangeError(Object.values(errors).flat().join(" "), errors);
}

/**
 * The status the engine gives a change at a point ("planning.default", "cab.approved"...). Phase 404:
 * the change's workflow may name its own there; one removed, switched off or moved to another
 * stage since falls back to the built-in one.
 */
async function statusFor(tx: Tx | typeof db, systemKey: string, flow?: ChangeFlow | null) {
  const own = flow?.entry[systemKey] ? await tx.stageStatus.findUnique({ where: { id: flow.entry[systemKey] } }) : null;
  if (own?.module === "CHANGE" && own.isActive && own.stage === systemKey.split(".")[0]) return own;
  const s = await tx.stageStatus.findUnique({ where: { module_systemKey: { module: "CHANGE", systemKey } } });
  if (!s) throw new ChangeError(`The "${systemKey}" status is missing. Ask an administrator to restore it.`);
  return s;
}

/** Freeze / maintenance conflicts for a schedule (empty result when there is no schedule). */
export async function scheduleConflicts(
  tx: Tx | typeof db,
  c: { scheduledStart: Date | null; scheduledEnd: Date | null; changeTypeId: string | null },
): Promise<Conflicts | null> {
  if (!c.scheduledStart || !c.scheduledEnd) return null;
  const [windows, type] = await Promise.all([
    tx.changeWindow.findMany({ where: { isActive: true } }),
    c.changeTypeId ? tx.changeType.findUnique({ where: { id: c.changeTypeId }, select: { isEmergency: true } }) : null,
  ]);
  return checkSchedule({ start: c.scheduledStart, end: c.scheduledEnd, changeTypeId: c.changeTypeId, isEmergency: Boolean(type?.isEmergency) }, windows);
}

async function enforceFreeze(tx: Tx, c: { scheduledStart: Date | null; scheduledEnd: Date | null; changeTypeId: string | null }) {
  const conflicts = await scheduleConflicts(tx, c);
  if (!conflicts?.freezes.length) return conflicts;
  if ((await getSetting("itsm", tx)).freezeBehaviour === "BLOCK") {
    const names = [...new Set(conflicts.freezes.map((f) => f.window.name))].join(", ");
    throw new ChangeError(`The schedule falls in a freeze window (${names}). Pick another time or use an emergency change type.`, {
      scheduledStart: ["Inside a freeze window."],
    });
  }
  return conflicts;
}

// Notifications --------------------------------------------------------------------

/** The change owner hears when a request or problem is linked to or detached from the change (not by themselves). */
async function notifyChangeOwner(tx: Tx, changeId: string, what: string, actor: ChangeActor, event: "change.linked.owner" | "change.unlinked.owner" = "change.linked.owner") {
  const c = await tx.change.findUniqueOrThrow({ where: { id: changeId }, select: { number: true, title: true, owner: { select: { id: true, email: true, isActive: true } } } });
  if (!c.owner?.isActive || c.owner.id === actor.id) return;
  const url = `${appUrl()}/changes/${c.number}`;
  await notifyEvent(tx, event, { "change.ref": await changeRef(c.number), "change.title": c.title, "link.what": what, "actor.name": actor.name }, [c.owner.email], {
    entityType: "Change",
    entityId: changeId,
    link: { label: "Open the change", url },
  });
}

/**
 * The requester of a request linked to (or detached from) a change hears about it. People who
 * are not technicians get their request's portal address, never the console's.
 */
async function notifyRequestRequester(tx: Tx, changeId: string, requestId: string, linked: boolean, actor: ChangeActor) {
  const [c, r, settings] = await Promise.all([
    tx.change.findUniqueOrThrow({ where: { id: changeId }, select: { number: true, title: true } }),
    tx.request.findUnique({ where: { id: requestId }, select: { number: true, kind: true, subject: true, requester: { select: { id: true, email: true, isActive: true, userType: true } } } }),
    getSetting("requests", tx),
  ]);
  if (!r?.requester?.isActive || r.requester.id === actor.id) return;
  const technician = r.requester.userType === "TECHNICIAN";
  await notifyEvent(
    tx,
    linked ? "change.request.linked.requester" : "change.request.unlinked.requester",
    { "change.ref": await changeRef(c.number), "change.title": c.title, "request.ref": formatRef(r, settings), "request.subject": r.subject, "actor.name": actor.name },
    [r.requester.email],
    { entityType: "Change", entityId: changeId, link: { label: "Open your request", url: `${appUrl()}${technician ? "/requests" : "/portal/requests"}/${r.number}` } },
  );
}

/** Ids saved on an event's rule (Setup > Notification rules): technicians or change role keys. */
async function pickedOnRule(tx: Tx, event: string) {
  const row = await tx.notificationTemplate.findUnique({ where: { event }, select: { recipients: true } });
  return Array.isArray(row?.recipients) ? row.recipients.filter((x): x is string => typeof x === "string") : [];
}

/** The technicians picked on a rule who are still active technicians hear about the change (never the actor). */
async function notifyPickedTechnicians(tx: Tx, event: "change.created.picked" | "change.closed.picked", changeId: string, actor: ChangeActor) {
  const ids = (await pickedOnRule(tx, event)).filter((id) => id !== actor.id);
  if (!ids.length) return;
  const [people, c] = await Promise.all([
    tx.user.findMany({ where: { id: { in: ids }, isActive: true, userType: "TECHNICIAN" }, select: { email: true } }),
    tx.change.findUniqueOrThrow({ where: { id: changeId }, select: { number: true, title: true } }),
  ]);
  await notifyEvent(tx, event, { "change.ref": await changeRef(c.number), "change.title": c.title, "actor.name": actor.name }, people.map((u) => u.email), {
    entityType: "Change",
    entityId: changeId,
    link: { label: "Open the change", url: `${appUrl()}/changes/${c.number}` },
  });
}

/** The change role keys picked on a rule that still exist. */
async function pickedRoleKeys(tx: Tx, event: string) {
  const valid = new Set([...CHANGE_ROLES.map((r) => r.key), "cab", ...(await tx.stageRole.findMany({ where: { module: "CHANGE", isActive: true }, select: { key: true } })).map((r) => r.key)]);
  return (await pickedOnRule(tx, event)).filter((k) => valid.has(k));
}

const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace("T", " ") : "?");

/**
 * The owners of the change's CIs (those in `ciIds`, or all of them) hear that downtime was
 * scheduled or canceled. Owners who are not technicians get no console link.
 */
async function notifyCiOwners(tx: Tx, changeId: string, scheduled: boolean, actor: ChangeActor, ciIds?: string[]) {
  const c = await tx.change.findUniqueOrThrow({
    where: { id: changeId },
    select: { number: true, title: true, downtimeStart: true, downtimeEnd: true, ciLinks: { where: ciIds ? { ciId: { in: ciIds } } : {}, select: { ci: { select: { name: true, isDeleted: true, owner: { select: { id: true, email: true, isActive: true, userType: true } } } } } } },
  });
  const cis = c.ciLinks.map((x) => x.ci).filter((ci) => !ci.isDeleted && ci.owner?.isActive && ci.owner.id !== actor.id);
  if (!cis.length) return;
  // Each owner once, with the names of their CIs.
  const byOwner = new Map<string, { email: string; technician: boolean; names: string[] }>();
  for (const ci of cis) {
    const o = ci.owner!;
    const entry = byOwner.get(o.id) ?? { email: o.email, technician: o.userType === "TECHNICIAN", names: [] };
    entry.names.push(ci.name);
    byOwner.set(o.id, entry);
  }
  const ref = await changeRef(c.number);
  for (const o of byOwner.values()) {
    await notifyEvent(
      tx,
      scheduled ? "change.downtime.scheduled" : "change.downtime.canceled",
      { "change.ref": ref, "change.title": c.title, "ci.names": o.names.join(", "), "change.downtime": `${fmt(c.downtimeStart)} to ${fmt(c.downtimeEnd)} (UTC)`, "actor.name": actor.name },
      [o.email],
      { entityType: "Change", entityId: changeId, link: o.technician ? { label: "Open the change", url: `${appUrl()}/changes/${c.number}` } : null },
    );
  }
}

/** An approval action (a CAB vote, a stage sign-off): the manager, owner, approver and CAB hear of it. */
/** An approval decision on the change's stage approvals (Phase 137): told as any approval action on it. */
export const notifyChangeApprovalActed = (tx: Tx, changeId: string, what: string, comment: string | null, actor: ChangeActor) => notifyApprovalAction(tx, changeId, what, comment, actor);

async function notifyApprovalAction(tx: Tx, changeId: string, what: string, comment: string | null, actor: ChangeActor) {
  await notifyRoles(tx, changeId, ["manager", "owner", "approver", "cab"], "change.approval.acted", { "approval.what": what, "change.comment": comment ? `Comment: ${comment}` : "" }, actor);
}

/**
 * `ask`: the mail brings the change to its readers (it entered a status, they were given a role), so
 * those with a CAB vote or stage sign-off waiting on it get decision buttons (Phase 349).
 * Returns who was sent the Sign off button (Phase 350: they get no "Stage sign-off needed" for the same move).
 */
async function notifyRoles(tx: Tx, changeId: string, roles: string[], event: string, values: Record<string, string | null | undefined>, actor: ChangeActor, ask = false) {
  const askedToSignOff = new Set<string>();
  if (!roles.length) return askedToSignOff;
  const change = await tx.change.findUniqueOrThrow({
    where: { id: changeId },
    include: { cab: { include: { members: { include: { user: { select: { id: true, email: true, isActive: true } } } } } } },
  });
  const ids = new Set<string>();
  for (const r of CHANGE_ROLES) {
    const id = (change as Record<string, unknown>)[r.field] as string | null;
    if (roles.includes(r.key) && id) ids.add(id);
  }
  // Custom roles (Setup > Change roles) by their keys.
  for (const id of await holdersOfKeys("CHANGE", changeId, roles, tx)) ids.add(id);
  if (roles.includes("cab")) {
    const members = (change.cab?.members ?? []).filter((m) => m.user.isActive).map((m) => m.user.id);
    members.forEach((id) => ids.add(id));
    // People covering for CAB members right now hear about it too.
    for (const d of await delegatesOf(tx, members)) ids.add(d.id);
  }
  if (actor.id) ids.delete(actor.id);
  if (!ids.size) return askedToSignOff;
  const users = await tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { id: true, email: true, userType: true } });
  const ref = await changeRef(change.number);
  const waiting = ask ? await waitingDecisions(tx, "CHANGE", change.id, users.map((u) => u.id)) : new Map<string, WaitingDecision>();
  // Technicians open the change; others (such as managers on a CAB) cannot, so they get the
  // approvals page when they have a CAB decision to make, and no link otherwise.
  const groups = [
    { tech: true, link: { label: "Open the change", url: `${appUrl()}/changes/${change.number}` } },
    { tech: false, link: roles.includes("cab") ? { label: "Open my approvals", url: `${appUrl()}/approvals` } : null },
  ];
  for (const g of groups) {
    // Each group splits by what waits on its readers: nothing, a vote, a sign-off.
    for (const what of [null, "vote", "signoff"] as const) {
      const to = users.filter((u) => (u.userType === "TECHNICIAN") === g.tech && (waiting.get(u.id) ?? null) === what);
      if (!to.length) continue;
      const sent = await notifyEvent(tx, event, { "change.ref": ref, "change.title": change.title, "actor.name": actor.name, ...values }, to.map((u) => u.email), {
        entityType: "Change",
        entityId: change.id,
        link: g.link,
        buttons: what ? decisionButtons("change", change.number, what) : null,
      });
      if (sent && what === "signoff") to.forEach((u) => askedToSignOff.add(u.id));
    }
  }
  return askedToSignOff;
}

/** The status's roles hear of it; returns who that mail gave Sign off. */
async function enteredStatus(tx: Tx, changeId: string, status: { name: string; notifyRoles: string[] }, actor: ChangeActor, comment?: string | null) {
  return notifyRoles(tx, changeId, status.notifyRoles, "change.status.roles", { "change.status": status.name, "change.comment": comment ? `Comment: ${comment}` : "" }, actor, true);
}

/** Phase 350: the change entered a stage; its status mail went out, then the stage's approvers it did not ask. */
async function enteredStage(tx: Tx, changeId: string, status: { name: string; notifyRoles: string[] }, actor: ChangeActor, comment?: string | null) {
  const asked = await enteredStatus(tx, changeId, status, actor, comment);
  await notifySignOffNeeded(tx, "CHANGE", changeId, actor, asked, comment);
}

// Create and update -----------------------------------------------------------------

/**
 * The change type's default workflow, else the oldest active normal workflow. Defaults always
 * include CAB evaluation: skipping it takes a pre-approved template or a change approver.
 * A type still pointing at a workflow without CAB (saved before this rule) is ignored.
 */
async function defaultWorkflowId(tx: Tx, changeTypeId: string | null | undefined) {
  const type = changeTypeId ? await tx.changeType.findUnique({ where: { id: changeTypeId }, include: { workflow: true } }) : null;
  if (type?.workflow?.isActive && type.workflow.stages.includes("cab")) return type.workflow.id;
  return (await tx.changeWorkflow.findFirst({ where: { isActive: true, kind: "GENERAL", stages: { has: "cab" } }, orderBy: { createdAt: "asc" } }))?.id;
}

export type WorkflowOptions = {
  /** Change approvers may pick any workflow; everyone else gets the change type's default,
   * so a major change cannot skip CAB evaluation by choosing a standard workflow. */
  canChooseWorkflow?: boolean;
};

/** Custom role holders from the form (role id -> user id or null); left out: unchanged. */
type RoleOptions = { roles?: Record<string, string | null> };

/** A role problem as the form shows it. */
function roleFail(err: unknown): never {
  if (err instanceof StageRoleError) throw new ChangeError(err.message, err.fieldErrors);
  throw err;
}

export async function createChange(input: ChangeInput, actor: ChangeActor, options: { fromRequestId?: string; templateId?: string | null; custom?: Record<string, unknown> } & WorkflowOptions & RoleOptions = {}) {
  const template = options.templateId ? await db.changeTemplate.findUnique({ where: { id: options.templateId }, include: { workflow: true } }) : null;
  if (options.templateId && !template?.isActive) throw new ChangeError("That change template is no longer available.");
  // Template defaults fill whatever the form left empty.
  const filled: Record<string, unknown> = { ...input };
  if (template) {
    for (const [k, v] of Object.entries(parseTemplateDefaults(template.defaults))) if (filled[k] === undefined || filled[k] === null || filled[k] === "") filled[k] = v;
    if (!filled.changeTypeId && template.changeTypeId) filled.changeTypeId = template.changeTypeId;
  }
  const { assetIds, ciIds, ...data } = parse(ChangeSchema, filled as ChangeInput);
  checkDates(data);
  const cf = await applyRecordFields(db, "CHANGE", options.custom, {});
  if (cf?.errors) throw new ChangeError("Check the highlighted fields.", cf.errors);
  // The template's workflow is used only while it still fits the template (pre-approved
  // templates: no CAB; others: with CAB). It is checked here, not just when the template is
  // saved, because the workflow itself can be edited later.
  const templateWorkflow = template && templateWorkflowAllowed(template) ? template.workflowId : null;
  return db.$transaction(async (tx) => {
    const workflowId = (options.canChooseWorkflow && data.workflowId) || templateWorkflow || (await defaultWorkflowId(tx, data.changeTypeId));
    const workflow = workflowId ? await tx.changeWorkflow.findUnique({ where: { id: workflowId } }) : null;
    if (!workflow?.isActive) throw new ChangeError("Choose a workflow.", { workflowId: ["Choose a workflow."] });
    const status = await statusFor(tx, `${workflow.stages[0]}.default`, parseFlow(workflow.flow));
    await checkRoleFilters(tx, "CHANGE", CHANGE_ROLES.map((r) => ({ key: r.key, field: r.field, userId: (data as unknown as Record<string, string | null | undefined>)[r.field] }))).catch(roleFail);
    const conflicts = await enforceFreeze(tx, { scheduledStart: data.scheduledStart ?? null, scheduledEnd: data.scheduledEnd ?? null, changeTypeId: data.changeTypeId ?? null });
    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('change_number_seq')`;
    const change = await tx.change.create({
      data: {
        ...data,
        customFields: cf?.values ?? {},
        workflowId: workflow.id,
        number: Number(nextval),
        stage: workflow.stages[0],
        statusId: status.id,
        requesterId: data.requesterId ?? actor.id,
        createdById: actor.id,
        templateId: template?.id ?? null,
      },
    });
    const notes = [
      ...(template ? [`From template "${template.name}"${template.preApproved && workflow.id === templateWorkflow ? " (pre-approved standard change)" : ""}.`] : []),
      ...(conflicts?.freezes.length ? ["Scheduled inside a freeze window."] : []),
    ];
    await recordWork(tx, owner(change.id), actor, "change.created", notes.length ? { detail: notes.join(" ") } : undefined);
    if (options.roles) await syncRoleHolders(tx, "CHANGE", change.id, options.roles).catch(roleFail);
    if (assetIds?.length) await syncAssets(tx, "change", change.id, assetIds);
    if (ciIds?.length) await syncCis(tx, "change", change.id, ciIds);
    const tasks = template ? parseTemplateTasks(template.tasks) : [];
    if (tasks.length) {
      await tx.workTask.createMany({
        data: tasks.map((t, i) => ({
          changeId: change.id,
          // A stage the change's workflow does not have would make the task impossible to finish.
          stage: t.stage && workflow.stages.includes(t.stage) ? t.stage : null,
          title: t.title,
          description: t.description ?? null,
          sortOrder: i,
          createdById: actor.id,
        })),
      });
    }
    if (options.fromRequestId) await attachRequest(tx, change, options.fromRequestId, "INITIATED", actor);
    await enteredStage(tx, change.id, status, actor);
    await notifyPickedTechnicians(tx, "change.created.picked", change.id, actor);
    if ((change.downtimeStart || change.downtimeEnd) && ciIds?.length) await notifyCiOwners(tx, change.id, true, actor);
    // Phase 404: the workflow's steps from its first status. One that cannot run yet is left in the history.
    await runFlow(tx, change.id, actor, { strict: false });
    return { change, conflicts };
  });
}

export async function updateChange(
  id: string,
  patch: ChangePatch,
  actor: ChangeActor,
  options: WorkflowOptions &
    RoleOptions & {
      custom?: Record<string, unknown>;
      /** Phase 274: the newest history entry the edit page had seen; a save replacing changes made after it is refused. */
      unseenSince?: Date;
      /** The zone the refusal's times are written in. */
      zone?: string;
      /** Phase 278: what the edit form's involved assets and CIs could show; links outside it stay. */
      involvedWithin?: InvolvedWithin;
      /** Phase 306: Pick up, which makes the person the change owner only while no one else is. */
      pickUp?: boolean;
    } = {},
) {
  const { assetIds, ciIds, ...data } = parse(ChangeSchema.partial(), patch) as Partial<ChangeData>;
  // A change always has a workflow; an empty value means "leave it".
  if (!data.workflowId || !options.canChooseWorkflow) delete data.workflowId;
  // Phase 274: a workflow the change type brings below is the change's doing, not the page's.
  const sentWorkflow = "workflowId" in data;
  return db.$transaction(async (tx) => {
    // Phase 398: locked before it is read, for every save (Pick up's check included).
    await lockRecord(tx, "Change", id);
    const current = await tx.change.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ChangeError("That change no longer exists.");
    if (current.completedAt) throw new ChangeError("This change is closed and can no longer be edited.");
    const held = options.pickUp ? await pickUpRefusal(tx, current.ownerId, actor.id) : null;
    if (held) throw new ChangeError(held);
    // During submission a new change type brings its own workflow (unless an approver picked one).
    if (current.stage === "submission" && !data.workflowId && "changeTypeId" in data && data.changeTypeId !== current.changeTypeId) {
      const wf = await defaultWorkflowId(tx, data.changeTypeId);
      if (wf) data.workflowId = wf;
    }
    if (current.stage !== "submission" && "changeTypeId" in data && data.changeTypeId !== current.changeTypeId && !options.canChooseWorkflow) {
      throw new ChangeError("The change type can only change during submission.", { changeTypeId: ["Only during submission."] });
    }
    if (data.workflowId && data.workflowId !== current.workflowId) {
      if (current.stage !== "submission") throw new ChangeError("The workflow can only change during submission.");
      const wf = await tx.changeWorkflow.findUnique({ where: { id: data.workflowId } });
      if (!wf?.isActive) throw new ChangeError("Choose an active workflow.", { workflowId: ["Choose an active workflow."] });
    }
    const merged = { ...current, ...data };
    checkDates(merged);
    let conflicts: Conflicts | null = null;
    const scheduleChanged = ["scheduledStart", "scheduledEnd", "changeTypeId"].some((k) => k in data);
    if (scheduleChanged) conflicts = await enforceFreeze(tx, merged);
    const changes = await diffFields(tx, TRACKED, current, data);
    const cf = await applyRecordFields(tx, "CHANGE", options.custom, current.customFields);
    if (cf?.errors) throw new ChangeError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    if (assetIds) {
      const c = await syncAssets(tx, "change", id, assetIds, options.involvedWithin?.assets);
      if (c) changes.push(c);
    }
    const ciBefore = ciIds ? (await tx.changeCi.findMany({ where: { changeId: id }, select: { ciId: true } })).map((x) => x.ciId) : [];
    if (ciIds) {
      const c = await syncCis(tx, "change", id, ciIds, options.involvedWithin?.cis);
      if (c) changes.push(c);
    }
    // Someone newly given a built-in role must meet its criteria.
    await checkRoleFilters(
      tx,
      "CHANGE",
      CHANGE_ROLES.filter((r) => r.field in data && (data as Record<string, unknown>)[r.field] !== (current as Record<string, unknown>)[r.field]).map((r) => ({ key: r.key, field: r.field, userId: (data as unknown as Record<string, string | null | undefined>)[r.field] })),
    ).catch(roleFail);
    const roleSync = options.roles ? await syncRoleHolders(tx, "CHANGE", id, options.roles).catch(roleFail) : null;
    if (roleSync) changes.push(...roleSync.changes);
    // Phase 274: what the page sent replacing a change made after the page was drawn is refused
    // (the links and roles synced above go back with the transaction).
    if (options.unseenSince) {
      const sent = changes.filter((c) => c.field !== "workflowId" || sentWorkflow);
      const lines = await collidingLines(tx, "Change", id, options.unseenSince, sent, options.zone);
      if (lines) throw new ChangeError(collisionMessage("change"), { overwrite: lines });
    }
    if (!changes.length) return { change: current, conflicts };
    const change = await tx.change.update({ where: { id }, data: { ...data, ...(cf?.changes.length ? { customFields: cf.values } : {}) } as Prisma.ChangeUncheckedUpdateInput });
    await recordWork(tx, owner(id), actor, "change.updated", { changes });
    // Downtime: set or moved -> scheduled; cleared -> canceled; a CI added under it -> its owner.
    const had = Boolean(current.downtimeStart || current.downtimeEnd);
    const has = Boolean(change.downtimeStart || change.downtimeEnd);
    const moved = current.downtimeStart?.getTime() !== change.downtimeStart?.getTime() || current.downtimeEnd?.getTime() !== change.downtimeEnd?.getTime();
    if (has && moved) await notifyCiOwners(tx, id, true, actor);
    else if (had && !has) await notifyCiOwners(tx, id, false, actor, ciBefore.length ? ciBefore : undefined);
    else if (has && ciIds) {
      const added = ciIds.filter((x) => !ciBefore.includes(x));
      if (added.length) await notifyCiOwners(tx, id, true, actor, added);
    }
    // Edited during or after CAB evaluation (by a person): the roles picked on the rule hear of it.
    const wf = await tx.changeWorkflow.findUnique({ where: { id: change.workflowId }, select: { stages: true } });
    const cabAt = wf?.stages.indexOf("cab") ?? -1;
    if (actor.type !== "system" && cabAt >= 0 && wf!.stages.indexOf(current.stage) >= cabAt) {
      const keys = await pickedRoleKeys(tx, "change.edited.afterCab");
      const lines = changes.map((c) => `${c.label}: ${c.from ?? "empty"} -> ${c.to ?? "empty"}`).join("\n");
      if (keys.length) await notifyRoles(tx, id, keys, "change.edited.afterCab", { "change.changes": lines }, actor);
    }
    const newRoles = CHANGE_ROLES.filter((r) => r.field in data && (data as Record<string, unknown>)[r.field] && (data as Record<string, unknown>)[r.field] !== (current as Record<string, unknown>)[r.field]);
    const customKeys = (roleSync?.changes ?? []).filter((c) => c.to).map((c) => c.field.slice(5));
    if (newRoles.length || customKeys.length) {
      const labels = [...newRoles.map((r) => r.label), ...(roleSync?.gained ?? []).map((g) => g.label)];
      await notifyRoles(tx, id, [...newRoles.map((r) => r.key), ...customKeys], "change.role.assigned", { "change.roles": labels.join(", ") }, actor, true);
    }
    // People taken out of a role hear about it (each once, with the roles they lost).
    const lost = new Map<string, string[]>();
    for (const r of CHANGE_ROLES) {
      const before = (current as Record<string, unknown>)[r.field] as string | null;
      if (!(r.field in data) || !before || before === (data as Record<string, unknown>)[r.field] || before === actor.id) continue;
      lost.set(before, [...(lost.get(before) ?? []), r.label]);
    }
    for (const l of roleSync?.lost ?? []) if (l.userId !== actor.id) lost.set(l.userId, [...(lost.get(l.userId) ?? []), l.label]);
    if (lost.size) {
      const people = await tx.user.findMany({ where: { id: { in: [...lost.keys()] }, isActive: true }, select: { id: true, email: true } });
      const ref = await changeRef(change.number);
      for (const p of people) {
        await notifyEvent(tx, "change.role.removed", { "change.ref": ref, "change.title": change.title, "change.roles": lost.get(p.id)!.join(", "), "actor.name": actor.name }, [p.email], { entityType: "Change", entityId: id, link: null });
      }
    }
    return { change, conflicts };
  });
}

export async function saveStageNote(id: string, stage: string, text: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    // Phase 398: the notes are rewritten whole, so another stage's note saved at once must be read first.
    await lockRecord(tx, "Change", id);
    const current = await tx.change.findUnique({ where: { id }, include: { workflow: true } });
    if (!current || current.isDeleted) throw new ChangeError("That change no longer exists.");
    if (!current.workflow.stages.includes(stage)) throw new ChangeError("That stage is not part of this change's workflow.");
    const notes = { ...((current.stageNotes as Record<string, string> | null) ?? {}), [stage]: text.slice(0, 20_000) };
    await tx.change.update({ where: { id }, data: { stageNotes: notes } });
    await recordWork(tx, owner(id), actor, "change.stage_note", { detail: CHANGE_STAGE_LABEL[stage] ?? stage });
  });
}

/** Phase 205: the change's stage schedules, by stage (UAT and Release; stages not set yet are left out). */
export async function changeStageSchedules(changeId: string): Promise<Partial<Record<ChangeScheduledStage, StageSchedule>>> {
  const rows = await db.changeStageSchedule.findMany({ where: { changeId } });
  return Object.fromEntries(
    rows.filter((r) => hasChangeStageSchedule(r.stage)).map((r) => [r.stage, { scheduledStart: r.scheduledStart, scheduledEnd: r.scheduledEnd, actualStart: r.actualStart, actualEnd: r.actualEnd }]),
  );
}

/**
 * Phase 205: sets one stage's schedule (UAT's four dates, the Release stage's actual ones; empty
 * clears; any other date is left empty), on a stage of the change's workflow, with the history.
 */
export async function saveChangeStageSchedule(id: string, stage: string, input: StageSchedule, actor: ChangeActor) {
  if (!hasChangeStageSchedule(stage)) throw new ChangeError("That stage has no schedule of its own.");
  const wanted = onlyStageDates(stage, input);
  const problems = scheduleProblems(wanted);
  if (problems) throw new ChangeError("Check the highlighted fields.", problems);
  await db.$transaction(async (tx) => {
    const current = await tx.change.findUnique({ where: { id }, include: { workflow: { select: { stages: true } } } });
    if (!current || current.isDeleted) throw new ChangeError("That change no longer exists.");
    if (current.completedAt) throw new ChangeError("This change is closed.");
    if (!current.workflow.stages.includes(stage)) throw new ChangeError("That stage is not part of this change's workflow.");
    const row = await tx.changeStageSchedule.findUnique({ where: { changeId_stage: { changeId: id, stage } } });
    const before: StageSchedule = row ? { scheduledStart: row.scheduledStart, scheduledEnd: row.scheduledEnd, actualStart: row.actualStart, actualEnd: row.actualEnd } : EMPTY_SCHEDULE;
    const changes = scheduleChanges(stage, before, wanted, CHANGE_STAGE_LABEL[stage] ?? stage);
    if (!changes.length) return;
    await tx.changeStageSchedule.upsert({ where: { changeId_stage: { changeId: id, stage } }, create: { changeId: id, stage, ...wanted }, update: wanted });
    await recordWork(tx, owner(id), actor, "change.stage_schedule", { changes, detail: CHANGE_STAGE_LABEL[stage] ?? stage });
  });
}

// Status and stage moves ---------------------------------------------------------------

/** Updates the change only if it is still in the expected stage and status (guards double submits). */
async function moveGuarded(tx: Tx, current: { id: string; stage: string; statusId: string }, data: Prisma.ChangeUncheckedUpdateManyInput) {
  const n = await tx.change.updateMany({ where: { id: current.id, stage: current.stage, statusId: current.statusId }, data });
  if (n.count !== 1) throw new ChangeError("Someone else just updated this change. Reload and try again.");
}

/** A closure code and closing comments given with a close (the list's Close): each left out stays as it is. */
export type ChangeClosure = { closureCodeId?: string | null; closureComments?: string | null };

/** Phase 404: what a person's move may set off in the change's workflow. */
export type MoveOptions = {
  /** The person may close changes, so a workflow step that completes or cancels the change runs for them. Left out: yes. */
  mayClose?: boolean;
};

/**
 * The closure fields to write with a status move, and their history lines. A closure code must
 * be active, unless it is the one the change already has.
 */
async function closureUpdate(tx: Tx, current: { closureCodeId: string | null; closureComments: string | null }, closure: ChangeClosure | undefined) {
  const data: { closureCodeId?: string | null; closureComments?: string | null } = {};
  const changes: { field: string; label: string; from: string | null; to: string | null }[] = [];
  if (!closure) return { data, changes, codeId: current.closureCodeId };
  if (closure.closureCodeId !== undefined && closure.closureCodeId !== current.closureCodeId) {
    const [code, old] = await Promise.all([
      closure.closureCodeId ? tx.changeClosureCode.findUnique({ where: { id: closure.closureCodeId } }) : null,
      current.closureCodeId ? tx.changeClosureCode.findUnique({ where: { id: current.closureCodeId } }) : null,
    ]);
    if (closure.closureCodeId && !code?.isActive) throw new ChangeError("Choose an active closure code.", { closureCodeId: ["Choose an active closure code."] });
    data.closureCodeId = closure.closureCodeId;
    changes.push({ field: "closureCodeId", label: "Closure code", from: old?.name ?? null, to: code?.name ?? null });
  }
  const comments = closure.closureComments?.trim() || null;
  if (closure.closureComments !== undefined && comments !== (current.closureComments ?? null)) {
    data.closureComments = comments;
    changes.push({ field: "closureComments", label: "Closure comments", from: current.closureComments, to: comments });
  }
  return { data, changes, codeId: data.closureCodeId !== undefined ? data.closureCodeId : current.closureCodeId };
}

export async function setStatus(id: string, statusId: string, comment: string | null, actor: ChangeActor, closure?: ChangeClosure, options: MoveOptions = {}) {
  await db.$transaction(async (tx) => {
    const current = await tx.change.findUnique({ where: { id }, include: { workflow: { select: { flow: true } } } });
    if (!current || current.isDeleted) throw new ChangeError("That change no longer exists.");
    if (current.completedAt) throw new ChangeError("This change is closed.");
    // Phase 296: the status the change already has is no change, even when it is switched off since
    // or set by the system (the stage form lists it as the current one).
    if (statusId === current.statusId) return;
    const status = await tx.stageStatus.findUnique({ where: { id: statusId } });
    const flow = parseFlow(current.workflow.flow);
    // Phase 404: a status kept for the workflows that list it is not this change's unless its workflow does.
    if (!status || status.module !== "CHANGE" || status.stage !== current.stage || !status.isActive || status.isSystem || !flowOffers(flow, status)) {
      throw new ChangeError("That status is not available in this stage.");
    }
    if (status.id === current.statusId) return;
    const unmet = conditionProblem(flow, status, current);
    if (unmet) throw new ChangeError(unmet);
    const finishing = status.systemKey === "close.completed" || status.systemKey === "close.cancelled";
    // Written in the same move as the status, so a refused close leaves them as they were.
    const close = await closureUpdate(tx, current, closure);
    if (status.systemKey === "close.completed" && (await openTaskCount(tx, owner(id))) > 0) {
      throw new ChangeError("Complete or cancel every task before completing the change.");
    }
    if (status.systemKey === "close.completed" && !close.codeId && (await getSetting("itsm", tx)).changeRequireClosureCode) {
      throw new ChangeError("Set a closure code (Edit) before completing the change.");
    }
    if (status.systemKey === "close.completed") {
      const missing = await stageExitErrors(tx, "change", current, current.stage);
      if (missing) throw new ChangeError(`Fill in ${missing.join(", ")} before completing the change.`);
    }
    await moveGuarded(tx, current, { statusId: status.id, statusComment: comment, completedAt: finishing ? new Date() : null, ...close.data });
    const from = await tx.stageStatus.findUniqueOrThrow({ where: { id: current.statusId } });
    await recordWork(tx, owner(id), actor, "change.status", {
      changes: [{ field: "statusId", label: "Status", from: from.name, to: status.name }, ...close.changes],
      detail: comment ?? undefined,
    });
    await enteredStatus(tx, id, status, actor, comment);
    if (status.systemKey === "close.completed") await notifyPickedTechnicians(tx, "change.closed.picked", id, actor);
    await runFlow(tx, id, actor, { strict: true, mayClose: options.mayClose });
  });
}

async function enterStage(
  tx: Tx,
  current: { id: string; stage: string; statusId: string; cabId: string | null },
  target: string,
  actor: ChangeActor,
  comment: string | null,
  flow: ChangeFlow | null = null,
  /** Phase 404: a workflow step names the status the change takes there (CAB evaluation always starts waiting). */
  into: { status?: StatusRow; completedAt?: Date } = {},
) {
  const itsm = await getSetting("itsm", tx);
  let statusKey = `${target}.default`;
  const extra: Prisma.ChangeUncheckedUpdateManyInput = {};
  if (target === "cab") {
    const cab = current.cabId ? await tx.cab.findUnique({ where: { id: current.cabId }, include: { members: { include: { user: true } } } }) : null;
    const members = (cab?.members ?? []).filter((m) => m.user.isActive);
    if (!cab?.isActive || members.length === 0) throw new ChangeError(NO_CAB, { cabId: ["Choose a CAB."] });
    statusKey = "cab.pending";
    extra.cabStatus = "PENDING";
    await tx.cabRound.updateMany({ where: { changeId: current.id, isCurrent: true }, data: { isCurrent: false } });
    const last = await tx.cabRound.aggregate({ where: { changeId: current.id }, _max: { round: true } });
    await tx.cabRound.create({
      data: {
        changeId: current.id,
        round: (last._max.round ?? 0) + 1,
        cabName: cab.name,
        rule: itsm.cabRule,
        votes: { create: members.map((m) => ({ approverId: m.userId })) },
      },
    });
  }
  const status = target !== "cab" && into.status ? into.status : await statusFor(tx, statusKey, flow);
  await moveGuarded(tx, current, { stage: target, statusId: status.id, statusComment: comment, completedAt: into.completedAt ?? null, ...extra });
  return status;
}

const NO_CAB = "Choose a CAB with at least one active member before CAB evaluation.";

// Workflow steps (Phase 404) ----------------------------------------------------------------

const loadChange = (tx: Tx, id: string) => tx.change.findUnique({ where: { id }, include: { workflow: true } });
type Loaded = NonNullable<Awaited<ReturnType<typeof loadChange>>>;
type StatusRow = Awaited<ReturnType<typeof statusFor>>;
type FlowRun = { /** A person's own move: a step that cannot run fails it, and the move is undone with it. */ strict: boolean; mayClose?: boolean };

/** What a condition of the workflow still asks of the change before it may take a status, or null. */
function conditionProblem(flow: ChangeFlow | null, status: { id: string; name: string }, record: Record<string, unknown>) {
  const condition = conditionFor(flow, status.id);
  const missing = condition ? missingFieldsByPlace(record, condition.fields) : null;
  return missing ? `${condition!.name} Fill in ${missing} before ${status.name}.` : null;
}

/**
 * Why the change cannot go to a stage and status now, or null. Writes nothing, except the stage
 * sign-off the person may give themselves (as Move to the next stage does), so that is asked last.
 */
async function moveProblem(tx: Tx, current: Loaded, to: { stage: string; status: StatusRow }, flow: ChangeFlow | null, actor: ChangeActor): Promise<string | null> {
  const { status } = to;
  if (status.module !== "CHANGE" || status.stage !== to.stage || !status.isActive) return "That status is no longer available.";
  const unmet = conditionProblem(flow, status, current);
  if (unmet) return unmet;
  if (status.systemKey === "close.cancelled") return null;
  const stages = current.workflow.stages;
  const leaving = to.stage !== current.stage;
  if (leaving) {
    if (stages.indexOf(to.stage) <= stages.indexOf(current.stage)) return "A workflow step leads on to a later stage. Use Send back to go back.";
    if (current.stage === "cab" && current.cabStatus !== "APPROVED") return "The CAB has not approved this change yet.";
    if ((await openTaskCount(tx, owner(current.id), current.stage)) > 0) return `Finish the ${CHANGE_STAGE_LABEL[current.stage]} tasks first.`;
    const missing = await stageExitErrors(tx, "change", current, current.stage);
    if (missing) return `Fill in ${missing.join(", ")} before leaving ${CHANGE_STAGE_LABEL[current.stage]}.`;
    const held = await changeApprovalsHoldingStage(tx, current.id, current.stage);
    if (held) return held;
    if (to.stage === "cab") {
      const cab = current.cabId ? await tx.cab.findUnique({ where: { id: current.cabId }, include: { members: { include: { user: { select: { isActive: true } } } } } }) : null;
      if (!cab?.isActive || !cab.members.some((m) => m.user.isActive)) return NO_CAB;
    }
  }
  if (status.systemKey === "close.completed") {
    if ((await openTaskCount(tx, owner(current.id))) > 0) return "Complete or cancel every task before completing the change.";
    if (!current.closureCodeId && (await getSetting("itsm", tx)).changeRequireClosureCode) return "Set a closure code (Edit) before completing the change.";
    const missing = await stageExitErrors(tx, "change", current, "close");
    if (missing) return `Fill in ${missing.join(", ")} before completing the change.`;
  }
  return leaving ? checkSignOffBeforeLeaving(tx, "CHANGE", current.id, actor.id) : null;
}

/** Puts the change on a stage and status (moveProblem said it may), with its history and mail. */
async function applyMove(tx: Tx, current: Loaded, to: { stage: string; status: StatusRow }, flow: ChangeFlow | null, actor: ChangeActor, comment: string | null) {
  const { status } = to;
  if (status.systemKey === "close.cancelled") return cancelNow(tx, current, comment ?? "Cancelled by its workflow.", actor);
  const from = await tx.stageStatus.findUniqueOrThrow({ where: { id: current.statusId } });
  const finishing = status.systemKey === "close.completed";
  if (to.stage === current.stage) {
    await moveGuarded(tx, current, { statusId: status.id, statusComment: comment, completedAt: finishing ? new Date() : null });
    await recordWork(tx, owner(current.id), actor, "change.status", { changes: [{ field: "statusId", label: "Status", from: from.name, to: status.name }], detail: comment ?? undefined });
    await enteredStatus(tx, current.id, status, actor, comment);
  } else {
    const entered = await enterStage(tx, current, to.stage, actor, comment, flow, { status, ...(finishing ? { completedAt: new Date() } : {}) });
    await settleChangeApprovals(tx, current.id, actor);
    // The status is written with the stage, so the workflow view reads back where the step led.
    await recordWork(tx, owner(current.id), actor, "change.stage", {
      changes: [
        { field: "stage", label: "Stage", from: CHANGE_STAGE_LABEL[current.stage], to: CHANGE_STAGE_LABEL[to.stage] },
        { field: "statusId", label: "Status", from: from.name, to: entered.name },
      ],
      detail: comment ?? undefined,
    });
    await enteredStage(tx, current.id, entered, actor, comment);
  }
  if (finishing) await notifyPickedTechnicians(tx, "change.closed.picked", current.id, actor);
}

/**
 * Takes one step of the workflow: to its stage and status when the change may go there. When it
 * may not, a person's own move fails with the reason; otherwise the reason is left in the history
 * and the change stays, for someone to move it on from its page. Returns whether it moved.
 */
async function takeStep(tx: Tx, current: Loaded, target: FlowTarget, flow: ChangeFlow | null, actor: ChangeActor, comment: string | null, run: FlowRun) {
  const status = await tx.stageStatus.findUnique({ where: { id: target.statusId } });
  const closes = status?.systemKey === "close.completed" || status?.systemKey === "close.cancelled";
  const problem = !status
    ? "This workflow's step leads to a status that no longer exists. Ask an administrator to check the workflow."
    : run.strict && run.mayClose === false && closes
      ? "This step closes the change, and you cannot close changes."
      : await moveProblem(tx, current, { stage: target.stage, status }, flow, actor);
  if (problem) {
    if (run.strict) throw new ChangeError(problem);
    await recordWork(tx, owner(current.id), actor, "change.flow_held", { detail: `Not moved to ${status ? `${CHANGE_STAGE_LABEL[target.stage]}: ${status.name}` : "the next status"}. ${problem}` });
    return false;
  }
  await applyMove(tx, current, { stage: target.stage, status: status! }, flow, actor, comment);
  return true;
}

/** The newest approval a workflow step asked for on the change's present visit to the step's status. */
const flowLevel = (tx: Tx, changeId: string, stepId: string) => tx.changeApprovalLevel.findFirst({ where: { changeId, flowStepId: stepId }, orderBy: { createdAt: "desc" } });

/**
 * A workflow step's approvals follow the change's status. Away from the step's status (`at`: where
 * the change is now; null: nowhere, it was cancelled) one still waiting is withdrawn, and a decided
 * one stays on record but no longer speaks for its step, so coming back asks again.
 */
async function leaveFlowApprovals(tx: Tx, changeId: string, at: { statusId: string; flow: ChangeFlow | null } | null, actor: ChangeActor) {
  const levels = await tx.changeApprovalLevel.findMany({ where: { changeId, flowStepId: { not: null }, NOT: { flowStepId: { startsWith: SPENT } } } });
  let withdrawn = false;
  for (const level of levels) {
    if (at && stepFrom(at.flow, at.statusId)?.id === level.flowStepId) continue;
    if (level.status === "PENDING") {
      await tx.changeApprovalLevel.delete({ where: { id: level.id } });
      await recordWork(tx, owner(changeId), actor, "change.approval_withdrawn", { detail: `${CHANGE_STAGE_LABEL[level.stage]}: ${level.name}` });
      withdrawn = true;
    } else await tx.changeApprovalLevel.update({ where: { id: level.id }, data: { flowStepId: `${SPENT}${level.flowStepId}` } });
  }
  if (withdrawn) await settleChangeApprovals(tx, changeId, actor);
}
const SPENT = "done:";

/**
 * Asks the holders of an approval step's roles, as an approval level of the stage (so the email
 * with its buttons, My approvals and delegation come with it). Returns why it could not, or null.
 */
async function askFlowApproval(tx: Tx, current: Loaded, step: FlowApproval, actor: ChangeActor): Promise<string | null> {
  // Asked already on this visit (waiting, or decided and not yet followed): not asked twice.
  if (await flowLevel(tx, current.id, step.id)) return null;
  if (!CHANGE_APPROVAL_STAGES.includes(current.stage)) return `${step.name} cannot be asked in ${CHANGE_STAGE_LABEL[current.stage]}.`;
  const ids = new Set<string>();
  for (const r of CHANGE_ROLES) {
    const id = (current as Record<string, unknown>)[r.field];
    if (step.roles.includes(r.key) && typeof id === "string") ids.add(id);
  }
  for (const id of await holdersOfKeys("CHANGE", current.id, step.roles, tx)) ids.add(id);
  const people = ids.size ? await tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { id: true } }) : [];
  if (!people.length) {
    const custom = await tx.stageRole.findMany({ where: { module: "CHANGE", key: { in: step.roles } }, select: { key: true, name: true } });
    const names = step.roles.map((k) => CHANGE_ROLES.find((r) => r.key === k)?.label ?? custom.find((r) => r.key === k)?.name ?? k);
    return `Choose the ${names.join(" or ").toLowerCase()} (Edit) before ${step.name}.`;
  }
  const last = await tx.changeApprovalLevel.aggregate({ where: { changeId: current.id, stage: current.stage }, _max: { position: true } });
  await tx.changeApprovalLevel.create({
    data: { changeId: current.id, stage: current.stage, position: (last._max.position ?? 0) + 1, name: step.name, rule: step.rule, createdById: actor.id, flowStepId: step.id, approvals: { create: people.map((p) => ({ approverId: p.id })) } },
  });
  await recordWork(tx, owner(current.id), actor, "change.approval_level_added", { detail: `${CHANGE_STAGE_LABEL[current.stage]}: ${step.name} (${RULE_LABEL[step.rule]})` });
  await settleChangeApprovals(tx, current.id, actor);
  return null;
}

/**
 * Runs the workflow's steps from the status the change just took, until one waits: an approval, a
 * step someone confirms, a status without a step. Every move of a change ends here.
 */
async function runFlow(tx: Tx, id: string, actor: ChangeActor, run: FlowRun) {
  const seen = new Set<string>();
  for (;;) {
    const current = await loadChange(tx, id);
    if (!current || current.isDeleted) return;
    const flow = parseFlow(current.workflow.flow);
    await leaveFlowApprovals(tx, id, current.completedAt ? null : { statusId: current.statusId, flow }, actor);
    const step = current.completedAt ? null : stepFrom(flow, current.statusId);
    // A status met twice means the steps lead round in a circle: it rests there.
    if (!step || seen.has(current.statusId)) return;
    seen.add(current.statusId);
    if (step.kind === "approval") {
      const problem = await askFlowApproval(tx, current, step, actor);
      if (problem && run.strict) throw new ChangeError(problem);
      if (problem) await recordWork(tx, owner(id), actor, "change.flow_held", { detail: `${step.name} not asked. ${problem}` });
      return;
    }
    if (step.trigger !== "auto" || !(await takeStep(tx, current, step.to, flow, actor, null, run))) return;
  }
}

/** A workflow step's approval was approved or rejected: the change goes where the step says (approvals.ts). */
export async function flowApprovalDecided(tx: Tx, level: { changeId: string; flowStepId: string | null }, outcome: "APPROVED" | "REJECTED", actor: ChangeActor) {
  if (!level.flowStepId) return;
  const current = await loadChange(tx, level.changeId);
  if (!current || current.isDeleted || current.completedAt) return;
  const flow = parseFlow(current.workflow.flow);
  const step = stepFrom(flow, current.statusId);
  if (step?.kind !== "approval" || step.id !== level.flowStepId) return;
  const run = { strict: false };
  const moved = await takeStep(tx, current, outcome === "APPROVED" ? step.approved : step.rejected, flow, actor, `${step.name}: ${outcome === "APPROVED" ? "approved" : "rejected"}.`, run);
  if (moved) await runFlow(tx, level.changeId, actor, run);
}

/**
 * Moves the change on: to the next stage in its workflow, or, where its workflow has a step for
 * the status it has, by that step.
 */
export async function advanceStage(id: string, comment: string | null, actor: ChangeActor, options: MoveOptions = {}) {
  await db.$transaction(async (tx) => {
    const current = await loadChange(tx, id);
    if (!current || current.isDeleted) throw new ChangeError("That change no longer exists.");
    if (current.completedAt) throw new ChangeError("This change is closed.");
    const flow = parseFlow(current.workflow.flow);
    const run: FlowRun = { strict: true, mayClose: options.mayClose };
    // Phase 404: a step that waits to be confirmed, or one that could not run by itself.
    const step = stepFrom(flow, current.statusId);
    if (step) {
      let target = step.kind === "move" ? step.to : null;
      if (step.kind === "approval") {
        const level = await flowLevel(tx, id, step.id);
        if (!level) {
          const problem = await askFlowApproval(tx, current, step, actor);
          if (problem) throw new ChangeError(problem);
          return;
        }
        if (level.status === "PENDING") throw new ChangeError(`This change waits for ${step.name}.`);
        target = level.status === "APPROVED" ? step.approved : step.rejected;
      }
      await takeStep(tx, current, target!, flow, actor, comment, run);
      await runFlow(tx, id, actor, run);
      return;
    }
    const target = nextStage(current.workflow.stages, current.stage);
    if (!target) throw new ChangeError("This change is already in its last stage.");
    if (current.stage === "cab" && current.cabStatus !== "APPROVED") throw new ChangeError("The CAB has not approved this change yet.");
    if (flow?.steps.length && (await tx.stageStatus.count({ where: { id: { in: flow.steps.map((s) => s.from) }, stage: current.stage } })) > 0) {
      throw new ChangeError(`In this workflow a change leaves ${CHANGE_STAGE_LABEL[current.stage]} by its status. Set the status instead.`);
    }
    if ((await openTaskCount(tx, owner(id), current.stage)) > 0) {
      throw new ChangeError(`Finish the ${CHANGE_STAGE_LABEL[current.stage]} tasks first.`);
    }
    const missing = await stageExitErrors(tx, "change", current, current.stage);
    if (missing) throw new ChangeError(`Fill in ${missing.join(", ")} before leaving ${CHANGE_STAGE_LABEL[current.stage]}.`);
    const waiting = await checkSignOffBeforeLeaving(tx, "CHANGE", id, actor.id);
    if (waiting) throw new ChangeError(waiting);
    // The stage's approval levels must all be approved (Phase 137).
    const held = await changeApprovalsHoldingStage(tx, id, current.stage);
    if (held) throw new ChangeError(held);
    const status = await enterStage(tx, current, target, actor, comment, flow);
    await settleChangeApprovals(tx, id, actor);
    await recordWork(tx, owner(id), actor, "change.stage", {
      changes: [{ field: "stage", label: "Stage", from: CHANGE_STAGE_LABEL[current.stage], to: CHANGE_STAGE_LABEL[target] }],
      detail: comment ?? undefined,
    });
    await enteredStage(tx, id, status, actor, comment);
    await runFlow(tx, id, actor, run);
  });
}

/** Sends the change back to an earlier stage (for example for more information). */
export async function sendBack(id: string, target: string, comment: string, actor: ChangeActor) {
  if (!comment.trim()) throw new ChangeError("Say why the change is going back.", { comment: ["Say why the change is going back."] });
  await db.$transaction(async (tx) => {
    const current = await tx.change.findUnique({ where: { id }, include: { workflow: true } });
    if (!current || current.isDeleted) throw new ChangeError("That change no longer exists.");
    if (current.completedAt) throw new ChangeError("This change is closed.");
    if (!earlierStages(current.workflow.stages, current.stage).includes(target)) throw new ChangeError("Choose an earlier stage.");
    const flow = parseFlow(current.workflow.flow);
    const status = await enterStage(tx, current, target, actor, comment, flow);
    // Phase 404: it rests on the stage's first status; the workflow's steps wait for someone to move it on.
    await leaveFlowApprovals(tx, id, { statusId: status.id, flow }, actor);
    // The stages it goes back over need signing off again; their approval levels keep their decisions.
    await clearSignOffsFrom(tx, "CHANGE", id, current.workflow.stages, target);
    await settleChangeApprovals(tx, id, actor);
    // Going back before CAB evaluation means a fresh CAB decision later.
    const stages = current.workflow.stages;
    if (stages.includes("cab") && stages.indexOf(target) < stages.indexOf("cab")) {
      await tx.cabRound.updateMany({ where: { changeId: id, isCurrent: true }, data: { isCurrent: false } });
      await tx.change.update({ where: { id }, data: { cabStatus: "NOT_REQUESTED" } });
    }
    await recordWork(tx, owner(id), actor, "change.sent_back", {
      changes: [{ field: "stage", label: "Stage", from: CHANGE_STAGE_LABEL[current.stage], to: CHANGE_STAGE_LABEL[target] }],
      detail: comment,
    });
    await enteredStage(tx, id, status, actor, comment);
  });
}

/** Cancels the change inside a transaction: the Cancel action, and a workflow step that ends in Cancelled. */
async function cancelNow(
  tx: Tx,
  current: { id: string; stage: string; statusId: string; closureCodeId: string | null; closureComments: string | null; downtimeStart: Date | null; downtimeEnd: Date | null },
  comment: string,
  actor: ChangeActor,
  closure?: ChangeClosure,
) {
  const status = await statusFor(tx, "close.cancelled");
  const close = await closureUpdate(tx, current, closure);
  await moveGuarded(tx, current, { stage: "close", statusId: status.id, statusComment: comment, completedAt: new Date(), ...close.data });
  if (current.downtimeStart || current.downtimeEnd) await notifyCiOwners(tx, current.id, false, actor);
  await tx.cabRound.updateMany({ where: { changeId: current.id, isCurrent: true, status: "PENDING" }, data: { isCurrent: false } });
  await leaveFlowApprovals(tx, current.id, null, actor);
  await settleChangeApprovals(tx, current.id, actor);
  await recordWork(tx, owner(current.id), actor, "change.cancelled", { detail: comment, ...(close.changes.length ? { changes: close.changes } : {}) });
  await enteredStatus(tx, current.id, status, actor, comment);
}

export async function cancelChange(id: string, comment: string, actor: ChangeActor, closure?: ChangeClosure) {
  if (!comment.trim()) throw new ChangeError("Say why the change is cancelled.", { comment: ["Say why the change is cancelled."] });
  await db.$transaction(async (tx) => {
    const current = await tx.change.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ChangeError("That change no longer exists.");
    if (current.completedAt) throw new ChangeError("This change is already closed.");
    await cancelNow(tx, current, comment, actor, closure);
  });
}

/** Signs off the change's current stage (Setup > Change roles: Approve). */
export async function approveChangeStage(id: string, comment: string | null, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const current = await tx.change.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ChangeError("That change no longer exists.");
    if (current.completedAt) throw new ChangeError("This change is closed.");
    if (!actor.id) throw new ChangeError("Only a person can sign off a stage.");
    const done = await approveStage(tx, "CHANGE", id, actor.id, comment).catch(roleFail);
    if (!done) throw new ChangeError("This stage is already signed off.");
    await recordWork(tx, owner(id), actor, "change.stage_approved", { detail: `${CHANGE_STAGE_LABEL[current.stage]}${comment?.trim() ? `: ${comment.trim()}` : ""}` });
    await notifyApprovalAction(tx, id, `signed off the ${CHANGE_STAGE_LABEL[current.stage]} stage`, comment?.trim() || null, actor);
  });
}

// CAB votes ------------------------------------------------------------------------------

/** Records a CAB member's decision and settles the round when the rule allows. */
export async function castVote(voteId: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: ChangeActor) {
  if (decision === "REJECTED" && !comment?.trim()) throw new ChangeError("Say why you reject the change.", { comment: ["Say why you reject the change."] });
  return db.$transaction(async (tx) => {
    const vote = await tx.cabVote.findUnique({ where: { id: voteId }, include: { round: { include: { change: { include: { workflow: { select: { flow: true } } } } } } } });
    const acting = vote ? await actingFor(tx, vote.approverId, actor.id) : null;
    if (!vote || !acting) throw new ChangeError("That decision is not yours to make.");
    const { round } = vote;
    if (!round.isCurrent || round.status !== "PENDING" || round.change.isDeleted || round.change.stage !== "cab") {
      throw new ChangeError("This CAB evaluation is already closed.");
    }
    const n = await tx.cabVote.updateMany({ where: { id: voteId, decision: "PENDING" }, data: { decision, comment: comment || null, decidedAt: new Date() } });
    if (n.count !== 1) throw new ChangeError("You have already decided on this change.");
    const detail = [acting.onBehalfOf ? `On behalf of ${acting.onBehalfOf}.` : null, comment].filter(Boolean).join(" ") || undefined;
    await recordWork(tx, owner(round.changeId), actor, decision === "APPROVED" ? "cab.approved_vote" : "cab.rejected_vote", { detail });
    await notifyApprovalAction(tx, round.changeId, decision === "APPROVED" ? "approved the change in CAB evaluation" : "rejected the change in CAB evaluation", comment?.trim() || null, actor);

    const votes = await tx.cabVote.findMany({ where: { roundId: round.id } });
    const outcome =
      round.rule === "ANY"
        ? decision
        : votes.some((v) => v.decision === "REJECTED")
          ? "REJECTED"
          : votes.every((v) => v.decision === "APPROVED")
            ? "APPROVED"
            : null;
    if (!outcome) return { settled: false };
    await tx.cabRound.update({ where: { id: round.id }, data: { status: outcome, decidedAt: new Date() } });
    const status = await statusFor(tx, outcome === "APPROVED" ? "cab.approved" : "cab.rejected", parseFlow(round.change.workflow.flow));
    await tx.change.update({ where: { id: round.changeId }, data: { cabStatus: outcome, statusId: status.id } });
    await recordWork(tx, owner(round.changeId), actor, outcome === "APPROVED" ? "cab.approved" : "cab.rejected");
    await enteredStatus(tx, round.changeId, status, actor, comment);
    // Phase 404: the workflow's step for the outcome (such as on to Implementation), when it has one.
    await runFlow(tx, round.changeId, actor, { strict: false });
    return { settled: true, outcome };
  });
}

// Links -------------------------------------------------------------------------------------

async function attachRequest(tx: Tx, change: { id: string }, requestId: string, relation: "INITIATED" | "CAUSED", actor: ChangeActor) {
  const request = await tx.request.findUnique({ where: { id: requestId }, select: { id: true, number: true, isDeleted: true } });
  if (!request || request.isDeleted) throw new ChangeError("That request no longer exists.");
  await tx.changeRequestLink.upsert({
    where: { changeId_requestId: { changeId: change.id, requestId } },
    update: { relation },
    create: { changeId: change.id, requestId, relation },
  });
  const c = await tx.change.findUniqueOrThrow({ where: { id: change.id }, select: { number: true } });
  await recordWork(tx, owner(change.id), actor, "change.request_linked", { request: request.number });
  await notifyChangeOwner(tx, change.id, `request ${await requestRef(request.number, tx)}`, actor);
  await notifyRequestRequester(tx, change.id, request.id, true, actor);
  await recordHistory(tx, request.id, actor, "change.linked", { title: await changeRef(c.number) });
}

/** Callers check the user can edit the change and see the request. */
export async function linkRequest(changeId: string, requestId: string, relation: "INITIATED" | "CAUSED", actor: ChangeActor) {
  await db.$transaction((tx) => attachRequest(tx, { id: changeId }, requestId, relation, actor));
}

export async function unlinkRequest(changeId: string, requestId: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const link = await tx.changeRequestLink.findUnique({ where: { changeId_requestId: { changeId, requestId } }, include: { request: { select: { number: true } }, change: { select: { number: true } } } });
    if (!link) throw new ChangeError("That request is not linked.");
    await tx.changeRequestLink.delete({ where: { changeId_requestId: { changeId, requestId } } });
    await recordWork(tx, owner(changeId), actor, "change.request_unlinked", { request: link.request.number });
    await recordHistory(tx, requestId, actor, "change.unlinked", { title: await changeRef(link.change.number) });
    await notifyChangeOwner(tx, changeId, `request ${await requestRef(link.request.number, tx)}`, actor, "change.unlinked.owner");
    await notifyRequestRequester(tx, changeId, requestId, false, actor);
  });
}

export async function linkProblem(changeId: string, problemId: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const problem = await tx.problem.findUnique({ where: { id: problemId }, select: { number: true, isDeleted: true } });
    if (!problem || problem.isDeleted) throw new ChangeError("That problem no longer exists.");
    await tx.changeProblemLink.upsert({ where: { changeId_problemId: { changeId, problemId } }, update: {}, create: { changeId, problemId } });
    const c = await tx.change.findUniqueOrThrow({ where: { id: changeId }, select: { number: true } });
    await recordWork(tx, owner(changeId), actor, "change.problem_linked", { detail: `${(await getSetting("itsm", tx)).problemPrefix}${problem.number}` });
    await notifyChangeOwner(tx, changeId, `problem ${(await getSetting("itsm", tx)).problemPrefix}${problem.number}`, actor);
    await recordWork(tx, { kind: "problem", id: problemId }, actor, "problem.change_linked", { detail: await changeRef(c.number) });
  });
}

export async function unlinkProblem(changeId: string, problemId: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const n = await tx.changeProblemLink.deleteMany({ where: { changeId, problemId } });
    if (!n.count) throw new ChangeError("That problem is not linked.");
    const problem = await tx.problem.findUnique({ where: { id: problemId }, select: { number: true } });
    if (problem) await notifyChangeOwner(tx, changeId, `problem ${(await getSetting("itsm", tx)).problemPrefix}${problem.number}`, actor, "change.unlinked.owner");
    await recordWork(tx, owner(changeId), actor, "change.problem_unlinked");
    await recordWork(tx, { kind: "problem", id: problemId }, actor, "problem.change_unlinked");
  });
}

// Trash -------------------------------------------------------------------------------------

export async function trashChange(id: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    // CAB votes on a trashed change are hidden (and refused) until it is restored.
    await tx.change.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
    await recordWork(tx, owner(id), actor, "change.trashed");
  });
}

export async function restoreChange(id: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    await tx.change.update({ where: { id }, data: { isDeleted: false, deletedAt: null } });
    await recordWork(tx, owner(id), actor, "change.restored");
  });
}

/** The project's owner hears that a change was associated with (or detached from) their project. */
export async function notifyProjectOwner(projectId: string, changeId: string, linked: boolean, actor: ChangeActor) {
  const [p, c, ops] = await Promise.all([
    db.project.findUnique({ where: { id: projectId }, select: { id: true, number: true, title: true, owner: { select: { id: true, email: true, isActive: true } } } }),
    db.change.findUnique({ where: { id: changeId }, select: { number: true, title: true } }),
    getSetting("operations"),
  ]);
  if (!p || !c || !p.owner?.isActive || p.owner.id === actor.id) return;
  await notifyEvent(
    db,
    linked ? "change.project.linked.owner" : "change.project.unlinked.owner",
    { "project.ref": `${ops.projectPrefix}${p.number}`, "project.title": p.title, "change.ref": await changeRef(c.number), "change.title": c.title, "actor.name": actor.name },
    [p.owner.email],
    { entityType: "Project", entityId: projectId, link: { label: "Open the project", url: `${appUrl()}/projects/${p.id}` } },
  );
}
