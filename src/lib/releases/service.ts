// Release service: create, edit, stage moves, change links. Releases use the shared
// stage-status table (module RELEASE) and go through every release stage in order.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { applyRecordFields } from "@/lib/record-fields";
import { syncAssets } from "@/lib/assets/links";
import { syncCis } from "@/lib/cmdb/links";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { diffFields } from "@/lib/requests/history";
import { getSetting } from "@/lib/settings";
import { openTaskCount, recordWork, type WorkActor } from "@/lib/work/items";
import { RELEASE_ROLES, RELEASE_STAGE_KEYS, RELEASE_STAGE_LABEL } from "./stages";
import { releaseTemplateDefaults, releaseTemplateTasks } from "./templates";
import { stageExitErrors } from "@/lib/closure-rules";
import { approveStage, checkSignOffBeforeLeaving, clearSignOffsFrom, holdersOfKeys, StageRoleError, syncRoleHolders } from "@/lib/stage-roles";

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
  rolloutPlan: optText(20_000),
  backoutPlan: optText(20_000),
  scheduledStart: z.coerce.date().nullish(),
  scheduledEnd: z.coerce.date().nullish(),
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
  rolloutPlan: { label: "Rollout plan" },
  backoutPlan: { label: "Backout plan" },
  scheduledStart: { label: "Scheduled start" },
  scheduledEnd: { label: "Scheduled end" },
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

