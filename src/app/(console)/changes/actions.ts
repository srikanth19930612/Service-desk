"use server";

import { zoneOf } from "@/lib/time";
import { readRecordFieldInput } from "@/lib/record-fields";
import { fromLocalInput } from "@/lib/local-time";
import { deleteChangeDowntime, saveChangeDowntime } from "@/lib/changes/downtimes";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { changeWhereFor, oneChangeWhere } from "@/lib/changes/scope";
import { involvedWithin, readInvolved } from "@/lib/involved";
import {
  advanceStage,
  approveChangeStage,
  cancelChange,
  castVote,
  ChangeError,
  createChange,
  linkProblem,
  linkRequest,
  restoreChange,
  saveStageNote,
  saveChangeStageSchedule,
  sendBack,
  setStatus,
  trashChange,
  unlinkProblem,
  unlinkRequest,
  updateChange,
  type ChangeActor,
  type ChangePatch,
} from "@/lib/changes/service";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { oneProblemWhere, problemWhereFor } from "@/lib/problems/scope";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { checkModuleFormRules } from "@/lib/form-rule-modules";
import { copyChange } from "@/lib/copy-records";
import { linkChanges, unlinkChanges } from "@/lib/record-links";
import { checkFormFiles, formFiles, formRemovals, saveWithFormFiles } from "@/lib/record-attachments";
import { readRoleHolders, stageRights } from "@/lib/stage-roles";
import { trailingRecordNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { pageMark, seenOptions, skipStale } from "@/lib/edit-collisions";

const actorOf = (u: CurrentUser): ChangeActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof ChangeError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

const DATE_KEYS = new Set(["scheduledStart", "scheduledEnd", "downtimeStart", "downtimeEnd", "nextReviewAt"]);
const ROLE_KEYS = ["ownerId", "managerId", "implementerId", "reviewerId", "lineManagerId", "uatOwnerId", "approverId", "groupId"];

/** Fields present in the form; empty strings become null, dates are parsed. */
function readPatch(formData: FormData, keys: readonly string[], zone?: string): ChangePatch {
  const raw = formToObject(formData);
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (k === "retrospective") {
      if ("retrospectivePresent" in raw) out.retrospective = raw.retrospective === "on";
      continue;
    }
    if (!(k in raw)) continue;
    const v = String(raw[k] ?? "");
    out[k] = v === "" ? null : DATE_KEYS.has(k) ? fromLocalInput(v, zone) : v;
  }
  return out as ChangePatch;
}

const FORM_KEYS = [
  "title", "description", "changeTypeId", "workflowId", "priorityId", "impactId", "urgencyId", "riskId", "reasonId", "siteId", "groupId",
  "categoryId", "subCategoryId", "itemId", "servicesAffected", "retrospective", "requesterId", "ownerId", "managerId", "implementerId",
  "reviewerId", "lineManagerId", "uatOwnerId", "approverId", "cabId", "scheduledStart", "scheduledEnd", "downtimeStart", "downtimeEnd", "downtimeTypeId",
] as const;
const PLAN_KEYS = ["impactDetails", "rolloutPlan", "backoutPlan", "checklist"] as const;
const CLOSURE_KEYS = ["closureCodeId", "closureComments"] as const;

/**
 * The change when the person may do `action` on it. Editing also needs their change roles to
 * allow editing `stage` (default: the current one; Setup > Change roles).
 */
async function guard(user: CurrentUser, id: string, action: string, stage?: string) {
  const where = oneChangeWhere(user, action, id);
  const c = where ? await db.change.findFirst({ where, select: { id: true, number: true } }) : null;
  if (!c || action !== "edit") return c;
  const rights = await stageRights(user, "CHANGE", id);
  return rights?.canEdit(stage ?? rights.stage) ? c : null;
}

