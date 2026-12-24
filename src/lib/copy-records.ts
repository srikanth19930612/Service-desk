// "Copy" actions on problems, changes, projects, assets and purchase orders (the reference's
// Actions > Copy). Each copy goes through the module's own create function, so numbering,
// checks, history and notifications apply as for any new record. Conversations, approvals,
// work logs and files are not copied; additional field values are.
import type * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { linkedAssetIds } from "@/lib/assets/links";
import { createAsset, AssetError, type AssetActor } from "@/lib/assets/service";
import { ChangeSchema, ChangeError, createChange, type ChangeActor } from "@/lib/changes/service";
import { createProblem, ProblemError, ProblemSchema, type ProblemActor } from "@/lib/problems/service";
import { readRules, recomputeEffort } from "@/lib/projects/rules";
import { ProjectError, saveProject, type Actor as ProjectActor } from "@/lib/projects/service";
import { PurchaseError, savePurchase, type Actor as PurchaseActor } from "@/lib/purchases/service";
import { recordWork } from "@/lib/work/items";
import { attachmentOwner } from "@/lib/record-attachments";
import { copyStages } from "@/lib/releases/copy-parts";
import { oneReleaseWhere } from "@/lib/releases/scope";
import { ReleaseError, type ReleaseActor } from "@/lib/releases/service";
import type { ScopedUser } from "@/lib/requests/scope";
import { readStoredFile, removeFiles, saveBuffer, type StoredFile } from "@/lib/storage";

type Row = Record<string, unknown>;

/** The record's values for the schema's fields, minus the ones a copy starts without. */
export function copyValues(schema: z.ZodObject, row: Row, skip: string[]): Row {
  const out: Row = {};
  for (const key of Object.keys(schema.shape)) {
    if (skip.includes(key) || !(key in row)) continue;
    const v = row[key];
    // Decimals become plain numbers for the schemas.
    out[key] = v !== null && typeof v === "object" && "toFixed" in (v as object) && !(v instanceof Date) ? Number(v) : v;
  }
  return out;
}

async function ciIds(kind: "problem" | "change", id: string) {
  const live = { ci: { isDeleted: false } };
  const rows = kind === "problem" ? await db.problemCi.findMany({ where: { problemId: id, ...live }, select: { ciId: true } }) : await db.changeCi.findMany({ where: { changeId: id, ...live }, select: { ciId: true } });
  return rows.map((r) => r.ciId);
}

const COMMON_SKIP = ["status", "closureCodeId", "closureComments", "assetIds", "ciIds"];

/** A new open problem with the same details, assets and CIs. */
export async function copyProblem(id: string, actor: ProblemActor) {
  const p = await db.problem.findUnique({ where: { id } });
  if (!p || p.isDeleted) throw new ProblemError("That problem no longer exists.");
  const values = copyValues(ProblemSchema, p as unknown as Row, [...COMMON_SKIP, "knownError", "resolution"]);
  const copy = await createProblem({ ...(values as object), title: p.title, assetIds: await linkedAssetIds("problem", id), ciIds: await ciIds("problem", id) } as never, actor);
  await db.$transaction(async (tx) => {
    await tx.problem.update({ where: { id: copy.id }, data: { customFields: p.customFields as Prisma.InputJsonValue, templateId: p.templateId, lifeCycleId: p.lifeCycleId } });
    await recordWork(tx, { kind: "problem", id: copy.id }, actor, "problem.copied_from", { detail: `#${p.number}` });
    await recordWork(tx, { kind: "problem", id }, actor, "problem.copied", { detail: `#${copy.number}` });
  });
  return copy;
}

/**
 * A new change at the first stage of a workflow, with the same details, assets and CIs. The
 * workflow follows the same rules as a new change: only change approvers keep any workflow;
 * for others the template's (while it still fits) or the change type's default applies, so a
 * copy can never skip CAB evaluation. The template is kept only while it is active.
 */
