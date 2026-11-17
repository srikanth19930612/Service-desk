// Closure rules (Setup > Closure rules): what must be true before a record is completed.
// The lists of fields an admin can make mandatory live here, with how to tell whether a
// record has each one; the services call the check functions when a person completes a
// record (requests, problems) or leaves a stage (changes, releases). Automation is never held
// back by these rules, the same way it is not held back by mandatory additional fields.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { parseItems } from "@/lib/requests/checklists";
import { getSetting, type SettingValue } from "@/lib/settings";

type Tx = Prisma.TransactionClient | typeof db;
type Field = { key: string; label: string };

const has = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";

// Requests ---------------------------------------------------------------------------------

export const REQUEST_CLOSE_FIELDS: Field[] = [
  { key: "modeId", label: "Mode" },
  { key: "levelId", label: "Level" },
  { key: "groupId", label: "Group" },
  { key: "technicianId", label: "Technician" },
  { key: "categoryId", label: "Category" },
  { key: "subCategoryId", label: "Sub category" },
  { key: "itemId", label: "Item" },
  { key: "priorityId", label: "Priority" },
  { key: "urgencyId", label: "Urgency" },
  { key: "impactId", label: "Impact" },
  { key: "requestTypeId", label: "Request type" },
  { key: "description", label: "Description" },
  { key: "worklog", label: "Worklog (time spent)" },
  { key: "attachments", label: "Attachments" },
];

/**
 * Field errors for completing a request, from the closure rules beyond the basic ones in
 * `closure` (resolution, closure code, category, tasks). `values` is the request as it will be
 * saved; `custom` its additional-field values; `closing` whether the new status is Closed.
 */
export async function requestCloseErrors(
  tx: Tx,
  requestId: string,
  values: Record<string, unknown>,
  custom: Record<string, unknown>,
  closing: boolean,
  rules?: SettingValue<"closureRules">["request"],
) {
  const r = rules ?? (await getSetting("closureRules", tx)).request;
  const errors: Record<string, string[]> = {};
  const needed = new Set(r.requiredFields);
  for (const f of REQUEST_CLOSE_FIELDS) {
    if (!needed.has(f.key)) continue;
    let ok: boolean;
    if (f.key === "worklog") ok = (await tx.worklog.count({ where: { requestId } })) > 0;
    else if (f.key === "attachments") ok = (await tx.attachment.count({ where: { requestId } })) > 0;
    else ok = has(values[f.key]);
    if (!ok) errors[f.key === "worklog" || f.key === "attachments" ? "statusId" : f.key] = [`${f.label} is needed before completing the request.`];
  }
  for (const key of needed) {
    if (!key.startsWith("cf.")) continue;
    const v = custom[key.slice(3)];
    if (!has(v) || (Array.isArray(v) && v.length === 0)) errors[key] = ["Needed before completing the request."];
  }
  if (r.checklistsDone) {
    const lists = await tx.requestChecklist.findMany({ where: { requestId }, select: { items: true } });
    if (lists.some((l) => parseItems(l.items).some((i) => !i.done))) errors.statusId = [...(errors.statusId ?? []), "Finish every checklist first."];
  }
  if (closing && r.requireClosureComments && !has(values.closureComments)) errors.closureComments = ["Add closure comments before closing."];
  return Object.keys(errors).length ? errors : null;
}

// Problems ---------------------------------------------------------------------------------

export const PROBLEM_CLOSE_FIELDS: Field[] = [
  { key: "resolution", label: "Resolution" },
  { key: "rootCause", label: "Root cause" },
  { key: "workaround", label: "Workaround" },
  { key: "symptoms", label: "Symptoms" },
  { key: "impactDetails", label: "Impact details" },
  { key: "description", label: "Description" },
  { key: "categoryId", label: "Category" },
  { key: "subCategoryId", label: "Sub category" },
  { key: "itemId", label: "Item" },
  { key: "servicesAffected", label: "Services affected" },
  { key: "impactId", label: "Impact" },
  { key: "urgencyId", label: "Urgency" },
  { key: "priorityId", label: "Priority" },
  { key: "technicianId", label: "Technician" },
  { key: "groupId", label: "Group" },
  { key: "reportedById", label: "Reported by" },
  { key: "assets", label: "Assets involved" },
  { key: "cis", label: "CIs involved" },
  { key: "worklog", label: "Worklog (time spent)" },
];

/** Field errors for resolving or closing a problem (`values` is the problem as it will be saved). */
export async function problemCloseErrors(tx: Tx, problemId: string, values: Record<string, unknown>, closing: boolean) {
  const r = (await getSetting("closureRules", tx)).problem;
  const errors: Record<string, string[]> = {};
  const push = (k: string, m: string) => (errors[k] = [...(errors[k] ?? []), m]);
  for (const f of PROBLEM_CLOSE_FIELDS) {
    if (!r.requiredFields.includes(f.key)) continue;
    let ok: boolean;
    if (f.key === "assets") ok = (await tx.problemAsset.count({ where: { problemId } })) > 0;
    else if (f.key === "cis") ok = (await tx.problemCi.count({ where: { problemId } })) > 0;
    else if (f.key === "worklog") ok = (await tx.timeEntry.count({ where: { problemId } })) > 0;
    else ok = has(values[f.key]);
    if (!ok) push(["assets", "cis", "worklog"].includes(f.key) ? "status" : f.key, `${f.label} is needed before closing the problem.`);
  }
  if (r.tasksClosed && (await tx.workTask.count({ where: { problemId, status: { notIn: ["COMPLETED", "CANCELED"] } } })) > 0) push("status", "Complete or cancel the problem's tasks first.");
  const changes = r.needChange || r.changesClosed ? await tx.changeProblemLink.findMany({ where: { problemId }, select: { change: { select: { completedAt: true, isDeleted: true } } } }) : [];
  const live = changes.filter((c) => !c.change.isDeleted);
  if (r.needChange && live.length === 0) push("status", "Associate at least one change first.");
  if (r.changesClosed && live.some((c) => !c.change.completedAt)) push("status", "Close the associated changes first.");
  if (r.needRequest && (await tx.request.count({ where: { problemId, isDeleted: false } })) === 0) push("status", "Associate at least one request first.");
  if (closing && r.requireClosureComments && !has(values.closureComments)) push("closureComments", "Add closure comments before closing.");
  return Object.keys(errors).length ? errors : null;
}