export async function saveChange(id: string | null, fromRequestId: string | null, templateId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // Phase 194: the form's files, checked before anything is saved.
  const files = formFiles(formData);
  const removals = formRemovals(formData);
  const fileError = await checkFormFiles(user, "change", id, files, removals);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  // Form rules: fill-ins go into the form data, missing mandatory fields come back as errors.
  const ruleTemplate = id ? ((await db.change.findUnique({ where: { id }, select: { templateId: true } }))?.templateId ?? null) : templateId;
  const ruleErrors = await checkModuleFormRules("CHANGE", ruleTemplate, !id, formData);
  if (ruleErrors) return { error: "Fill in the required fields.", fieldErrors: ruleErrors };
  const patch = readPatch(formData, FORM_KEYS, zoneOf(user));
  Object.assign(patch, await readInvolved(formData, user));
  // Custom change roles; giving them is assigning work, like the built-in ones.
  const roles = readRoleHolders(formData);
  // Freeze and maintenance conflicts are shown on the change page itself.
  let number: number;
  try {
    if (id) {
      const c = await guard(user, id, "edit");
      if (!c) return { error: "You cannot edit this change." };
      if (!can(user, "changes", "assign")) {
        const current = await db.change.findUniqueOrThrow({ where: { id }, select: Object.fromEntries(ROLE_KEYS.map((k) => [k, true])) as Record<string, true> });
        // Phase 334: roles someone gave after the page was drawn are left as they are.
        await skipStale("Change", id, pageMark(formData), patch as Record<string, unknown>, current as Record<string, unknown>, ROLE_KEYS);
        const changed = ROLE_KEYS.filter((k) => k in patch && (patch as Record<string, unknown>)[k] !== (current as Record<string, unknown>)[k]);
        const holders = await db.changeRoleHolder.findMany({ where: { changeId: id }, select: { roleId: true, userId: true } });
        const customChanged = Object.entries(roles ?? {}).some(([roleId, userId]) => (holders.find((h) => h.roleId === roleId)?.userId ?? null) !== userId);
        if (changed.length || customChanged) return { error: "You cannot change who works on this change." };
      }
      const saved = await saveWithFormFiles(
        user,
        "change",
        files,
        removals,
        // Phase 274: a page opened before someone else's change asks before putting their values back.
        () => updateChange(id, patch, actorOf(user), { canChooseWorkflow: can(user, "changes", "approve"), custom: readRecordFieldInput(formData), roles, ...seenOptions(formData, user), involvedWithin: involvedWithin(user) }),
        (r) => r.change.id,
      );
      number = saved.change.number;
    } else {
      // Phase 364: a requester may hold changes.create (they raise changes on the portal's short
      // form). This form, with its owner, template, workflow and roles, stays a technician's.
      if (user.userType !== "TECHNICIAN" || !can(user, "changes", "create")) return { error: "You cannot create changes." };
      if (fromRequestId) {
        const w = oneRequestWhere(user, "view", fromRequestId);
        if (!w || !(await db.request.findFirst({ where: w, select: { id: true } }))) fromRequestId = null;
      }
      // Started from a problem the person may still see (Phase 139): linked to it.
      const fromProblemId = String(formData.get("fromProblemId") ?? "");
      const problemWhere = fromProblemId ? oneProblemWhere(user, "view", fromProblemId) : null;
      const fromProblem = problemWhere ? await db.problem.findFirst({ where: { AND: [problemWhere, { isDeleted: false }] }, select: { id: true } }) : null;
      const created = (
        await saveWithFormFiles(
          user,
          "change",
          files,
          [],
          () =>
            createChange({ ...patch, title: String(patch.title ?? "") }, actorOf(user), {
              fromRequestId: fromRequestId ?? undefined,
              templateId,
              canChooseWorkflow: can(user, "changes", "approve"),
              custom: readRecordFieldInput(formData),
              roles: can(user, "changes", "assign") ? roles : undefined,
            }),
          (r) => r.change.id,
        )
      ).change;
      number = created.number;
      if (fromProblem) await linkProblem(created.id, fromProblem.id, actorOf(user));
    }
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/changes");
  redirect(`/changes/${number}`);
}

export async function savePlan(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit", "planning");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await updateChange(id, readPatch(formData, PLAN_KEYS, zoneOf(user)), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Plan saved." };
}