export async function copyChange(id: string, actor: ChangeActor, options: { canChooseWorkflow?: boolean } = {}) {
  const c = await db.change.findUnique({ where: { id } });
  if (!c || c.isDeleted) throw new ChangeError("That change no longer exists.");
  // Phase 205: the Review stage's Next review on belongs to the change being copied, not the copy.
  const values = copyValues(ChangeSchema, c as unknown as Row, [...COMMON_SKIP, "nextReviewAt"]);
  const template = c.templateId ? await db.changeTemplate.findFirst({ where: { id: c.templateId, isActive: true }, select: { id: true } }) : null;
  // A workflow switched off since cannot start a new change; the copy then takes the template's or the default one.
  if (!(await db.changeWorkflow.findFirst({ where: { id: c.workflowId, isActive: true }, select: { id: true } }))) delete values.workflowId;
  const { change: copy } = await createChange({ ...(values as object), title: c.title, assetIds: await linkedAssetIds("change", id), ciIds: await ciIds("change", id) } as never, actor, {
    canChooseWorkflow: options.canChooseWorkflow ?? false,
    templateId: template?.id ?? null,
  });
  await db.$transaction(async (tx) => {
    await tx.change.update({ where: { id: copy.id }, data: { customFields: c.customFields as Prisma.InputJsonValue } });
    await recordWork(tx, { kind: "change", id: copy.id }, actor, "change.copied_from", { detail: `#${c.number}` });
    await recordWork(tx, { kind: "change", id }, actor, "change.copied", { detail: `#${copy.number}` });
  });
  return copy;
}

// Phase 199: Copy release, in the reference's two steps. The New release form, filled in from the
// source, creates the copy through createRelease; the parts ticked on the copy page follow here.

/** The release a copy starts from: one the person may see, not in the trash. */
export async function releaseCopySource(user: ScopedUser, id: string) {
  const where = oneReleaseWhere(user, "view", id);
  return where ? db.release.findFirst({ where: { AND: [where, { isDeleted: false }] } }) : null;
}

/**
 * The source's own files (one owner each, Phase 179), every one of them, or (Phase 203) those a
 * copy takes: the release's own when Attachments is ticked, and those in the ticked stages' boxes.
 */
export async function releaseOwnFiles(sourceId: string, pick?: { own: boolean; slots: string[] }) {
  const slotWhere = pick ? { OR: [...(pick.own ? [{ slot: null }] : []), ...(pick.slots.length ? [{ slot: { in: pick.slots } }] : [])] } : {};
  if (pick && !slotWhere.OR?.length) return [];
  const rows = await db.attachment.findMany({ where: { releaseId: sourceId, ...slotWhere }, orderBy: { createdAt: "asc" } });
  return rows.filter((a) => {
    const owner = attachmentOwner(a);
    return Boolean(owner && owner !== "other" && owner.kind === "release" && owner.id === sourceId);
  });
}

/**
 * The source's files stored again for the copy, before it is created, each keeping its box: a file
 * missing from storage refuses the copy and names it (nothing written stays behind).
 */
export async function storeReleaseCopyFiles(sourceId: string, pick?: { own: boolean; slots: string[] }): Promise<(StoredFile & { slot: string | null })[]> {
  const copies: (StoredFile & { slot: string | null })[] = [];
  for (const f of await releaseOwnFiles(sourceId, pick)) {
    try {
      copies.push({ ...(await saveBuffer(f.fileName, f.mimeType, await readStoredFile(f.storageKey), { scan: false })), slot: f.slot });
    } catch {
      await removeFiles(copies);
      throw new ReleaseError(`The file ${f.fileName} of the release being copied is missing from storage. Untick Attachments to copy the rest.`);
    }
  }
  return copies;
}

/**
 * The ticked parts of `source` onto the new release, in one transaction: its template (while still
 * active), the roll out and back out plans, the chosen stages' notes and tasks (open, without dates,
 * keeping owner, priority, type, group, estimate, cost, reminders, additional fields and template;
 * their dependencies are not copied), its downtimes with their CIs (scheduled times kept, actual
 * times and notices not), the files stored for it, and both histories. `files` are removed if it fails.
 */
