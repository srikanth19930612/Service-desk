// Release service: create, edit, stage moves, change links. Releases use the shared
// stage-status table (module RELEASE) and go through every release stage in order.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { lockRecord, pickUpRefusal } from "@/lib/pick-up";
import { collidingLines, collisionMessage } from "@/lib/edit-collisions";
import { applyRecordFields } from "@/lib/record-fields";
import { syncAssets } from "@/lib/assets/links";
import { syncCis } from "@/lib/cmdb/links";
import type { InvolvedWithin } from "@/lib/involved";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { decisionButtons, notifySignOffNeeded, waitingDecisions } from "@/lib/decision-buttons";
import { diffFields } from "@/lib/requests/history";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { openTaskCount, recordWork, type WorkActor } from "@/lib/work/items";
import { RELEASE_ROLES, RELEASE_STAGE_KEYS, RELEASE_STAGE_LABEL } from "./stages";
import { releaseTemplateDefaults, releaseTemplateTasks } from "./templates";
import { EMPTY_SCHEDULE, hasStageSchedule, scheduleChanges, scheduleProblems, type ScheduledStage, type StageSchedule } from "./stage-schedule";
import { approvalsHoldingStage, settleReleaseApprovals } from "./approvals";
import { stageExitErrors } from "@/lib/closure-rules";
import { approveStage, checkRoleFilters, checkSignOffBeforeLeaving, clearSignOffsFrom, holdersOfKeys, StageRoleError, syncRoleHolders } from "@/lib/stage-roles";

/** A role problem as the form shows it. */
function roleFail(err: unknown): never {
  if (err instanceof StageRoleError) throw new ReleaseError(err.message, err.fieldErrors);
  throw err;
}

type Tx = Prisma.TransactionClient;
export type ReleaseActor = WorkActor & { name: string };

export class ReleaseError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const optId = z.string().min(1).nullish();
const optText = (max: number) => z.string().max(max).nullish();

export const ReleaseSchema = z.object({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  description: optText(50_000),
  priorityId: optId,
  riskId: optId,
  siteId: optId,
  groupId: optId,
  typeId: optId,
  impactId: optId,
  urgencyId: optId,
  categoryId: optId,
  subCategoryId: optId,
  itemId: optId,
  reasonId: optId,
  servicesAffected: optText(2000),
  requesterId: optId,
  managerId: optId,
  engineerId: optId,
  reviewerId: optId,
  uatOwnerId: optId,
  devHeadId: optId,
  qaManagerId: optId,
  impactDetails: optText(20_000),
  rolloutPlan: optText(20_000),
  backoutPlan: optText(20_000),
  checklist: optText(20_000),
  scheduledStart: z.coerce.date().nullish(),
  scheduledEnd: z.coerce.date().nullish(),
  /** Phase 205: the Review stage's Next review on. */
  nextReviewAt: z.coerce.date().nullish(),
  closureCodeId: optId,
  closureComments: optText(5000),
  /** Assets involved: replaces the linked set when given. */
  assetIds: z.array(z.string().min(1)).max(100).optional(),
  /** CIs involved: replaces the linked set when given. */
  ciIds: z.array(z.string().min(1)).max(100).optional(),
});
export type ReleaseInput = z.input<typeof ReleaseSchema>;
type ReleaseData = z.infer<typeof ReleaseSchema>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  title: { label: "Title" },
  description: { label: "Description" },
  priorityId: { label: "Priority", ref: "priority" },
  riskId: { label: "Risk", ref: "changeRisk" },
  siteId: { label: "Site", ref: "site" },
  groupId: { label: "Group", ref: "technicianGroup" },
  typeId: { label: "Release type", ref: "releaseType" },
  impactId: { label: "Impact", ref: "impact" },
  urgencyId: { label: "Urgency", ref: "urgency" },
  categoryId: { label: "Category", ref: "category" },
  subCategoryId: { label: "Sub category", ref: "subCategory" },
  itemId: { label: "Item", ref: "item" },
  reasonId: { label: "Reason for change", ref: "changeReason" },
  servicesAffected: { label: "Services affected" },
  ...Object.fromEntries(RELEASE_ROLES.map((r) => [r.field, { label: r.label, ref: "user" }])),
  impactDetails: { label: "Impact details" },
  rolloutPlan: { label: "Rollout plan" },
  backoutPlan: { label: "Backout plan" },
  checklist: { label: "Checklist" },
  scheduledStart: { label: "Scheduled start" },
  scheduledEnd: { label: "Scheduled end" },
  nextReviewAt: { label: "Next review on" },
  closureCodeId: { label: "Closure code", ref: "releaseClosureCode" },
  closureComments: { label: "Closure comments" },
};