export async function saveClosure(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit", "close");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await updateChange(id, readPatch(formData, CLOSURE_KEYS, zoneOf(user)), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Saved." };
}

/** Phase 207: one of the change's own downtimes (Planning > Downtime schedule), for people who may edit its Planning stage. */
export async function saveChangeDowntimeAction(id: string, downtimeId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit", "planning");
  if (!c) return { error: "You cannot edit this change." };
  const s = (k: string) => String(formData.get(k) ?? "").trim();
  const when = (k: string) => (s(k) ? fromLocalInput(s(k), zoneOf(user)) : (undefined as never));
  try {
    await saveChangeDowntime(
      id,
      downtimeId,
      { description: s("description"), typeId: s("typeId") || null, scheduledStart: when("scheduledStart"), scheduledEnd: when("scheduledEnd"), ciIds: formData.getAll("ciIds").map(String).filter(Boolean), servicesAffected: s("servicesAffected") || null },
      actorOf(user),
    );
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: downtimeId ? "Downtime saved." : "Downtime added." };
}

export async function deleteChangeDowntimeAction(id: string, downtimeId: string): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit", "planning");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await deleteChangeDowntime(id, downtimeId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Downtime deleted." };
}

/** Phase 205: the Review stage's Next review on, for people who may edit that stage. */
export async function saveNextReviewAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit", "review");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await updateChange(id, readPatch(formData, ["nextReviewAt"], zoneOf(user)), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Saved." };
}