export async function copyReleaseParts(source: { id: string; number: number; templateId: string | null; impactDetails: string | null; rolloutPlan: string | null; backoutPlan: string | null; checklist: string | null; stageNotes: unknown }, copy: { id: string; number: number }, parts: Set<string>, files: (StoredFile & { slot?: string | null })[], actor: ReleaseActor) {
  const taskStages = copyStages(parts, "tasks");
  const noteStages = copyStages(parts, "notes");
  // Phase 202: the ticked stages' own scheduled dates (never the actual ones).
  const scheduleStages = copyStages(parts, "schedule");
  const schedules = scheduleStages.length ? await db.releaseStageSchedule.findMany({ where: { releaseId: source.id, stage: { in: scheduleStages }, OR: [{ scheduledStart: { not: null } }, { scheduledEnd: { not: null } }] } }) : [];
  const [tasks, downtimes, template] = await Promise.all([
    taskStages.length
      ? db.workTask.findMany({
          // Tasks of no stage are the submission's, as on the release's Tasks tab.
          where: { releaseId: source.id, OR: [{ stage: { in: taskStages } }, ...(taskStages.includes("submission") ? [{ stage: null }] : [])] },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        })
      : [],
    parts.has("downtime") ? db.ciDowntime.findMany({ where: { releaseId: source.id }, orderBy: { scheduledStart: "asc" }, include: { cis: { select: { ciId: true } } } }) : [],
    source.templateId ? db.releaseTemplate.findFirst({ where: { id: source.templateId, isActive: true }, select: { id: true } }) : null,
  ]);
  const allNotes = (source.stageNotes && typeof source.stageNotes === "object" ? source.stageNotes : {}) as Record<string, unknown>;
  const notes = Object.fromEntries(noteStages.filter((s) => typeof allNotes[s] === "string" && allNotes[s]).map((s) => [s, allNotes[s] as string]));
  try {
    await db.$transaction(async (tx) => {
      await tx.release.update({
        where: { id: copy.id },
        data: {
          templateId: template?.id ?? null,
          // Phase 201: Impact details and Checklist too.
          ...(parts.has("impact") ? { impactDetails: source.impactDetails } : {}),
          ...(parts.has("rollout") ? { rolloutPlan: source.rolloutPlan } : {}),
          ...(parts.has("backout") ? { backoutPlan: source.backoutPlan } : {}),
          ...(parts.has("checklist") ? { checklist: source.checklist } : {}),
          ...(Object.keys(notes).length ? { stageNotes: notes } : {}),
        },
      });
      if (schedules.length) {
        await tx.releaseStageSchedule.createMany({ data: schedules.map((s) => ({ releaseId: copy.id, stage: s.stage, scheduledStart: s.scheduledStart, scheduledEnd: s.scheduledEnd })) });
      }
      if (tasks.length) {
        // A task template deleted since is simply not named.
        const askedTemplates = [...new Set(tasks.map((t) => t.templateId).filter((x): x is string => Boolean(x)))];
        const live = new Set(askedTemplates.length ? (await tx.taskTemplate.findMany({ where: { id: { in: askedTemplates } }, select: { id: true } })).map((t) => t.id) : []);
        await tx.workTask.createMany({
          data: tasks.map((t, i) => ({
            releaseId: copy.id,
            stage: t.stage,
            title: t.title,
            description: t.description,
            customFields: t.customFields as Prisma.InputJsonValue,
            priorityId: t.priorityId,
            taskTypeId: t.taskTypeId,
            groupId: t.groupId,
            ownerId: t.ownerId,
            estimatedMinutes: t.estimatedMinutes,
            additionalCost: t.additionalCost,
            notifyBeforeMinutes: t.notifyBeforeMinutes,
            notifyBeforeEndMinutes: t.notifyBeforeEndMinutes,
            templateId: t.templateId && live.has(t.templateId) ? t.templateId : null,
            sortOrder: i,
            createdById: actor.id,
          })),
        });
        await recordWork(tx, { kind: "release", id: copy.id }, actor, "task.created", { title: `${tasks.length} task(s) copied from release #${source.number}` });
      }
      for (const d of downtimes) {
        await tx.ciDowntime.create({
          data: {
            description: d.description,
            typeId: d.typeId,
            scheduledStart: d.scheduledStart,
            scheduledEnd: d.scheduledEnd,
            servicesAffected: d.servicesAffected,
            releaseId: copy.id,
            createdById: actor.id,
            cis: { create: d.cis.map((c) => ({ ciId: c.ciId })) },
          },
        });
      }
      if (files.length) {
        await tx.attachment.createMany({ data: files.map((f) => ({ ...f, releaseId: copy.id, uploadedById: actor.id })) });
        await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: "attachment.added", entityType: "Release", entityId: copy.id, changes: { detail: files.map((f) => f.fileName).join(", ") } } });
      }
      await recordWork(tx, { kind: "release", id: copy.id }, actor, "release.copied_from", { detail: `#${source.number}` });
      await recordWork(tx, { kind: "release", id: source.id }, actor, "release.copied", { detail: `#${copy.number}` });
    });
  } catch (err) {
    if (files.length) await removeFiles(files);
    throw err;
  }
}