const owner = (id: string) => ({ kind: "release" as const, id });

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new ReleaseError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

function checkDates(d: Partial<ReleaseData>) {
  if (d.scheduledStart && d.scheduledEnd && d.scheduledEnd <= d.scheduledStart) {
    throw new ReleaseError("The end must be after the start.", { scheduledEnd: ["The end must be after the start."] });
  }
}

async function statusFor(tx: Tx, systemKey: string) {
  const s = await tx.stageStatus.findUnique({ where: { module_systemKey: { module: "RELEASE", systemKey } } });
  if (!s) throw new ReleaseError(`The "${systemKey}" release status is missing. Ask an administrator to restore it.`);
  return s;
}

/** The status's roles hear of it; returns who that mail gave Sign off (Phase 350). */
async function notify(tx: Tx, releaseId: string, status: { name: string; notifyRoles: string[] }, actor: ReleaseActor, comment?: string | null): Promise<Set<string>> {
  if (!status.notifyRoles.length) return new Set();
  const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId } });
  const ids = new Set(
    RELEASE_ROLES.filter((r) => status.notifyRoles.includes(r.key))
      .map((r) => (release as Record<string, unknown>)[r.field] as string | null)
      .filter((v): v is string => Boolean(v)),
  );
  // Custom roles (Setup > Release roles) by their keys.
  for (const id of await holdersOfKeys("RELEASE", releaseId, status.notifyRoles, tx)) ids.add(id);
  if (actor.id) ids.delete(actor.id);
  if (!ids.size) return new Set();
  const users = await tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { id: true, email: true, userType: true } });
  const ref = `${(await getSetting("itsm", tx)).releasePrefix}${release.number}`;
  const url = `${appUrl()}/releases/${release.number}`;
  const values = { "release.ref": ref, "release.title": release.title, "release.status": status.name, "release.comment": comment ? `Comment: ${comment}` : "", "actor.name": actor.name };
  return sendSplit(tx, release, users, "release.status.roles", values, (tech) => (tech ? { label: "Open the release", url } : null));
}

/**
 * Phase 349: one event's mail to these people, technicians and others apart (only technicians open the
 * release page, so only they get its link), and each of those split by what waits on them: those the
 * release's stage sign-off waits on get the Sign off button. Returns who was sent it (Phase 350).
 */
async function sendSplit(
  tx: Tx,
  release: { id: string; number: number },
  users: { id: string; email: string; userType: string }[],
  event: string,
  values: Record<string, string | null | undefined>,
  link: (tech: boolean) => { label: string; url: string } | null,
) {
  const askedToSignOff = new Set<string>();
  const waiting = await waitingDecisions(tx, "RELEASE", release.id, users.map((u) => u.id));
  for (const tech of [true, false]) {
    for (const what of [null, "vote", "signoff"] as const) {
      const to = users.filter((u) => (u.userType === "TECHNICIAN") === tech && (waiting.get(u.id) ?? null) === what);
      if (!to.length) continue;
      const sent = await notifyEvent(tx, event, values, to.map((u) => u.email), { entityType: "Release", entityId: release.id, link: link(tech), buttons: what ? decisionButtons("release", release.number, what) : null });
      if (sent && what === "signoff") to.forEach((u) => askedToSignOff.add(u.id));
    }
  }
  return askedToSignOff;
}

/**
 * Tells these people about the release (each once, never the person acting). Technicians get
 * the release's link; others (who cannot open it) get none.
 */
async function tellPeople(tx: Tx, releaseId: string, userIds: (string | null | undefined)[], event: string, values: Record<string, string | null | undefined>, actor: ReleaseActor, ask = false): Promise<Set<string>> {
  const ids = new Set(userIds.filter((x): x is string => Boolean(x)));
  if (actor.id) ids.delete(actor.id);
  if (!ids.size) return new Set();
  const [release, users, itsm] = await Promise.all([
    tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { id: true, number: true, title: true } }),
    tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { id: true, email: true, userType: true } }),
    getSetting("itsm", tx),
  ]);
  const all = { "release.ref": `${itsm.releasePrefix}${release.number}`, "release.title": release.title, "actor.name": actor.name, ...values };
  // Phase 349: a mail saying they were given a role brings them the release: Sign off when it waits on them.
  if (ask) return sendSplit(tx, release, users, event, all, (tech) => (tech ? { label: "Open the release", url: `${appUrl()}/releases/${release.number}` } : null));
  for (const tech of [true, false]) {
    const to = users.filter((u) => (u.userType === "TECHNICIAN") === tech).map((u) => u.email);
    if (!to.length) continue;
    await notifyEvent(tx, event, all, to, { entityType: "Release", entityId: releaseId, link: tech ? { label: "Open the release", url: `${appUrl()}/releases/${release.number}` } : null });
  }
  return new Set();
}

