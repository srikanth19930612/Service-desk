// Problem service: the only code that creates or changes problems.
import { notifyProblemClosed, notifyProblemGroup, notifyProblemRequestLink } from "./events";
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requestRef } from "@/lib/requests/refs";
import { lockRecord, pickUpRefusal } from "@/lib/pick-up";
import { collidingLines, collisionMessage } from "@/lib/edit-collisions";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { diffFields, recordHistory } from "@/lib/requests/history";
import { getSetting } from "@/lib/settings";
import { applyRecordFields } from "@/lib/record-fields";
import { syncAssets } from "@/lib/assets/links";
import { syncCis } from "@/lib/cmdb/links";
import type { InvolvedWithin } from "@/lib/involved";
import { taskRowsFor } from "./templates";
import { recordWork, type WorkActor } from "@/lib/work/items";

type Tx = Prisma.TransactionClient;
export type ProblemActor = WorkActor & { name: string };

export class ProblemError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES, type ProblemStatusKey } from "./labels";
import { problemCloseErrors } from "@/lib/closure-rules";
import { checkProblemMove } from "./life-cycle";
export { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES, type ProblemStatusKey };
const DONE: ProblemStatusKey[] = ["RESOLVED", "CLOSED", "CANCELLED"];

const optId = z.string().min(1).nullish();
const optText = (max: number) => z.string().max(max).nullish();

export const ProblemSchema = z.object({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  description: optText(50_000),
  status: z.enum(PROBLEM_STATUSES).optional(),
  knownError: z.boolean().optional(),
  reportedById: optId,
  technicianId: optId,
  groupId: optId,
  siteId: optId,
  priorityId: optId,
  impactId: optId,
  urgencyId: optId,
  categoryId: optId,
  subCategoryId: optId,
  itemId: optId,
  servicesAffected: optText(2000),
  dueAt: z.coerce.date().nullish(),
  impactDetails: optText(20_000),
  rootCause: optText(20_000),
  symptoms: optText(20_000),
  workaround: optText(20_000),
  resolution: optText(20_000),
  closureCodeId: optId,
  closureComments: optText(5000),
  /** Assets involved: replaces the linked set when given. */
  assetIds: z.array(z.string().min(1)).max(100).optional(),
  /** CIs involved: replaces the linked set when given. */
  ciIds: z.array(z.string().min(1)).max(100).optional(),
});
export type ProblemInput = z.input<typeof ProblemSchema>;
export type ProblemPatch = Partial<ProblemInput>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  title: { label: "Title" },
  description: { label: "Description" },
  status: { label: "Status" },
  knownError: { label: "Known error" },
  reportedById: { label: "Reported by", ref: "user" },
  technicianId: { label: "Technician", ref: "user" },
  groupId: { label: "Group", ref: "technicianGroup" },
  siteId: { label: "Site", ref: "site" },
  priorityId: { label: "Priority", ref: "priority" },
  impactId: { label: "Impact", ref: "impact" },
  urgencyId: { label: "Urgency", ref: "urgency" },
  categoryId: { label: "Category", ref: "category" },
  subCategoryId: { label: "Sub category", ref: "subCategory" },
  itemId: { label: "Item", ref: "item" },
  servicesAffected: { label: "Services affected" },
  dueAt: { label: "Due by" },
  impactDetails: { label: "Impact details" },
  rootCause: { label: "Root cause" },
  symptoms: { label: "Symptoms" },
  workaround: { label: "Workaround" },
  resolution: { label: "Resolution" },
  closureCodeId: { label: "Closure code", ref: "problemClosureCode" },
  closureComments: { label: "Closure comments" },
};

export async function problemRef(number: number) {
  return `${(await getSetting("itsm")).problemPrefix}${number}`;
}

function parse(schema: z.ZodType, input: unknown) {
  const r = schema.safeParse(input);
  if (!r.success) throw new ProblemError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data as z.infer<typeof ProblemSchema>;
}