/** Phase 205: a stage's own schedule (UAT, and the Release stage's actual dates), for people who may edit that stage. */
export async function saveChangeStageScheduleAction(id: string, stage: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit", stage);
  if (!c) return { error: "You cannot edit this change." };
  const when = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return v ? fromLocalInput(v, zoneOf(user)) : null;
  };
  try {
    await saveChangeStageSchedule(id, stage, { scheduledStart: when("scheduledStart"), scheduledEnd: when("scheduledEnd"), actualStart: when("actualStart"), actualEnd: when("actualEnd") }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Schedule saved." };
}

export async function saveStageNoteAction(id: string, stage: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit", stage);
  if (!c) return { error: "You cannot edit this change." };
  try {
    await saveStageNote(id, stage, String(formData.get("note") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Saved." };
}

export async function setStatusAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  const statusId = String(formData.get("statusId") ?? "");
  const status = await db.stageStatus.findUnique({ where: { id: statusId }, select: { systemKey: true } });
  if ((status?.systemKey === "close.completed" || status?.systemKey === "close.cancelled") && !can(user, "changes", "close")) {
    return { error: "You cannot close changes." };
  }
  try {
    // Phase 404: a status whose workflow step closes the change takes the right to close changes too.
    await setStatus(id, statusId, String(formData.get("comment") ?? "").trim() || null, actorOf(user), undefined, { mayClose: can(user, "changes", "close") });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Status updated." };
}

export async function advanceAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await advanceStage(id, String(formData.get("comment") ?? "").trim() || null, actorOf(user), { mayClose: can(user, "changes", "close") });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Moved to the next stage." };
}

/**
 * Signs off the current stage. Anyone holding a role that may approve it can, from the change
 * or from My approvals (where people who are not technicians sign off).
 */
export async function approveChangeStageAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await db.change.findFirst({ where: { id, isDeleted: false }, select: { number: true } });
  if (!c) return { error: "That change no longer exists." };
  try {
    await approveChangeStage(id, String(formData.get("comment") ?? "").trim() || null, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  revalidatePath("/approvals");
  return { ok: true, message: "Stage signed off." };
}

export async function sendBackAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await sendBack(id, String(formData.get("target") ?? ""), String(formData.get("comment") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Sent back." };
}

export async function cancelAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c || !can(user, "changes", "close")) return { error: "You cannot cancel this change." };
  try {
    await cancelChange(id, String(formData.get("comment") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Change cancelled." };
}

export async function trashChangeAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "delete");
  if (!c) return { error: "You cannot delete this change." };
  await trashChange(id, actorOf(user));
  revalidatePath("/changes");
  redirect("/changes");
}

export async function restoreChangeAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const scope = changeWhereFor(user, "delete");
  const c = scope ? await db.change.findFirst({ where: { ...scope, isDeleted: true, id }, select: { number: true } }) : null;
  if (!c) return { error: "You cannot restore this change." };
  await restoreChange(id, actorOf(user));
  revalidatePath("/changes");
  redirect(`/changes/${c.number}`);
}

/** The Assign popover of the change page: the change owner and the group. */
export async function assignChangeAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  // The same rule as the edit form: changing who works on a change needs the assign permission.
  if (!can(user, "changes", "assign")) return { error: "You cannot change who works on this change." };
  try {
    await updateChange(id, readPatch(formData, ["ownerId", "groupId"], zoneOf(user)), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Assigned." };
}

/**
 * Phase 307: Pick up on the change's page, as in the reference: the person becomes the change owner
 * while the change has none; one someone else took since the page was drawn is refused (Phase 306).
 */
export async function pickUpChangeAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c || !can(user, "changes", "assign")) return { error: "You cannot pick up this change." };
  try {
    await updateChange(id, { ownerId: user.id }, actorOf(user), { pickUp: true });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
}

const BULK_LIMIT = 100;

/** "" leaves a field as it is, "none" clears it, anything else is the new value. */
function bulkValue(formData: FormData, key: string): string | null | undefined {
  const v = String(formData.get(key) ?? "");
  return v === "" ? undefined : v === "none" ? null : v;
}

/**
 * The list toolbar's actions on the ticked changes (op: trash, restore, pickup or assign). Each
 * change is checked the way its own page's action checks it; changes that fail are skipped.
 */
export async function bulkChangeAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: "Select at least one change." };
  if (ids.length > BULK_LIMIT) return { error: `Select at most ${BULK_LIMIT} changes at a time.` };
  const op = String(formData.get("op") ?? "");
  const actor = actorOf(user);
  if (op === "close") return bulkClose(user, ids, formData);

  let scope: Prisma.ChangeWhereInput | null;
  let apply: (id: string) => Promise<unknown>;
  if (op === "trash") {
    scope = changeWhereFor(user, "delete");
    apply = (id) => trashChange(id, actor);
  } else if (op === "restore") {
    const deleteScope = changeWhereFor(user, "delete");
    scope = deleteScope ? { ...deleteScope, isDeleted: true } : null;
    apply = (id) => restoreChange(id, actor);
  } else if (op === "pickup" || op === "assign") {
    // Like the change page: the edit scope, plus the assign permission to change who works on it.
    scope = can(user, "changes", "assign") ? changeWhereFor(user, "edit") : null;
    let patch: ChangePatch = { ownerId: user.id };
    if (op === "assign") {
      const ownerId = bulkValue(formData, "ownerId");
      const groupId = bulkValue(formData, "groupId");
      if (ownerId === undefined && groupId === undefined) return { error: "Choose a change owner or a group." };
      patch = { ...(ownerId !== undefined ? { ownerId } : {}), ...(groupId !== undefined ? { groupId } : {}) };
    }
    // Phase 306: Pick up takes the changes without an owner only.
    apply = (id) => updateChange(id, patch, actor, { pickUp: op === "pickup" });
  } else {
    return { error: "Choose an action." };
  }

  const allowed = scope ? await db.change.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } }) : [];
  let done = 0;
  let firstError: string | undefined;
  for (const { id } of allowed) {
    try {
      await apply(id);
      done++;
    } catch (err) {
      if (!(err instanceof ChangeError)) throw err;
      firstError ??= err.message;
    }
  }
  revalidatePath("/changes");
  if (!done) return { error: firstError ?? "You cannot change the selected changes." };
  const skipped = ids.length - done;
  return { ok: true, message: `${done} change(s) updated.${skipped ? ` ${skipped} could not be changed${firstError ? `: ${firstError}` : "."}` : ""}` };
}