/** The three roles with rules of their own; the others share "Other release role given". */
const ASSIGN_EVENTS: Record<string, string> = { requester: "release.assigned.requester", engineer: "release.assigned.engineer", manager: "release.assigned.manager" };

/** People given or taken out of release roles (built-in fields and custom roles) hear about it. Returns who was given Sign off. */
async function notifyRoleChanges(
  tx: Tx,
  releaseId: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  custom: { gained: { userId: string; label: string }[]; lost: { userId: string; label: string }[] } | null,
  actor: ReleaseActor,
) {
  const asked = new Set<string>();
  const others = new Map<string, string[]>();
  const lost = new Map<string, string[]>();
  for (const r of RELEASE_ROLES) {
    const was = (before?.[r.field] as string | null | undefined) ?? null;
    const now = (after[r.field] as string | null | undefined) ?? null;
    if (now && now !== was) {
      if (ASSIGN_EVENTS[r.key]) (await tellPeople(tx, releaseId, [now], ASSIGN_EVENTS[r.key], {}, actor, true)).forEach((id) => asked.add(id));
      else others.set(now, [...(others.get(now) ?? []), r.label]);
    }
    if (before && was && was !== now) lost.set(was, [...(lost.get(was) ?? []), r.label]);
  }
  for (const g of custom?.gained ?? []) others.set(g.userId, [...(others.get(g.userId) ?? []), g.label]);
  for (const l of custom?.lost ?? []) lost.set(l.userId, [...(lost.get(l.userId) ?? []), l.label]);
  for (const [userId, labels] of others) (await tellPeople(tx, releaseId, [userId], "release.role.assigned", { "release.roles": labels.join(", ") }, actor, true)).forEach((id) => asked.add(id));
  for (const [userId, labels] of lost) await tellPeople(tx, releaseId, [userId], "release.role.removed", { "release.roles": labels.join(", ") }, actor);
  return asked;
}

/**
 * A record linked to or detached from the release: the release engineer hears, with the
 * record's own person (the request's or problem's technician, the change owner).
 */
export async function notifyReleaseLink(tx: Tx, releaseId: string, kind: "request" | "problem" | "change" | "project" | "milestone", linked: boolean, what: string, recordPerson: string | null, actor: ReleaseActor) {
  const r = await tx.release.findUnique({ where: { id: releaseId }, select: { engineerId: true } });
  if (!r) return;
  await tellPeople(tx, releaseId, [r.engineerId, recordPerson], `release.${kind}.${linked ? "linked" : "unlinked"}`, { "link.what": what }, actor);
}

/**
 * The release has moved on from Planning (signed off where a sign-off is needed): its plan, the
 * downtimes planned in its changes included, is approved. Each such change's owner is told.
 */
async function notifyDowntimesApproved(tx: Tx, releaseId: string, actor: ReleaseActor) {
  const links = await tx.releaseChangeLink.findMany({
    where: { releaseId, change: { isDeleted: false, downtimeStart: { not: null } } },
    select: { change: { select: { number: true, title: true, ownerId: true, downtimeStart: true, downtimeEnd: true } } },
  });
  if (!links.length) return;
  const itsm = await getSetting("itsm", tx);
  for (const { change } of links) {
    const window = `${formatDateTime(change.downtimeStart)}${change.downtimeEnd ? ` – ${formatDateTime(change.downtimeEnd)}` : ""}`;
    await tellPeople(tx, releaseId, [change.ownerId], "release.change.downtime_approved", { "change.ref": `${itsm.changePrefix}${change.number}`, "change.title": change.title, "change.downtime": window }, actor);
  }
}