/**
 * A new planned project with the same details; with `withPlan`, also its milestones and tasks
 * (open, at 0 %, keeping their owners and dates).
 */
export async function copyProject(id: string, actor: ProjectActor, options: { title?: string; withPlan?: boolean } = {}) {
  const p = await db.project.findUnique({ where: { id }, include: { milestones: { where: LIVE_MILESTONE, orderBy: { sortOrder: "asc" } }, tasks: { where: LIVE_TASK, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] } } });
  if (!p || p.isDeleted) throw new ProjectError("That project no longer exists.");
  const copy = await saveProject(
    null,
    {
      title: options.title?.trim() || `Copy of ${p.title}`.slice(0, 200),
      description: p.description,
      typeId: p.typeId,
      ownerId: p.ownerId,
      startDate: p.startDate,
      endDate: p.endDate,
      estimatedHours: p.estimatedHours,
      priorityId: p.priorityId,
      requesterId: p.requesterId,
      departmentId: p.departmentId,
      siteId: p.siteId,
      estimatedCost: p.estimatedCost === null ? null : Number(p.estimatedCost),
      projectedEnd: p.projectedEnd,
    },
    actor,
  );
  await db.$transaction(async (tx) => {
    // The copy keeps the project's own rules (its Settings tab).
    await tx.project.update({ where: { id: copy.id }, data: { customFields: p.customFields as Prisma.InputJsonValue, settings: p.settings as Prisma.InputJsonValue } });
    if (options.withPlan) {
      const ids = new Map<string, string>();
      for (const m of p.milestones) {
        // The plan is copied; the owner, status, actual dates and hours start afresh.
        const row = await tx.projectMilestone.create({
          data: { projectId: copy.id, title: m.title, description: m.description, priorityId: m.priorityId, startDate: m.startDate, dueDate: m.dueDate, estimatedHours: m.estimatedHours, sortOrder: m.sortOrder, createdById: actor.id },
        });
        ids.set(m.id, row.id);
      }
      // One at a time: tasks added by hand can share a sort position, so nothing else tells which
      // copy belongs to which task when their dependencies follow (Phase 410).
      const taskIds = new Map<string, string>();
      for (const t of p.tasks) {
        const row = await tx.projectTask.create({
          data: {
            projectId: copy.id,
            milestoneId: t.milestoneId ? (ids.get(t.milestoneId) ?? null) : null,
            // Phase 187: the copy names the same task template.
            templateId: t.templateId,
            title: t.title,
            description: t.description,
            ownerId: t.ownerId,
            startDate: t.startDate,
            dueDate: t.dueDate,
            estimatedHours: t.estimatedHours,
            priorityId: t.priorityId,
            taskTypeId: t.taskTypeId,
            groupId: t.groupId,
            additionalCost: t.additionalCost,
            notifyBeforeMinutes: t.notifyBeforeMinutes,
            notifyBeforeEndMinutes: t.notifyBeforeEndMinutes,
            sortOrder: t.sortOrder,
          },
          select: { id: true },
        });
        taskIds.set(t.id, row.id);
      }
      // Which task waits on which, among the tasks copied.
      const links = taskIds.size ? await tx.projectTaskLink.findMany({ where: { taskId: { in: [...taskIds.keys()] } }, select: { taskId: true, dependsOnId: true } }) : [];
      const data = links.flatMap((l) => {
        const [taskId, dependsOnId] = [taskIds.get(l.taskId), taskIds.get(l.dependsOnId)];
        return taskId && dependsOnId ? [{ taskId, dependsOnId }] : [];
      });
      if (data.length) await tx.projectTaskLink.createMany({ data });
    }
    if (readRules(p.settings).aggregateEffort) await recomputeEffort(tx, copy.id);
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: "project.copied_from", entityType: "Project", entityId: copy.id, changes: { detail: `#${p.number}` } } });
  }, { timeout: 60_000, maxWait: 10_000 });
  return copy;
}