/** Rules that depend on more than one field. Returns field errors, or null when valid. */
function checkRules(p: z.infer<typeof ProblemSchema>, requireRootCause: boolean, requireClosureCode = false) {
  const errors: Record<string, string[]> = {};
  if (p.status === "CLOSED" && requireClosureCode && !p.closureCodeId) errors.closureCodeId = ["Choose a closure code before closing."];
  if (p.knownError && !p.workaround?.trim()) errors.workaround = ["A known error needs a workaround."];
  if (p.status && DONE.slice(0, 2).includes(p.status) && requireRootCause) {
    if (!p.rootCause?.trim()) errors.rootCause = ["Record the root cause before resolving or closing."];
    if (!p.resolution?.trim()) errors.resolution = ["Record the resolution before resolving or closing."];
  }
  return Object.keys(errors).length ? errors : null;
}

async function notifyAssignee(tx: Tx, problem: { id: string; number: number; title: string; technicianId: string | null }, actor: ProblemActor) {
  if (!problem.technicianId || problem.technicianId === actor.id) return;
  const tech = await tx.user.findUnique({ where: { id: problem.technicianId }, select: { email: true, name: true, isActive: true } });
  if (!tech?.isActive) return;
  const ref = await problemRef(problem.number);
  const url = `${appUrl()}/problems/${problem.number}`;
  await notifyEvent(
    tx,
    "problem.assigned.technician",
    { "problem.ref": ref, "problem.title": problem.title, "problem.link": url, "technician.name": tech.name, "actor.name": actor.name },
    [tech.email],
    { entityType: "Problem", entityId: problem.id, link: { label: "Open the problem", url } },
  );
}

const stamp = (status: ProblemStatusKey | undefined, current?: { resolvedAt: Date | null; closedAt: Date | null }) => {
  if (!status) return {};
  const now = new Date();
  return {
    resolvedAt: status === "RESOLVED" || status === "CLOSED" ? (current?.resolvedAt ?? now) : null,
    closedAt: status === "CLOSED" || status === "CANCELLED" ? (current?.closedAt ?? now) : null,
  };
};

export async function createProblem(input: ProblemInput, actor: ProblemActor, options: { fromRequestId?: string; templateId?: string; custom?: Record<string, unknown> } = {}) {
  const { assetIds, ciIds, ...data } = parse(ProblemSchema, input);
  const cf = await applyRecordFields(db, "PROBLEM", options.custom, {});
  if (cf?.errors) throw new ProblemError("Check the highlighted fields.", cf.errors);
  const settings = await getSetting("itsm");
  const ruleErrors = checkRules(data, settings.problemRequireRootCause, settings.problemRequireClosureCode);
  if (ruleErrors) throw new ProblemError(Object.values(ruleErrors).flat().join(" "), ruleErrors);
  const template = options.templateId ? await db.problemTemplate.findFirst({ where: { id: options.templateId, isActive: true } }) : null;
  if (options.templateId && !template) throw new ProblemError("That problem template is no longer available.");
  return db.$transaction(async (tx) => {
    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
    const problem = await tx.problem.create({
      data: {
        ...data,
        customFields: cf?.values ?? {},
        number: Number(nextval),
        templateId: template?.id ?? null,
        // The template's life cycle governs the problem's status moves from now on.
        lifeCycleId: template?.lifeCycleId ?? null,
        createdById: actor.id,
        reportedById: data.reportedById ?? actor.id,
        ...stamp(data.status),
      },
    });
    await recordWork(tx, { kind: "problem", id: problem.id }, actor, "problem.created", template ? { template: template.name } : undefined);
    if (assetIds?.length) await syncAssets(tx, "problem", problem.id, assetIds);
    if (ciIds?.length) await syncCis(tx, "problem", problem.id, ciIds);
    if (template) {
      const tasks = taskRowsFor(problem.id, template.tasks, actor.id);
      if (tasks.length) {
        await tx.workTask.createMany({ data: tasks });
        await recordWork(tx, { kind: "problem", id: problem.id }, actor, "task.created", { title: `${tasks.length} task(s) from the template` });
      }
    }
    if (options.fromRequestId) await attachRequest(tx, problem, options.fromRequestId, actor);
    await notifyAssignee(tx, problem, actor);
    await notifyProblemGroup(tx, problem.id, actor);
    return problem;
  });
}