/** Deployment started or completed: the release engineer and the owners of the release's changes. */
async function notifyDeployment(tx: Tx, releaseId: string, completed: boolean, actor: ReleaseActor) {
  const r = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { engineerId: true, changes: { select: { change: { select: { ownerId: true, isDeleted: true } } } } } });
  const owners = r.changes.filter((c) => !c.change.isDeleted).map((c) => c.change.ownerId);
  await tellPeople(tx, releaseId, [r.engineerId, ...owners], completed ? "release.deployment.completed" : "release.deployment.started", {}, actor);
}

/** Holders of the release roles picked on "Release updated" (built-in and custom), as they are now. */
async function pickedReleaseRoleHolders(tx: Tx, releaseId: string) {
  const row = await tx.notificationTemplate.findUnique({ where: { event: "release.edited.picked" }, select: { recipients: true } });
  const keys = Array.isArray(row?.recipients) ? row.recipients.filter((x): x is string => typeof x === "string") : [];
  if (!keys.length) return [];
  const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId } });
  const ids = RELEASE_ROLES.filter((r) => keys.includes(r.key)).map((r) => (release as Record<string, unknown>)[r.field] as string | null);
  return [...ids, ...(await holdersOfKeys("RELEASE", releaseId, keys, tx))];
}