/**
 * Saves a project's milestones and tasks as a project template (Actions > Save as template).
 * Dates become offsets in days from the project's start. Phase 186, as the reference does: the
 * members in their roles (the manager too; not those on the bench, whose accounts are switched
 * off, or who hold a role switched off), the task owners among them, which task waits on which,
 * and the project's rules.
 */
export async function saveProjectAsTemplate(id: string, name: string, actor: ProjectActor) {
  const n = name.trim();
  if (!n) throw new ProjectError("Enter a name for the template.", { name: ["Enter a name."] });
  const p = await db.project.findUnique({
    where: { id },
    include: {
      milestones: { where: LIVE_MILESTONE, orderBy: { sortOrder: "asc" } },
      tasks: { where: LIVE_TASK, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      members: { where: { isActive: true, user: { isActive: true }, role: { isActive: true } }, select: { userId: true, roleId: true } },
    },
  });
  if (!p || p.isDeleted) throw new ProjectError("That project no longer exists.");
  if (await db.projectTemplate.findUnique({ where: { name: n }, select: { id: true } })) throw new ProjectError("A template with that name already exists.", { name: ["Already used."] });
  const day = 86_400_000;
  const offset = (d: Date | null) => (d && p.startDate ? Math.max(0, Math.round((d.getTime() - p.startDate.getTime()) / day)) : null);
  const milestoneTitle = new Map(p.milestones.map((m) => [m.id, m.title]));
  const memberIds = new Set(p.members.map((m) => m.userId));
  const position = new Map(p.tasks.map((t, i) => [t.id, i]));
  const links = p.tasks.length ? await db.projectTaskLink.findMany({ where: { taskId: { in: p.tasks.map((t) => t.id) } }, select: { taskId: true, dependsOnId: true } }) : [];
  const after = (taskId: string) => links.flatMap((l) => (l.taskId === taskId && position.has(l.dependsOnId) ? [position.get(l.dependsOnId)!] : [])).sort((a, b) => a - b);
  const template = await db.projectTemplate.create({
    data: {
      name: n.slice(0, 200),
      description: `Saved from project #${p.number}.`,
      defaults: { title: p.title, ...(p.description ? { description: p.description } : {}), ...(p.estimatedHours !== null ? { estimatedHours: p.estimatedHours } : {}) },
      milestones: p.milestones.map((m) => ({ title: m.title, offsetDays: offset(m.dueDate) })),
      tasks: p.tasks.map((t) => ({
        title: t.title,
        milestone: t.milestoneId ? (milestoneTitle.get(t.milestoneId) ?? null) : null,
        startOffsetDays: offset(t.startDate),
        durationDays: t.startDate && t.dueDate ? Math.max(0, Math.round((t.dueDate.getTime() - t.startDate.getTime()) / day)) : null,
        estimatedHours: t.estimatedHours,
        owner: t.ownerId && memberIds.has(t.ownerId) ? t.ownerId : null,
        after: after(t.id),
      })),
      settings: readRules(p.settings),
      members: { create: p.members.map((m) => ({ userId: m.userId, roleId: m.roleId })) },
    },
  });
  await db.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: "project.saved_as_template", entityType: "Project", entityId: id, changes: { detail: template.name } } });
  return template;
}