// Changes and releases: per stage ------------------------------------------------------------

const STAGE_NOTE: Field = { key: "stageNote", label: "Stage notes" };

/** Fields each change stage can make mandatory before the change leaves it. */
export const CHANGE_STAGE_FIELDS: Record<string, Field[]> = {
  submission: [
    { key: "categoryId", label: "Category" },
    { key: "subCategoryId", label: "Sub category" },
    { key: "itemId", label: "Item" },
    { key: "changeTypeId", label: "Change type" },
    { key: "urgencyId", label: "Urgency" },
    { key: "priorityId", label: "Priority" },
    { key: "impactId", label: "Impact" },
    { key: "riskId", label: "Change risk" },
    { key: "servicesAffected", label: "Services affected" },
    { key: "assets", label: "Assets involved" },
    { key: "reasonId", label: "Reason for change" },
  ],
  planning: [
    { key: "rolloutPlan", label: "Rollout plan" },
    { key: "backoutPlan", label: "Backout plan" },
    { key: "impactDetails", label: "Impact details" },
    { key: "checklist", label: "Checklist" },
    { key: "scheduledStart", label: "Scheduled start" },
    { key: "scheduledEnd", label: "Scheduled end" },
    { key: "downtimeTypeId", label: "Downtime type" },
  ],
  cab: [STAGE_NOTE],
  implementation: [{ key: "worklog", label: "Worklog (time spent)" }, STAGE_NOTE],
  uat: [STAGE_NOTE],
  release: [STAGE_NOTE],
  review: [STAGE_NOTE],
  close: [
    { key: "closureCodeId", label: "Closure code" },
    { key: "closureComments", label: "Closure comments" },
  ],
};

export const RELEASE_STAGE_FIELDS: Record<string, Field[]> = {
  submission: [
    { key: "categoryId", label: "Category" },
    { key: "subCategoryId", label: "Sub category" },
    { key: "itemId", label: "Item" },
    { key: "typeId", label: "Release type" },
    { key: "urgencyId", label: "Urgency" },
    { key: "priorityId", label: "Priority" },
    { key: "impactId", label: "Impact" },
    { key: "servicesAffected", label: "Services affected" },
    { key: "assets", label: "Assets involved" },
    { key: "scheduledStart", label: "Scheduled start" },
    { key: "scheduledEnd", label: "Scheduled end" },
  ],
  // Phase 201: Impact details and Checklist, in the reference's order.
  planning: [{ key: "impactDetails", label: "Impact details" }, { key: "rolloutPlan", label: "Rollout plan" }, { key: "backoutPlan", label: "Backout plan" }, { key: "checklist", label: "Checklist" }, STAGE_NOTE],
  development: [STAGE_NOTE],
  testing: [STAGE_NOTE],
  uat: [STAGE_NOTE],
  deployment: [{ key: "worklog", label: "Worklog (time spent)" }, STAGE_NOTE],
  training: [STAGE_NOTE],
  review: [STAGE_NOTE],
  closure: [
    { key: "closureCodeId", label: "Closure code" },
    { key: "closureComments", label: "Closure comments" },
  ],
};

/**
 * What still blocks a change or release from leaving `stage` (or completing, for the last
 * stage): one message per missing field, or null.
 */
export async function stageExitErrors(tx: Tx, kind: "change" | "release", record: Record<string, unknown> & { id: string; stageNotes?: unknown }, stage: string) {
  const all = await getSetting("closureRules", tx);
  const rule = (kind === "change" ? all.change : all.release)[stage];
  if (!rule?.fields.length) return null;
  const fields = (kind === "change" ? CHANGE_STAGE_FIELDS : RELEASE_STAGE_FIELDS)[stage] ?? [];
  const missing: string[] = [];
  for (const f of fields) {
    if (!rule.fields.includes(f.key)) continue;
    let ok: boolean;
    if (f.key === "assets") ok = (kind === "change" ? await tx.changeAsset.count({ where: { changeId: record.id } }) : await tx.releaseAsset.count({ where: { releaseId: record.id } })) > 0;
    else if (f.key === "worklog") ok = (await tx.timeEntry.count({ where: kind === "change" ? { changeId: record.id } : { releaseId: record.id } })) > 0;
    else if (f.key === "stageNote") ok = has(((record.stageNotes as Record<string, string> | null) ?? {})[stage]);
    else ok = has(record[f.key]);
    if (!ok) missing.push(f.label);
  }
  return missing.length ? missing : null;
}