/**
 * Close on the list: each selected change, one at a time, through the same checks as its own page
 * (edit scope, change roles for its stage, the close permission). Completed is for changes already
 * in the Close stage (tasks, closure code and closure rules are checked); Cancelled is for any open
 * change and needs a comment. The closure code and comments are written with the close, or not at
 * all. Each change that is not closed is named with the reason.
 */
async function bulkClose(user: CurrentUser, ids: string[], formData: FormData): Promise<FormState> {
  if (!can(user, "changes", "close")) return { error: "You cannot close changes." };
  const as = String(formData.get("closeAs") ?? "");
  if (as !== "completed" && as !== "cancelled") return { error: "Choose Completed or Cancelled." };
  const comment = String(formData.get("closeComment") ?? "").trim();
  if (as === "cancelled" && !comment) return { error: "Say why the changes are cancelled (Status comment)." };
  const code = String(formData.get("closureCodeId") ?? "");
  const comments = String(formData.get("closureComments") ?? "").trim();
  // Left empty, the closure code and comments stay as each change has them.
  const closure = { ...(code ? { closureCodeId: code } : {}), ...(comments ? { closureComments: comments } : {}) };
  const actor = actorOf(user);
  const [rows, completed, { changePrefix }] = await Promise.all([
    db.change.findMany({ where: { id: { in: ids }, isDeleted: false }, orderBy: { number: "asc" }, select: { id: true, number: true, stage: true, completedAt: true } }),
    db.stageStatus.findFirst({ where: { module: "CHANGE", systemKey: "close.completed" }, select: { id: true } }),
    getSetting("itsm"),
  ]);
  const notes: string[] = [];
  let done = 0;
  for (const c of rows) {
    const ref = `${changePrefix}${c.number}`;
    if (!(await guard(user, c.id, "edit"))) {
      notes.push(`${ref}: you cannot change it.`);
      continue;
    }
    if (c.completedAt) {
      notes.push(`${ref}: it is already closed.`);
      continue;
    }
    try {
      if (as === "completed") {
        if (c.stage !== "close" || !completed) {
          notes.push(`${ref}: it is not in its Close stage yet; move it there from its page.`);
          continue;
        }
        await setStatus(c.id, completed.id, comment || null, actor, closure);
      } else {
        await cancelChange(c.id, comment, actor, closure);
      }
      done++;
    } catch (err) {
      if (!(err instanceof ChangeError)) throw err;
      notes.push(`${ref}: ${err.message}`);
    }
  }
  const missing = ids.length - rows.length;
  if (missing) notes.push(`${missing === 1 ? "1 change no longer exists" : `${missing} changes no longer exist`}.`);
  revalidatePath("/changes");
  const verb = as === "completed" ? "completed" : "cancelled";
  if (!done) return { error: `No change was ${verb}.`, notes };
  return { ok: true, message: `${done} ${done === 1 ? "change" : "changes"} ${verb}.${notes.length ? ` ${notes.length} not:` : ""}`, notes };
}

/** Parses "INC-12", "PB-3", "#12" or "12". */
const trailingNumber = (input: string) => trailingRecordNumber(input);