export async function updateProblem(
  id: string,
  patch: ProblemPatch,
  actor: ProblemActor,
  options: {
    custom?: Record<string, unknown>;
    /** Phase 274: the newest history entry the edit page had seen; a save replacing changes made after it is refused. */
    unseenSince?: Date;
    /** The zone the refusal's times are written in. */
    zone?: string;
    /** Phase 278: what the edit form's involved assets and CIs could show; links outside it stay. */
    involvedWithin?: InvolvedWithin;
    /** Phase 306: Pick up, which takes the problem only while no other technician holds it. */
    pickUp?: boolean;
  } = {},
) {
  const { assetIds, ciIds, ...data } = parse(ProblemSchema.partial().extend({ title: ProblemSchema.shape.title.optional() }), patch) as Partial<z.infer<typeof ProblemSchema>>;
  const settings = await getSetting("itsm");
  return db.$transaction(async (tx) => {
    // Phase 398: locked before it is read, for every save (Pick up's check included).
    await lockRecord(tx, "Problem", id);
    const current = await tx.problem.findUnique({ where: { id } });
    if (!current || current.isDeleted) throw new ProblemError("That problem no longer exists.");
    const held = options.pickUp ? await pickUpRefusal(tx, current.technicianId, actor.id) : null;
    if (held) throw new ProblemError(held);
    const merged = { ...current, ...data } as z.infer<typeof ProblemSchema>;
    const ruleErrors = checkRules(merged, settings.problemRequireRootCause, settings.problemRequireClosureCode);
    if (ruleErrors) throw new ProblemError(Object.values(ruleErrors).flat().join(" "), ruleErrors);
    // Life cycle: a person may only make the moves the problem's cycle allows.
    if (data.status && data.status !== current.status && actor.type !== "system") {
      const move = await checkProblemMove(tx, current, data.status, actor.id, { ...current, ...data });
      if (!move.ok) throw new ProblemError(move.message, move.errors.statusId ? { status: move.errors.statusId, ...move.errors } : move.errors);
    }
    // Closure rules: a person resolving or closing the problem must meet them.
    const finishing = (merged.status === "RESOLVED" || merged.status === "CLOSED") && merged.status !== current.status;
    if (finishing && actor.type !== "system") {
      const closeErrors = await problemCloseErrors(tx, id, { ...current, ...data }, merged.status === "CLOSED");
      if (closeErrors) throw new ProblemError(Object.values(closeErrors).flat().join(" "), closeErrors);
    }
    const changes = (await diffFields(tx, TRACKED, current, data)).map((c) =>
      c.field === "status"
        ? { ...c, from: PROBLEM_STATUS_LABEL[c.from as ProblemStatusKey]?.label ?? c.from, to: PROBLEM_STATUS_LABEL[c.to as ProblemStatusKey]?.label ?? c.to }
        : c.field === "knownError"
          ? { ...c, from: c.from === "true" ? "Yes" : "No", to: c.to === "true" ? "Yes" : "No" }
          : c,
    );
    const cf = await applyRecordFields(tx, "PROBLEM", options.custom, current.customFields);
    if (cf?.errors) throw new ProblemError("Check the highlighted fields.", cf.errors);
    if (cf) changes.push(...cf.changes);
    if (assetIds) {
      const c = await syncAssets(tx, "problem", id, assetIds, options.involvedWithin?.assets);
      if (c) changes.push(c);
    }
    if (ciIds) {
      const c = await syncCis(tx, "problem", id, ciIds, options.involvedWithin?.cis);
      if (c) changes.push(c);
    }
    // Phase 274: everything here came from the page, so any of it replacing a change made after
    // the page was drawn is refused (the links synced above go back with the transaction).
    if (options.unseenSince) {
      const lines = await collidingLines(tx, "Problem", id, options.unseenSince, changes, options.zone);
      if (lines) throw new ProblemError(collisionMessage("problem"), { overwrite: lines });
    }
    if (!changes.length) return current;
    const problem = await tx.problem.update({
      where: { id },
      data: { ...data, ...(cf?.changes.length ? { customFields: cf.values } : {}), ...(data.status && data.status !== current.status ? stamp(data.status, current) : {}) },
    });
    await recordWork(tx, { kind: "problem", id }, actor, "problem.updated", { changes });
    if (data.technicianId !== undefined && data.technicianId !== current.technicianId) await notifyAssignee(tx, problem, actor);
    if (data.status === "CLOSED" && current.status !== "CLOSED") await notifyProblemClosed(tx, id, actor);
    // A level waiting while the problem was resolved is sent once it is open again.
    if (data.status && data.status !== current.status && problem.approvalStatus === "PENDING") {
      const { settleProblemApproval } = await import("./approvals");
      await settleProblemApproval(tx, id, actor);
    }
    return problem;
  });
}

