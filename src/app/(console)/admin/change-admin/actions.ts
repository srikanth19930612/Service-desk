"use server";

// Admin actions for change statuses, workflows, CABs and freeze / maintenance windows.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { flowProblem, FLOW_FIELDS, parseFlow, type ChangeFlow } from "@/lib/changes/flow";
import { flowRoleOptions, flowStatuses } from "@/lib/changes/flow-lines";
import { installStandardChangeFlow, STANDARD_FLOW_NAME, StandardFlowError } from "@/lib/changes/standard-flow";
import { isChangeStage, validateWorkflowStages } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { isReleaseStage } from "@/lib/releases/stages";
import { notifyRoleOptions } from "@/lib/stage-roles";
import { dbErrorToState, formToObject, type FormState } from "@/lib/form";

const AREA = "admin.helpdesk";
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);
const text = (v: unknown) => String(v ?? "").trim();
const fail = (field: string, message: string): FormState => ({ error: message, fieldErrors: { [field]: [message] } });

// Stage statuses ------------------------------------------------------------------

const MODULES = {
  CHANGE: { isStage: isChangeStage, path: "/admin/change-statuses" },
  RELEASE: { isStage: isReleaseStage, path: "/admin/release-statuses" },
} as const;

export async function saveStageStatus(module: "CHANGE" | "RELEASE", id: string | null, stage: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const config = MODULES[module];
  if (!config) return { error: "Unknown module." };
  const raw = formToObject(formData);
  const name = text(raw.name);
  if (!name) return fail("name", "Enter a name.");
  if (!config.isStage(stage)) return { error: "Unknown stage." };
  // The module's roles, custom ones included (Setup > Change roles / Release roles).
  const options = await notifyRoleOptions(module);
  const roles = list(raw.notifyRoles).filter((r) => options.some((o) => o.value === r));
  const color = /^#[0-9a-fA-F]{6}$/.test(text(raw.color)) ? text(raw.color) : null;
  const data = { name: name.slice(0, 100), description: text(raw.description).slice(0, 500) || null, color, notifyRoles: roles, isActive: raw.isActive === "on" };
  try {
    if (id) {
      const current = await db.stageStatus.findUnique({ where: { id } });
      if (!current || current.module !== module) return { error: "That status no longer exists." };
      // Built-in statuses stay active: the engine moves changes into them.
      await db.stageStatus.update({ where: { id }, data: { ...data, isActive: current.systemKey ? true : data.isActive } });
    } else {
      const max = await db.stageStatus.aggregate({ where: { module, stage }, _max: { sortOrder: true } });
      await db.stageStatus.create({ data: { ...data, module, stage, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    }
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "StageStatus", entityId: id, changes: { stage, ...data } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(config.path);
  return { ok: true, message: "Saved." };
}

export async function deleteStageStatus(id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const s = await db.stageStatus.findUnique({ where: { id }, include: { _count: { select: { changes: true, releases: true } } } });
  if (!s) return { error: "That status no longer exists." };
  if (s.systemKey) return { error: "This status is built in. Rename it instead." };
  if (s._count.changes || s._count.releases) return { error: "Records still use this status. Mark it inactive instead." };
  // Phase 404: a change workflow that lists the status, or whose steps start from or lead to it, keeps it.
  const usedBy = s.module === "CHANGE" ? (await db.changeWorkflow.findMany({ select: { name: true, flow: true } })).find((w) => flowUses(parseFlow(w.flow), id)) : null;
  if (usedBy) return { error: `The "${usedBy.name}" workflow uses this status. Mark it inactive instead.` };
  await db.stageStatus.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "StageStatus", entityId: id });
  revalidatePath(MODULES[s.module].path);
}

// Workflows ---------------------------------------------------------------------------

/** Whether a workflow's flow names a status anywhere. */
function flowUses(flow: ChangeFlow | null, statusId: string) {
  if (!flow) return false;
  const targets = flow.steps.flatMap((s) => (s.kind === "move" ? [s.to] : [s.approved, s.rejected]));
  return [...flow.statusIds, ...Object.values(flow.entry), ...flow.conditions.map((c) => c.statusId), ...flow.steps.map((s) => s.from), ...targets.map((t) => t.statusId)].includes(statusId);
}

export async function saveWorkflow(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const raw = formToObject(formData);
  const name = text(raw.name);
  if (!name) return fail("name", "Enter a name.");
  const stages = list(raw.stages);
  // Submission and close are always part of a workflow.
  const ordered = ["submission", ...stages.filter((s) => s !== "submission" && s !== "close"), "close"];
  const problem = validateWorkflowStages(ordered);
  if (problem) return fail("stages", problem);
  const kind = z.enum(["GENERAL", "EMERGENCY", "STANDARD"]).safeParse(raw.kind);
  const data = { name: name.slice(0, 100), description: text(raw.description).slice(0, 500) || null, kind: kind.success ? kind.data : "GENERAL" as const, stages: ordered, isActive: raw.isActive === "on" };
  try {
    if (id) {
      // Changes in a stage that is being removed would be stranded.
      const stranded = await db.change.count({ where: { workflowId: id, completedAt: null, isDeleted: false, stage: { notIn: ordered } } });
      if (stranded) return fail("stages", `${stranded} open change(s) are in a stage you removed. Move them first.`);
      // Phase 404: the workflow's own statuses and steps must still fit its stages.
      const flow = parseFlow((await db.changeWorkflow.findUnique({ where: { id }, select: { flow: true } }))?.flow);
      const unfit = flow ? flowProblem(flow, ordered, await flowStatuses(), (await flowRoleOptions()).map((r) => r.value)) : null;
      if (unfit) return fail("stages", `This workflow's steps need the stages it has. ${unfit}`);
      await db.changeWorkflow.update({ where: { id }, data });
    } else {
      await db.changeWorkflow.create({ data });
    }
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ChangeWorkflow", entityId: id, changes: data });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/change-workflows");
  redirect("/admin/change-workflows");
}

// CABs ------------------------------------------------------------------------------------

export async function saveCab(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const raw = formToObject(formData);
  const name = text(raw.name);
  if (!name) return fail("name", "Enter a name.");
  const memberIds = [...new Set(list(raw.memberIds).filter(Boolean))];
  const valid = await db.user.findMany({ where: { id: { in: memberIds }, isActive: true }, select: { id: true } });
  const data = { name: name.slice(0, 100), description: text(raw.description).slice(0, 500) || null, isActive: raw.isActive === "on" };
  try {
    await db.$transaction(async (tx) => {
      const cab = id ? await tx.cab.update({ where: { id }, data }) : await tx.cab.create({ data });
      await tx.cabMember.deleteMany({ where: { cabId: cab.id } });
      if (valid.length) await tx.cabMember.createMany({ data: valid.map((u) => ({ cabId: cab.id, userId: u.id })) });
    });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "Cab", entityId: id, changes: { ...data, members: valid.length } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/cabs");
  redirect("/admin/cabs");
}

// Windows ---------------------------------------------------------------------------------

const WindowSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(100),
  description: z.string().max(500).optional(),
  kind: z.enum(["FREEZE", "MAINTENANCE"]),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, { error: "Pick a start date and time." }),
  durationHours: z.coerce.number().min(0.25, { error: "At least 15 minutes." }).max(24 * 60),
  recurrence: z.enum(["NONE", "DAILY", "WEEKLY", "MONTHLY"]),
  interval: z.coerce.number().int().min(1).max(52).default(1),
  until: z.string().optional(),
  timeZone: z.string().min(1),
});