async function notify(tx: Tx, releaseId: string, status: { name: string; notifyRoles: string[] }, actor: ReleaseActor, comment?: string | null) {
  if (!status.notifyRoles.length) return;
  const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId } });
  const ids = new Set(
    RELEASE_ROLES.filter((r) => status.notifyRoles.includes(r.key))
      .map((r) => (release as Record<string, unknown>)[r.field] as string | null)
      .filter((v): v is string => Boolean(v)),
  );
  // Custom roles (Setup > Release roles) by their keys.
  for (const id of await holdersOfKeys("RELEASE", releaseId, status.notifyRoles, tx)) ids.add(id);
  if (actor.id) ids.delete(actor.id);
  if (!ids.size) return;
  const users = await tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { email: true, userType: true } });
  const ref = `${(await getSetting("itsm", tx)).releasePrefix}${release.number}`;
  const url = `${appUrl()}/releases/${release.number}`;
  const values = { "release.ref": ref, "release.title": release.title, "release.status": status.name, "release.comment": comment ? `Comment: ${comment}` : "", "actor.name": actor.name };
  // Only technicians can open the release page, so only they get the link.
  for (const tech of [true, false]) {
    const to = users.filter((u) => (u.userType === "TECHNICIAN") === tech).map((u) => u.email);
    if (!to.length) continue;
    await notifyEvent(tx, "release.status.roles", values, to, { entityType: "Release", entityId: release.id, link: tech ? { label: "Open the release", url } : null });
  }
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
    const status = await statusFor(tx, "submission.default");
    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('release_number_seq')`;
    const release = await tx.release.create({
      data: { ...data, customFields: cf?.values ?? {}, number: Number(nextval), templateId: template?.id ?? null, stage: "submission", statusId: status.id, requesterId: data.requesterId ?? actor.id, createdById: actor.id },
    });
    await recordWork(tx, owner(release.id), actor, "release.created", template ? { detail: `From template "${template.name}".` } : undefined);
    if (options.roles) await syncRoleHolders(tx, "RELEASE", release.id, options.roles).catch(roleFail);
    if (assetIds?.length) await syncAssets(tx, "release", release.id, assetIds);
    if (ciIds?.length) await syncCis(tx, "release", release.id, ciIds);
    const tasks = template ? releaseTemplateTasks(template.tasks) : [];
    if (tasks.length) {
      // Staged tasks gate leaving their stage, like tasks added by hand.
      await tx.workTask.createMany({ data: tasks.map((t, i) => ({ releaseId: release.id, stage: t.stage, title: t.title, sortOrder: i, createdById: actor.id })) });
      await recordWork(tx, owner(release.id), actor, "task.created", { title: `${tasks.length} task(s) from the template` });
    }
    if (options.fromChangeId) await attachChange(tx, release.id, options.fromChangeId, actor);
    await notify(tx, release.id, status, actor);
    return release;
  });
}

export async function updateRelease(id: string, patch: Partial<ReleaseInput>, actor: ReleaseActor, options: { custom?: Record<string, unknown>; roles?: Record<string, string | null> } = {}) {
  const { assetIds, ciIds, ...data } = parse(ReleaseSchema.partial(), patch) as Partial<ReleaseData>;
  return db.$transaction(async (tx) => {
    const current = await tx.release.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ReleaseError("That release no longer exists.");
    if (current.completedAt) throw new ReleaseError("This release is closed and can no longer be edited.");
    checkDates({ ...current, ...data });
    const changes = await diffFields(tx, TRACKED, current, data);
    const cf = await applyRecordFields(tx, "RELEASE", options.custom, current.customFields);
    if (cf?.errors) throw new ReleaseError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    if (assetIds) {
      const c = await syncAssets(tx, "release", id, assetIds);
      if (c) changes.push(c);
    }
    if (ciIds) {
      const c = await syncCis(tx, "release", id, ciIds);
      if (c) changes.push(c);
    }
    if (options.roles) changes.push(...(await syncRoleHolders(tx, "RELEASE", id, options.roles).catch(roleFail)).changes);
    if (!changes.length) return current;
    const release = await tx.release.update({ where: { id }, data: { ...data, ...(cf?.changes.length ? { customFields: cf.values } : {}) } as Prisma.ReleaseUncheckedUpdateInput });
    await recordWork(tx, owner(id), actor, "release.updated", { changes });
    return release;
  });
}

export async function saveReleaseStageNote(id: string, stage: string, text: string, actor: ReleaseActor) {
  if (!RELEASE_STAGE_KEYS.includes(stage)) throw new ReleaseError("Unknown stage.");
  await db.$transaction(async (tx) => {
    const current = await tx.release.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ReleaseError("That release no longer exists.");
    const notes = { ...((current.stageNotes as Record<string, string> | null) ?? {}), [stage]: text.slice(0, 20_000) };
    await tx.release.update({ where: { id }, data: { stageNotes: notes } });
    await recordWork(tx, owner(id), actor, "release.stage_note", { detail: RELEASE_STAGE_LABEL[stage] });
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

export async function setReleaseStatus(id: string, statusId: string, comment: string | null, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const current = await loadOpen(tx, id);
    const status = await tx.stageStatus.findUnique({ where: { id: statusId } });
    if (!status || status.module !== "RELEASE" || status.stage !== current.stage || !status.isActive || status.isSystem) {
      throw new ReleaseError("That status is not available in this stage.");
    }
    if (status.id === current.statusId) return;
    const finishing = status.systemKey === "closure.completed" || status.systemKey === "closure.cancelled";
    if (status.systemKey === "closure.completed" && (await openTaskCount(tx, owner(id))) > 0) {
      throw new ReleaseError("Complete or cancel every task before completing the release.");
    }
    if (status.systemKey === "closure.completed" && !current.closureCodeId && (await getSetting("itsm", tx)).releaseRequireClosureCode) {
      throw new ReleaseError("Set a closure code (Edit) before completing the release.");
    }
    if (status.systemKey === "closure.completed") {
      const missing = await stageExitErrors(tx, "release", current, current.stage);
      if (missing) throw new ReleaseError(`Fill in ${missing.join(", ")} before completing the release.`);
    }
    await moveGuarded(tx, current, { statusId: status.id, statusComment: comment, completedAt: finishing ? new Date() : null });
    const from = await tx.stageStatus.findUniqueOrThrow({ where: { id: current.statusId } });
    await recordWork(tx, owner(id), actor, "release.status", { changes: [{ field: "statusId", label: "Status", from: from.name, to: status.name }], detail: comment ?? undefined });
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
    const status = await statusFor(tx, `${target}.default`);
    await moveGuarded(tx, current, { stage: target, statusId: status.id, statusComment: comment });
    await recordWork(tx, owner(id), actor, "release.stage", {
      changes: [{ field: "stage", label: "Stage", from: RELEASE_STAGE_LABEL[current.stage], to: RELEASE_STAGE_LABEL[target] }],
      detail: comment ?? undefined,
    });
    await notify(tx, id, status, actor, comment);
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
    // The stages it goes back over need signing off again.
    await clearSignOffsFrom(tx, "RELEASE", id, RELEASE_STAGE_KEYS, target);
    await recordWork(tx, owner(id), actor, "release.sent_back", {
      changes: [{ field: "stage", label: "Stage", from: RELEASE_STAGE_LABEL[current.stage], to: RELEASE_STAGE_LABEL[target] }],
      detail: comment,
    });
    await notify(tx, id, status, actor, comment);
  });
}

/** Signs off the release's current stage (Setup > Release roles: Approve). */
export async function approveReleaseStage(id: string, comment: string | null, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const current = await loadOpen(tx, id);
    if (!actor.id) throw new ReleaseError("Only a person can sign off a stage.");
    const done = await approveStage(tx, "RELEASE", id, actor.id, comment).catch(roleFail);
    if (!done) throw new ReleaseError("This stage is already signed off.");
    await recordWork(tx, owner(id), actor, "release.stage_approved", { detail: `${RELEASE_STAGE_LABEL[current.stage]}${comment?.trim() ? `: ${comment.trim()}` : ""}` });
  });
}

export async function cancelRelease(id: string, comment: string, actor: ReleaseActor) {
  if (!comment.trim()) throw new ReleaseError("Say why the release is cancelled.", { comment: ["Say why the release is cancelled."] });
  await db.$transaction(async (tx) => {
    const current = await loadOpen(tx, id);
    const status = await statusFor(tx, "closure.cancelled");
    await moveGuarded(tx, current, { stage: "closure", statusId: status.id, statusComment: comment, completedAt: new Date() });
    await recordWork(tx, owner(id), actor, "release.cancelled", { detail: comment });
    await notify(tx, id, status, actor, comment);
  });
}

async function attachChange(tx: Tx, releaseId: string, changeId: string, actor: ReleaseActor) {
  const change = await tx.change.findUnique({ where: { id: changeId }, select: { number: true, isDeleted: true } });
  if (!change || change.isDeleted) throw new ReleaseError("That change no longer exists.");
  await tx.releaseChangeLink.upsert({ where: { releaseId_changeId: { releaseId, changeId } }, update: {}, create: { releaseId, changeId } });
  const itsm = await getSetting("itsm", tx);
  const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true } });
  await recordWork(tx, owner(releaseId), actor, "release.change_linked", { detail: `${itsm.changePrefix}${change.number}` });
  await recordWork(tx, { kind: "change", id: changeId }, actor, "change.release_linked", { detail: `${itsm.releasePrefix}${release.number}` });
}

/** Callers check the user can edit the release and see the change. */
export async function linkChange(releaseId: string, changeId: string, actor: ReleaseActor) {
  await db.$transaction((tx) => attachChange(tx, releaseId, changeId, actor));
}

export async function unlinkChange(releaseId: string, changeId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const n = await tx.releaseChangeLink.deleteMany({ where: { releaseId, changeId } });
    if (!n.count) throw new ReleaseError("That change is not linked.");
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