export async function linkRequestAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  const number = trailingNumber(String(formData.get("request") ?? ""));
  if (!number) return { fieldErrors: { request: ["Enter a request number, such as INC-12."] } };
  const scope = requestWhereFor(user, "view");
  const request = scope ? await db.request.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } }) : null;
  if (!request) return { fieldErrors: { request: ["No request with that number that you can see."] } };
  const relation = formData.get("relation") === "CAUSED" ? "CAUSED" : "INITIATED";
  try {
    await linkRequest(id, request.id, relation, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Request linked." };
}

export async function unlinkRequestAction(id: string, requestId: string): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await unlinkRequest(id, requestId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
}

export async function linkProblemAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  const number = trailingNumber(String(formData.get("problem") ?? ""));
  if (!number) return { fieldErrors: { problem: ["Enter a problem number, such as PB-3."] } };
  const scope = problemWhereFor(user, "view");
  const problem = scope ? await db.problem.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } }) : null;
  if (!problem) return { fieldErrors: { problem: ["No problem with that number that you can see."] } };
  try {
    await linkProblem(id, problem.id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Problem linked." };
}

export async function unlinkProblemAction(id: string, problemId: string): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await unlinkProblem(id, problemId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
}

/** CAB vote, from the approvals page. Authorised by being a voter in the current round. */
export async function castVoteAction(voteId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const decision = formData.get("decision") === "REJECTED" ? "REJECTED" : "APPROVED";
  try {
    await castVote(voteId, decision, String(formData.get("comment") ?? "").trim() || null, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/approvals");
  return { ok: true, message: "Decision recorded." };
}

// Phase 35: linked changes and copying ----------------------------------------------------

// Phase 140: linked changes are a parent and its children. The person edits this change and
// sees the other one; the comment goes into the history of both.
export async function linkParentChangeAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  const number = trailingNumber(String(formData.get("parent") ?? ""));
  if (!number) return { fieldErrors: { parent: ["Enter a change number, such as CH-4."] } };
  const scope = changeWhereFor(user, "view");
  const other = scope ? await db.change.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!other) return { fieldErrors: { parent: ["No change with that number that you can see."] } };
  try {
    await linkChanges(other.id, id, actorOf(user), { comment: String(formData.get("comment") ?? ""), field: "parent" });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Parent change linked." };
}

/** One or more child changes, by number ("CH-4, CH-7"). Those linked before a refusal stay linked. */
export async function linkChildChangesAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  const raw = String(formData.get("children") ?? "").split(/[\s,;]+/).filter(Boolean);
  const numbers = [...new Set(raw.map((x) => trailingNumber(x)))];
  if (!numbers.length || numbers.some((n) => !n)) return { fieldErrors: { children: ["Enter change numbers, such as CH-4, CH-7."] } };
  const scope = changeWhereFor(user, "view");
  const found = scope ? await db.change.findMany({ where: { AND: [scope, { number: { in: numbers as number[] }, isDeleted: false }] }, select: { id: true, number: true } }) : [];
  const missing = numbers.filter((n) => !found.some((f) => f.number === n));
  if (missing.length) return { fieldErrors: { children: [`No change you can see with the number ${missing.join(", ")}.`] } };
  let done = 0;
  try {
    for (const n of numbers) {
      await linkChanges(id, found.find((f) => f.number === n)!.id, actorOf(user), { comment: String(formData.get("comment") ?? ""), field: "children" });
      done++;
    }
  } catch (err) {
    revalidatePath(`/changes/${c.number}`);
    const result = fail(err);
    return done && result && "error" in result ? { ...result, error: `${result.error} ${done} change(s) before it were linked.` } : result;
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: done === 1 ? "Child change linked." : `${done} child changes linked.` };
}

export async function unlinkChangeFromChangeAction(id: string, otherId: string): Promise<FormState> {
  const user = await requireUser();
  const c = await guard(user, id, "edit");
  if (!c) return { error: "You cannot edit this change." };
  try {
    await unlinkChanges(id, otherId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/changes/${c.number}`);
  return { ok: true, message: "Change unlinked." };
}

export async function copyChangeAction(id: string): Promise<FormState> {
  const user = await requireUser();
  // SEC-22: a requester may hold changes.create (the portal's short form); copying, like the full
  // form's create, stays a technician's.
  if (user.userType !== "TECHNICIAN") return { error: "You cannot copy this change." };
  const c = await guard(user, id, "view");
  if (!c || !can(user, "changes", "create")) return { error: "You cannot copy this change." };
  let number: number;
  try {
    number = (await copyChange(id, actorOf(user), { canChooseWorkflow: can(user, "changes", "approve") })).number;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/changes");
  redirect(`/changes/${number}`);
}