export async function saveWindow(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const raw = formToObject(formData);
  const parsed = WindowSchema.safeParse(raw);
  if (!parsed.success) return { error: "Check the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  const p = parsed.data;
  const start = DateTime.fromISO(p.start, { zone: p.timeZone });
  if (!start.isValid) return fail("timeZone", "Unknown time zone.");
  const until = p.until ? DateTime.fromISO(p.until, { zone: p.timeZone }) : null;
  if (until && (!until.isValid || until < start.startOf("day"))) return fail("until", "The end date must be on or after the start.");
  const weekdays = list(raw.weekdays).map(Number).filter((n) => n >= 1 && n <= 7);
  const data = {
    name: p.name,
    description: p.description?.trim() || null,
    kind: p.kind,
    startsAt: start.toJSDate(),
    durationMinutes: Math.round(p.durationHours * 60),
    recurrence: p.recurrence,
    interval: p.interval,
    weekdays: p.recurrence === "WEEKLY" ? weekdays : [],
    until: until ? until.toJSDate() : null,
    timeZone: p.timeZone,
    changeTypeIds: list(raw.changeTypeIds).filter(Boolean),
    isActive: raw.isActive === "on",
  };
  try {
    if (id) await db.changeWindow.update({ where: { id }, data });
    else await db.changeWindow.create({ data });
    await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "ChangeWindow", entityId: id, changes: { ...data, startsAt: data.startsAt.toISOString(), until: data.until?.toISOString() ?? null } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath("/admin/change-windows");
  redirect("/admin/change-windows");
}

export async function deleteWindow(id: string): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  await db.changeWindow.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "ChangeWindow", entityId: id });
  revalidatePath("/admin/change-windows");
  redirect("/admin/change-windows");
}