// Associated requests -------------------------------------------------------------

async function attachRequest(tx: Tx, problem: { id: string; number: number }, requestId: string, actor: ProblemActor) {
  const request = await tx.request.findUnique({ where: { id: requestId }, select: { id: true, number: true, problemId: true, isDeleted: true } });
  if (!request || request.isDeleted) throw new ProblemError("That request no longer exists.");
  if (request.problemId === problem.id) return;
  if (request.problemId) throw new ProblemError("That request is already linked to another problem. Remove that link first.");
  await tx.request.update({ where: { id: request.id }, data: { problemId: problem.id } });
  const ref = await problemRef(problem.number);
  await recordWork(tx, { kind: "problem", id: problem.id }, actor, "problem.request_linked", { request: request.number });
  await recordHistory(tx, request.id, actor, "problem.linked", { title: ref });
  await notifyProblemRequestLink(tx, problem.id, await requestRef(request.number, tx), true, actor);
}

/** Links a request to a problem. Callers check the user can see the problem and edit the request. */
export async function linkRequest(problemId: string, requestId: string, actor: ProblemActor) {
  await db.$transaction(async (tx) => {
    const problem = await tx.problem.findUnique({ where: { id: problemId } });
    if (!problem || problem.isDeleted) throw new ProblemError("That problem no longer exists.");
    await attachRequest(tx, problem, requestId, actor);
  });
}

export async function unlinkRequest(problemId: string, requestId: string, actor: ProblemActor) {
  await db.$transaction(async (tx) => {
    const request = await tx.request.findFirst({ where: { id: requestId, problemId }, select: { id: true, number: true } });
    if (!request) throw new ProblemError("That request is not linked to this problem.");
    const problem = await tx.problem.findUniqueOrThrow({ where: { id: problemId }, select: { number: true } });
    await tx.request.update({ where: { id: request.id }, data: { problemId: null } });
    await recordWork(tx, { kind: "problem", id: problemId }, actor, "problem.request_unlinked", { request: request.number });
    await recordHistory(tx, request.id, actor, "problem.unlinked", { title: await problemRef(problem.number) });
    await notifyProblemRequestLink(tx, problemId, await requestRef(request.number, tx), false, actor);
  });
}

// Trash ---------------------------------------------------------------------------

export async function trashProblem(id: string, actor: ProblemActor) {
  await db.$transaction(async (tx) => {
    await tx.problem.update({ where: { id }, data: { isDeleted: true, deletedAt: new Date() } });
    await recordWork(tx, { kind: "problem", id }, actor, "problem.trashed");
  });
}

export async function restoreProblem(id: string, actor: ProblemActor) {
  await db.$transaction(async (tx) => {
    const problem = await tx.problem.update({ where: { id }, data: { isDeleted: false, deletedAt: null } });
    await recordWork(tx, { kind: "problem", id }, actor, "problem.restored");
    if (problem.approvalStatus === "PENDING") {
      const { settleProblemApproval } = await import("./approvals");
      await settleProblemApproval(tx, id, actor);
    }
  });
}

/** "Revoke life cycle": the problem moves freely between statuses from now on. */
export async function revokeProblemLifeCycle(id: string, actor: ProblemActor) {
  await db.$transaction(async (tx) => {
    const current = await tx.problem.findUnique({ where: { id }, select: { isDeleted: true, lifeCycle: { select: { name: true } } } });
    if (!current || current.isDeleted) throw new ProblemError("That problem no longer exists.");
    if (!current.lifeCycle) return;
    await tx.problem.update({ where: { id }, data: { lifeCycleId: null } });
    await recordWork(tx, { kind: "problem", id }, actor, "problem.life_cycle_revoked", { detail: current.lifeCycle.name });
  });
}