/**
 * Copies of an asset (Actions > Copy asset): the same product, vendor, costs and details,
 * each with its own name and a new tag; unassigned, without serial number or network
 * addresses (those belong to one device).
 */
export async function copyAsset(id: string, names: string[], actor: AssetActor) {
  const a = await db.asset.findUnique({ where: { id } });
  if (!a || a.isDeleted) throw new AssetError("That asset no longer exists.");
  const list = names.map((n) => n.trim()).filter(Boolean);
  if (!list.length) throw new AssetError("Enter a name for each copy.", { names: ["Enter at least one name."] });
  if (list.length > 50) throw new AssetError("Up to 50 copies at a time.", { names: ["Up to 50."] });
  if (new Set(list.map((n) => n.toLowerCase())).size !== list.length) throw new AssetError("Each copy needs its own name.", { names: ["A name is repeated."] });
  return db.$transaction(async (tx) => {
    const created = [];
    for (const name of list) {
      const copy = await createAsset(
        {
          name,
          productId: a.productId,
          siteId: a.siteId,
          location: a.location,
          departmentId: a.departmentId,
          vendorId: a.vendorId,
          parentId: a.parentId,
          purchaseDate: a.purchaseDate,
          purchaseCost: a.purchaseCost === null ? null : Number(a.purchaseCost),
          usefulLifeMonths: a.usefulLifeMonths,
          depreciationMethod: a.depreciationMethod,
          salvageValue: a.salvageValue === null ? null : Number(a.salvageValue),
          warrantyExpiry: a.warrantyExpiry,
          notes: a.notes,
        },
        actor,
        tx,
      );
      await tx.asset.update({ where: { id: copy.id }, data: { customFields: a.customFields as Prisma.InputJsonValue, isLoanable: a.isLoanable } });
      created.push(copy);
    }
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action: "asset.copied", entityType: "Asset", entityId: id, changes: { detail: created.map((c) => c.tag).join(", ") } } });
    return created;
  });
}

/** A new draft purchase order with the same header and lines (Actions > Duplicate). */
export async function duplicatePurchase(id: string, actor: PurchaseActor) {
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: "asc" } } } });
  if (!po) throw new PurchaseError("That purchase order no longer exists.");
  const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
  const copy = await savePurchase(
    null,
    {
      title: po.title,
      vendorId: po.vendorId,
      ownerId: po.ownerId,
      currency: po.currency,
      costCenterId: po.costCenterId,
      glCodeId: po.glCodeId,
      siteId: po.siteId,
      requiredBy: po.requiredBy,
      expectedAt: po.expectedAt,
      notes: po.notes,
      discountPercent: num(po.discountPercent),
      shippingCost: num(po.shippingCost),
      salesTaxPercent: num(po.salesTaxPercent),
      additionalTaxPercent: num(po.additionalTaxPercent),
      costAdjustment: num(po.costAdjustment),
      shippingAddress: po.shippingAddress,
      billingAddress: po.billingAddress,
      terms: po.terms,
      place: po.place,
      signingAuthority: po.signingAuthority,
      lines: po.lines.map((l) => ({
        productId: l.productId,
        serviceId: l.serviceId,
        description: l.description,
        quantity: l.quantity,
        unitPrice: Number(l.unitPrice),
        partNumber: l.partNumber,
        taxRate: Number(l.taxRate),
        costCenterId: l.costCenterId,
        glCodeId: l.glCodeId,
      })),
    },
    actor,
  );
  await db.$transaction(async (tx) => {
    await tx.purchaseOrder.update({ where: { id: copy.id }, data: { customFields: po.customFields as Prisma.InputJsonValue } });
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: "purchase.duplicated_from", entityType: "PurchaseOrder", entityId: copy.id, changes: { detail: `#${po.number}` } } });
  });
  return copy;
}