// Phase 404: the Standard change request workflow, and a workflow's own steps ---------------

/** Adds the Standard change request workflow with its statuses, for one change type when picked. */
export async function addStandardFlow(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  let result: Awaited<ReturnType<typeof installStandardChangeFlow>>;
  try {
    result = await installStandardChangeFlow({ changeTypeId: text(formData.get("changeTypeId")) || null });
  } catch (err) {
    return err instanceof StandardFlowError ? { error: err.message } : dbErrorToState(err);
  }
  if (result.state === "exists") return { error: `A workflow named "${STANDARD_FLOW_NAME}" is already there.` };
  await audit({ actorId: admin.id, action: "create", entityType: "ChangeWorkflow", entityId: result.workflowId, changes: { name: STANDARD_FLOW_NAME, statusesAdded: result.createdStatusIds.length, changeType: result.changeType } });
  revalidatePath("/admin/change-workflows");
  revalidatePath("/admin/change-statuses");
  redirect(`/admin/change-workflows/${result.workflowId}?added=1`);
}

/**
 * Saves what Setup may change on a workflow's steps: what a condition asks for, whether a move
 * runs by itself or waits to be confirmed, and who an approval asks, under which rule.
 */
export async function saveWorkflowFlow(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin(AREA);
  const wf = await db.changeWorkflow.findUnique({ where: { id } });
  const flow = parseFlow(wf?.flow);
  if (!wf || !flow) return { error: "This workflow has no steps to change." };
  const all = (name: string) => formData.getAll(name).map(String);
  const roles = (await flowRoleOptions()).map((r) => r.value);
  const next: ChangeFlow = {
    ...flow,
    conditions: flow.conditions.map((c) => ({
      ...c,
      name: text(formData.get(`condition.${c.statusId}.name`)).slice(0, 200) || c.name,
      fields: FLOW_FIELDS.map((f) => f.key).filter((k) => all(`condition.${c.statusId}.fields`).includes(k)),
    })),
    steps: flow.steps.map((s) => {
      if (s.kind === "move") return { ...s, trigger: formData.get(`step.${s.id}.trigger`) === "manual" ? ("manual" as const) : ("auto" as const) };
      const rule = z.enum(["ANYONE", "EVERYONE", "FIRST_RESPONSE"]).safeParse(formData.get(`step.${s.id}.rule`));
      return { ...s, name: text(formData.get(`step.${s.id}.name`)).slice(0, 100) || s.name, roles: roles.filter((r) => all(`step.${s.id}.roles`).includes(r)), rule: rule.success ? rule.data : s.rule };
    }),
  };
  const empty = next.steps.find((s) => s.kind === "approval" && !s.roles.length);
  if (empty?.kind === "approval") return fail(`step.${empty.id}.roles`, `Pick at least one role for ${empty.name}.`);
  const problem = parseFlow(next) ? flowProblem(next, wf.stages, await flowStatuses(), roles) : "Check the values.";
  if (problem) return { error: problem };
  await db.changeWorkflow.update({ where: { id }, data: { flow: next } });
  await audit({ actorId: admin.id, action: "update", entityType: "ChangeWorkflow", entityId: id, changes: { conditions: next.conditions, steps: next.steps } });
  revalidatePath(`/admin/change-workflows/${id}`);
  return { ok: true, message: "Saved." };
}