export async function createRelease(input: ReleaseInput, actor: ReleaseActor, options: { fromChangeId?: string; templateId?: string; custom?: Record<string, unknown>; roles?: Record<string, string | null> } = {}) {
  const template = options.templateId ? await db.releaseTemplate.findFirst({ where: { id: options.templateId, isActive: true } }) : null;
  if (options.templateId && !template) throw new ReleaseError("That release template is no longer available.");
  // Template values fill what the form left empty (the plans are not on the New release form).
  const filled: Record<string, unknown> = { ...input };
  for (const [k, v] of Object.entries(template ? releaseTemplateDefaults(template.defaults) : {})) if (filled[k] === undefined || filled[k] === null || filled[k] === "") filled[k] = v;
  const { assetIds, ciIds, ...data } = parse(ReleaseSchema, filled);
  checkDates(data);
  const cf = await applyRecordFields(db, "RELEASE", options.custom, {});
  if (cf?.errors) throw new ReleaseError("Check the highlighted fields.", cf.errors);
  return db.$transaction(async (tx) => {
    await checkRoleFilters(tx, "RELEASE", RELEASE_ROLES.map((r) => ({ key: r.key, field: r.field, userId: (data as unknown as Record<string, string | null | undefined>)[r.field] }))).catch(roleFail);
    const status = await statusFor(tx, "submission.default");
    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('release_number_seq')`;
    const release = await tx.release.create({
      data: { ...data, customFields: cf?.values ?? {}, number: Number(nextval), templateId: template?.id ?? null, stage: "submission", statusId: status.id, requesterId: data.requesterId ?? actor.id, createdById: actor.id },
    });
    await recordWork(tx, owner(release.id), actor, "release.created", template ? { detail: `From template "${template.name}".` } : undefined);
    const roleSync = options.roles ? await syncRoleHolders(tx, "RELEASE", release.id, options.roles).catch(roleFail) : null;
    if (assetIds?.length) await syncAssets(tx, "release", release.id, assetIds);
    if (ciIds?.length) await syncCis(tx, "release", release.id, ciIds);
    const tasks = template ? releaseTemplateTasks(template.tasks) : [];
    if (tasks.length) {
      // Staged tasks gate leaving their stage, like tasks added by hand.
      await tx.workTask.createMany({ data: tasks.map((t, i) => ({ releaseId: release.id, stage: t.stage, title: t.title, sortOrder: i, createdById: actor.id })) });
      await recordWork(tx, owner(release.id), actor, "task.created", { title: `${tasks.length} task(s) from the template` });
    }
    if (options.fromChangeId) await attachChange(tx, release.id, options.fromChangeId, actor);
    const asked = await notify(tx, release.id, status, actor);
    (await notifyRoleChanges(tx, release.id, null, release as unknown as Record<string, unknown>, roleSync, actor)).forEach((id) => asked.add(id));
    // Phase 350: the first stage's approvers that neither mail gave Sign off.
    await notifySignOffNeeded(tx, "RELEASE", release.id, actor, asked);
    return release;
  });
}

export async function updateRelease(
  id: string,
  patch: Partial<ReleaseInput>,
  actor: ReleaseActor,
  options: {
    custom?: Record<string, unknown>;
    roles?: Record<string, string | null>;
    /** Phase 274: the newest history entry the edit page had seen; a save replacing changes made after it is refused. */
    unseenSince?: Date;
    /** The zone the refusal's times are written in. */
    zone?: string;
    /** Phase 278: what the edit form's involved assets and CIs could show; links outside it stay. */
    involvedWithin?: InvolvedWithin;
    /** Phase 306: Pick up, which makes the person the release engineer only while no one else is. */
    pickUp?: boolean;
  } = {},
) {
  const { assetIds, ciIds, ...data } = parse(ReleaseSchema.partial(), patch) as Partial<ReleaseData>;
  return db.$transaction(async (tx) => {
    // Phase 398: locked before it is read, for every save (Pick up's check included).
    await lockRecord(tx, "Release", id);
    const current = await tx.release.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ReleaseError("That release no longer exists.");
    if (current.completedAt) throw new ReleaseError("This release is closed and can no longer be edited.");
    const held = options.pickUp ? await pickUpRefusal(tx, current.engineerId, actor.id) : null;
    if (held) throw new ReleaseError(held);
    checkDates({ ...current, ...data });
    // Someone newly given a built-in role must meet its criteria.
    await checkRoleFilters(
      tx,
      "RELEASE",
      RELEASE_ROLES.filter((r) => r.field in data && (data as Record<string, unknown>)[r.field] !== (current as Record<string, unknown>)[r.field]).map((r) => ({ key: r.key, field: r.field, userId: (data as unknown as Record<string, string | null | undefined>)[r.field] })),
    ).catch(roleFail);
    const changes = await diffFields(tx, TRACKED, current, data);
    const cf = await applyRecordFields(tx, "RELEASE", options.custom, current.customFields);
    if (cf?.errors) throw new ReleaseError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    if (assetIds) {
      const c = await syncAssets(tx, "release", id, assetIds, options.involvedWithin?.assets);
      if (c) changes.push(c);
    }
    if (ciIds) {
      const c = await syncCis(tx, "release", id, ciIds, options.involvedWithin?.cis);
      if (c) changes.push(c);
    }
    const roleSync = options.roles ? await syncRoleHolders(tx, "RELEASE", id, options.roles).catch(roleFail) : null;
    if (roleSync) changes.push(...roleSync.changes);
    // Phase 274: what the page sent replacing a change made after the page was drawn is refused
    // (the links and roles synced above go back with the transaction).
    if (options.unseenSince) {
      const lines = await collidingLines(tx, "Release", id, options.unseenSince, changes, options.zone);
      if (lines) throw new ReleaseError(collisionMessage("release"), { overwrite: lines });
    }
    if (!changes.length) return current;
    const release = await tx.release.update({ where: { id }, data: { ...data, ...(cf?.changes.length ? { customFields: cf.values } : {}) } as Prisma.ReleaseUncheckedUpdateInput });
    await recordWork(tx, owner(id), actor, "release.updated", { changes });
    await notifyRoleChanges(tx, id, current as unknown as Record<string, unknown>, release as unknown as Record<string, unknown>, roleSync, actor);
    // "Release updated": the roles picked on the rule hear of edits by a person.
    if (actor.type !== "system") {
      const lines = changes.map((c) => `${c.label}: ${c.from ?? "empty"} -> ${c.to ?? "empty"}`).join("\n");
      await tellPeople(tx, id, await pickedReleaseRoleHolders(tx, id), "release.edited.picked", { "release.changes": lines }, actor);
    }
    return release;
  });
}

export async function saveReleaseStageNote(id: string, stage: string, text: string, actor: ReleaseActor) {
  if (!RELEASE_STAGE_KEYS.includes(stage)) throw new ReleaseError("Unknown stage.");
  await db.$transaction(async (tx) => {
    // Phase 398: the notes are rewritten whole, so another stage's note saved at once must be read first.
    await lockRecord(tx, "Release", id);
    const current = await tx.release.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ReleaseError("That release no longer exists.");
    const notes = { ...((current.stageNotes as Record<string, string> | null) ?? {}), [stage]: text.slice(0, 20_000) };
    await tx.release.update({ where: { id }, data: { stageNotes: notes } });
    await recordWork(tx, owner(id), actor, "release.stage_note", { detail: RELEASE_STAGE_LABEL[stage] });
  });
}

/** Phase 202: the release's stage schedules, by stage (Development to Review; stages not set yet are left out). */
export async function releaseStageSchedules(releaseId: string): Promise<Partial<Record<ScheduledStage, StageSchedule>>> {
  const rows = await db.releaseStageSchedule.findMany({ where: { releaseId } });
  return Object.fromEntries(
    rows.filter((r) => hasStageSchedule(r.stage)).map((r) => [r.stage, { scheduledStart: r.scheduledStart, scheduledEnd: r.scheduledEnd, actualStart: r.actualStart, actualEnd: r.actualEnd }]),
  );
}

/** Phase 202: sets one stage's schedule (all four dates as given; empty clears), with the history. */
export async function saveReleaseStageSchedule(id: string, stage: string, input: StageSchedule, actor: ReleaseActor) {
  if (!hasStageSchedule(stage)) throw new ReleaseError("That stage has no schedule of its own.");
  const problems = scheduleProblems(input);
  if (problems) throw new ReleaseError("Check the highlighted fields.", problems);
  await db.$transaction(async (tx) => {
    await loadOpen(tx, id);
    const row = await tx.releaseStageSchedule.findUnique({ where: { releaseId_stage: { releaseId: id, stage } } });
    const before: StageSchedule = row ? { scheduledStart: row.scheduledStart, scheduledEnd: row.scheduledEnd, actualStart: row.actualStart, actualEnd: row.actualEnd } : EMPTY_SCHEDULE;
    const changes = scheduleChanges(stage, before, input);
    if (!changes.length) return;
    await tx.releaseStageSchedule.upsert({ where: { releaseId_stage: { releaseId: id, stage } }, create: { releaseId: id, stage, ...input }, update: input });
    await recordWork(tx, owner(id), actor, "release.stage_schedule", { changes, detail: RELEASE_STAGE_LABEL[stage] });
  });
}

async function moveGuarded(tx: Tx, current: { id: string; stage: string; statusId: string }, data: Prisma.ReleaseUncheckedUpdateManyInput) {
  const n = await tx.release.updateMany({ where: { id: current.id, stage: current.stage, statusId: current.statusId }, data });
  if (n.count !== 1) throw new ReleaseError("Someone else just updated this release. Reload and try again.");
}

async function loadOpen(tx: Tx, id: string) {
  const current = await tx.release.findUnique({ where: { id } });
  if (!current || current.isDeleted) throw new ReleaseError("That release no longer exists.");
  if (current.completedAt) throw new ReleaseError("This release is closed.");
  return current;
}

/** A closure code and closing comments given with a close (the list's Close): each left out stays as it is. */
export type ReleaseClosure = { closureCodeId?: string | null; closureComments?: string | null };

/**
 * The closure fields to write with a status move, and their history lines. A closure code must
 * be active, unless it is the one the release already has.
 */
async function closureUpdate(tx: Tx, current: { closureCodeId: string | null; closureComments: string | null }, closure: ReleaseClosure | undefined) {
  const data: { closureCodeId?: string | null; closureComments?: string | null } = {};
  const changes: { field: string; label: string; from: string | null; to: string | null }[] = [];
  if (!closure) return { data, changes, codeId: current.closureCodeId };
  if (closure.closureCodeId !== undefined && closure.closureCodeId !== current.closureCodeId) {
    const [code, old] = await Promise.all([
      closure.closureCodeId ? tx.releaseClosureCode.findUnique({ where: { id: closure.closureCodeId } }) : null,
      current.closureCodeId ? tx.releaseClosureCode.findUnique({ where: { id: current.closureCodeId } }) : null,
    ]);
    if (closure.closureCodeId && !code?.isActive) throw new ReleaseError("Choose an active closure code.", { closureCodeId: ["Choose an active closure code."] });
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

export async function setReleaseStatus(id: string, statusId: string, comment: string | null, actor: ReleaseActor, closure?: ReleaseClosure) {
  await db.$transaction(async (tx) => {
    const current = await loadOpen(tx, id);
    // Phase 296: the status the release already has is no change, even when it is switched off since
    // or set by the system (the stage form lists it as the current one).
    if (statusId === current.statusId) return;
    const status = await tx.stageStatus.findUnique({ where: { id: statusId } });
    if (!status || status.module !== "RELEASE" || status.stage !== current.stage || !status.isActive || status.isSystem) {
      throw new ReleaseError("That status is not available in this stage.");
    }
    if (status.id === current.statusId) return;
    const finishing = status.systemKey === "closure.completed" || status.systemKey === "closure.cancelled";
    // Written in the same move as the status, so a refused close leaves them as they were.
    const close = await closureUpdate(tx, current, closure);
    if (status.systemKey === "closure.completed" && (await openTaskCount(tx, owner(id))) > 0) {
      throw new ReleaseError("Complete or cancel every task before completing the release.");
    }
    if (status.systemKey === "closure.completed" && !close.codeId && (await getSetting("itsm", tx)).releaseRequireClosureCode) {
      throw new ReleaseError("Set a closure code (Edit) before completing the release.");
    }
    if (status.systemKey === "closure.completed") {
      const missing = await stageExitErrors(tx, "release", current, current.stage);
      if (missing) throw new ReleaseError(`Fill in ${missing.join(", ")} before completing the release.`);
    }
    await moveGuarded(tx, current, { statusId: status.id, statusComment: comment, completedAt: finishing ? new Date() : null, ...close.data });
    const from = await tx.stageStatus.findUniqueOrThrow({ where: { id: current.statusId } });
    await recordWork(tx, owner(id), actor, "release.status", {
      changes: [{ field: "statusId", label: "Status", from: from.name, to: status.name }, ...close.changes],
      detail: comment ?? undefined,
    });
    await notify(tx, id, status, actor, comment);
  });
}

export async function advanceRelease(id: string, comment: string | null, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const current = await loadOpen(tx, id);
    const i = RELEASE_STAGE_KEYS.indexOf(current.stage);
    const target = RELEASE_STAGE_KEYS[i + 1];
    if (!target) throw new ReleaseError("This release is already in its last stage.");
    if ((await openTaskCount(tx, owner(id), current.stage)) > 0) throw new ReleaseError(`Finish the ${RELEASE_STAGE_LABEL[current.stage]} tasks first.`);
    const missing = await stageExitErrors(tx, "release", current, current.stage);
    if (missing) throw new ReleaseError(`Fill in ${missing.join(", ")} before leaving ${RELEASE_STAGE_LABEL[current.stage]}.`);
    const waiting = await checkSignOffBeforeLeaving(tx, "RELEASE", id, actor.id);
    if (waiting) throw new ReleaseError(waiting);
    // The stage's approval levels must all be approved (Phase 134).
    const held = await approvalsHoldingStage(tx, id, current.stage);
    if (held) throw new ReleaseError(held);
    const status = await statusFor(tx, `${target}.default`);
    await moveGuarded(tx, current, { stage: target, statusId: status.id, statusComment: comment });
    await settleReleaseApprovals(tx, id, actor);
    if (current.stage === "planning") await notifyDowntimesApproved(tx, id, actor);
    if (target === "deployment") await notifyDeployment(tx, id, false, actor);
    if (current.stage === "deployment") await notifyDeployment(tx, id, true, actor);
    await recordWork(tx, owner(id), actor, "release.stage", {
      changes: [{ field: "stage", label: "Stage", from: RELEASE_STAGE_LABEL[current.stage], to: RELEASE_STAGE_LABEL[target] }],
      detail: comment ?? undefined,
    });
    await notifySignOffNeeded(tx, "RELEASE", id, actor, await notify(tx, id, status, actor, comment), comment);
  });
}

export async function sendBackRelease(id: string, target: string, comment: string, actor: ReleaseActor) {
  if (!comment.trim()) throw new ReleaseError("Say why the release is going back.", { comment: ["Say why the release is going back."] });
  await db.$transaction(async (tx) => {
    const current = await loadOpen(tx, id);
    if (RELEASE_STAGE_KEYS.indexOf(target) < 0 || RELEASE_STAGE_KEYS.indexOf(target) >= RELEASE_STAGE_KEYS.indexOf(current.stage)) {
      throw new ReleaseError("Choose an earlier stage.");
    }
    const status = await statusFor(tx, `${target}.default`);
    await moveGuarded(tx, current, { stage: target, statusId: status.id, statusComment: comment });
    // The stages it goes back over need signing off again; their approval levels keep their decisions.
    await clearSignOffsFrom(tx, "RELEASE", id, RELEASE_STAGE_KEYS, target);
    await settleReleaseApprovals(tx, id, actor);
    await recordWork(tx, owner(id), actor, "release.sent_back", {
      changes: [{ field: "stage", label: "Stage", from: RELEASE_STAGE_LABEL[current.stage], to: RELEASE_STAGE_LABEL[target] }],
      detail: comment,
    });
    await notifySignOffNeeded(tx, "RELEASE", id, actor, await notify(tx, id, status, actor, comment), comment);
  });
}

/** An approval decision on the release (its stage approvals): the release manager and engineer hear of it. */
export async function notifyReleaseApprovalActed(tx: Tx, releaseId: string, what: string, comment: string | null, actor: ReleaseActor) {
  const heads = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { managerId: true, engineerId: true } });
  await tellPeople(tx, releaseId, [heads.managerId, heads.engineerId], "release.approval.acted", { "approval.what": what, "release.comment": comment?.trim() ? `Comment: ${comment.trim()}` : "" }, actor);
}

/** Signs off the release's current stage (Setup > Release roles: Approve). */
export async function approveReleaseStage(id: string, comment: string | null, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const current = await loadOpen(tx, id);
    if (!actor.id) throw new ReleaseError("Only a person can sign off a stage.");
    const done = await approveStage(tx, "RELEASE", id, actor.id, comment).catch(roleFail);
    if (!done) throw new ReleaseError("This stage is already signed off.");
    await recordWork(tx, owner(id), actor, "release.stage_approved", { detail: `${RELEASE_STAGE_LABEL[current.stage]}${comment?.trim() ? `: ${comment.trim()}` : ""}` });
    const heads = await tx.release.findUniqueOrThrow({ where: { id }, select: { managerId: true, engineerId: true } });
    await tellPeople(tx, id, [heads.managerId, heads.engineerId], "release.approval.acted", { "approval.what": `signed off the ${RELEASE_STAGE_LABEL[current.stage]} stage`, "release.comment": comment?.trim() ? `Comment: ${comment.trim()}` : "" }, actor);
  });
}

export async function cancelRelease(id: string, comment: string, actor: ReleaseActor, closure?: ReleaseClosure) {
  if (!comment.trim()) throw new ReleaseError("Say why the release is cancelled.", { comment: ["Say why the release is cancelled."] });
  await db.$transaction(async (tx) => {
    const current = await loadOpen(tx, id);
    const status = await statusFor(tx, "closure.cancelled");
    const close = await closureUpdate(tx, current, closure);
    await moveGuarded(tx, current, { stage: "closure", statusId: status.id, statusComment: comment, completedAt: new Date(), ...close.data });
    await recordWork(tx, owner(id), actor, "release.cancelled", { detail: comment, ...(close.changes.length ? { changes: close.changes } : {}) });
    await notify(tx, id, status, actor, comment);
  });
}

async function attachChange(tx: Tx, releaseId: string, changeId: string, actor: ReleaseActor) {
  const change = await tx.change.findUnique({ where: { id: changeId }, select: { number: true, isDeleted: true, ownerId: true } });
  if (!change || change.isDeleted) throw new ReleaseError("That change no longer exists.");
  await tx.releaseChangeLink.upsert({ where: { releaseId_changeId: { releaseId, changeId } }, update: {}, create: { releaseId, changeId } });
  const itsm = await getSetting("itsm", tx);
  const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true } });
  await recordWork(tx, owner(releaseId), actor, "release.change_linked", { detail: `${itsm.changePrefix}${change.number}` });
  await recordWork(tx, { kind: "change", id: changeId }, actor, "change.release_linked", { detail: `${itsm.releasePrefix}${release.number}` });
  await notifyReleaseLink(tx, releaseId, "change", true, `change ${itsm.changePrefix}${change.number}`, change.ownerId, actor);
}

/** Callers check the user can edit the release and see the change. */
export async function linkChange(releaseId: string, changeId: string, actor: ReleaseActor) {
  await db.$transaction((tx) => attachChange(tx, releaseId, changeId, actor));
}

export async function unlinkChange(releaseId: string, changeId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const n = await tx.releaseChangeLink.deleteMany({ where: { releaseId, changeId } });
    if (!n.count) throw new ReleaseError("That change is not linked.");
    const change = await tx.change.findUnique({ where: { id: changeId }, select: { number: true, ownerId: true } });
    if (change) await notifyReleaseLink(tx, releaseId, "change", false, `change ${(await getSetting("itsm", tx)).changePrefix}${change.number}`, change.ownerId, actor);
    await recordWork(tx, owner(releaseId), actor, "release.change_unlinked");
    await recordWork(tx, { kind: "change", id: changeId }, actor, "change.release_unlinked");
  });
}

export async function trashRelease(id: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    await tx.release.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
    await recordWork(tx, owner(id), actor, "release.trashed");
  });
}

export async function restoreRelease(id: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    await tx.release.update({ where: { id }, data: { isDeleted: false, deletedAt: null } });
    await recordWork(tx, owner(id), actor, "release.restored");
  });
}
