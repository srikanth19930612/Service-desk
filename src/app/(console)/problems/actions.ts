"use server";

import { zoneOf } from "@/lib/time";
import { readRecordFieldInput } from "@/lib/record-fields";
import { fromLocalInput } from "@/lib/local-time";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { copyProblem } from "@/lib/copy-records";
import { sendProblemNotification } from "@/lib/problems/notify";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { involvedWithin, readInvolved } from "@/lib/involved";
import { PROBLEM_STATUSES } from "@/lib/problems/labels";
import { oneProblemWhere, problemWhereFor } from "@/lib/problems/scope";
import { ProblemError, createProblem, linkRequest, restoreProblem, revokeProblemLifeCycle, trashProblem, type ProblemActor, type ProblemPatch, unlinkRequest, updateProblem } from "@/lib/problems/service";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { checkModuleFormRules } from "@/lib/form-rule-modules";
import { trailingRecordNumber } from "@/lib/record-number";
import { ChangeError, linkProblem, unlinkProblem } from "@/lib/changes/service";
import { changeWhereFor } from "@/lib/changes/scope";
import { ReleaseError } from "@/lib/releases/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { linkReleaseProblem, unlinkReleaseProblem } from "@/lib/record-links";
import { checkFormFiles, formFiles, formRemovals, saveWithFormFiles } from "@/lib/record-attachments";
import { setKnownError } from "@/lib/problems/known-error";
import { pageMark, seenOptions, skipStale } from "@/lib/edit-collisions";

const actorOf = (u: CurrentUser): ProblemActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof ProblemError || err instanceof ChangeError || err instanceof ReleaseError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

/** Text fields: empty becomes null. Only keys present in the form are returned. */
function readPatch(formData: FormData, keys: string[]): ProblemPatch {
  const raw = formToObject(formData);
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (k === "knownError") {
      if ("knownErrorPresent" in raw) out.knownError = raw.knownError === "on";
      continue;
    }
    if (!(k in raw)) continue;
    const v = String(raw[k] ?? "");
    out[k] = v === "" ? null : v;
  }
  return out as ProblemPatch;
}

const DETAIL_KEYS = [
  "title", "description", "status", "reportedById", "technicianId", "groupId", "siteId", "priorityId", "impactId", "urgencyId",
  "categoryId", "subCategoryId", "itemId", "servicesAffected", "dueAt",
];
const SECTION_KEYS = {
  analysis: ["impactDetails", "rootCause", "symptoms"],
  solution: ["workaround", "resolution", "knownError", "status", "closureCodeId", "closureComments"],
  // The Assign popover of the record's action bar.
  assignment: ["technicianId", "groupId"],
} as const;
/** Who the problem is assigned to: changing it needs the right to assign. */
const ASSIGNED = SECTION_KEYS.assignment;

async function guard(user: CurrentUser, id: string, action: string) {
  const where = oneProblemWhere(user, action, id);
  return where ? db.problem.findFirst({ where, select: { id: true, number: true } }) : null;
}

export async function saveProblem(id: string | null, fromRequestId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // Phase 194: the form's files, checked before anything is saved.
  const files = formFiles(formData);
  const removals = formRemovals(formData);
  const fileError = await checkFormFiles(user, "problem", id, files, removals);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  // Form rules: fill-ins go into the form data, missing mandatory fields come back as errors.
  const ruleTemplate = id ? ((await db.problem.findUnique({ where: { id }, select: { templateId: true } }))?.templateId ?? null) : String(formData.get("templateId") ?? "") || null;
  const ruleErrors = await checkModuleFormRules("PROBLEM", ruleTemplate, !id, formData);
  if (ruleErrors) return { error: "Fill in the required fields.", fieldErrors: ruleErrors };
  const patch = readPatch(formData, DETAIL_KEYS);
  Object.assign(patch, await readInvolved(formData, user));
  if (patch.dueAt) patch.dueAt = fromLocalInput(String(patch.dueAt), zoneOf(user));
  if (patch.status && ["RESOLVED", "CLOSED", "CANCELLED"].includes(patch.status) && !can(user, "problems", "close")) {
    const current = id ? await db.problem.findUnique({ where: { id }, select: { status: true } }) : null;
    if (current?.status !== patch.status) return { error: "You cannot close problems." };
  }
  let number: number;
  try {
    if (id) {
      const p = await guard(user, id, "edit");
      if (!p) return { error: "You cannot edit this problem." };
      if (!can(user, "problems", "assign") && ("technicianId" in patch || "groupId" in patch)) {
        const current = await db.problem.findUniqueOrThrow({ where: { id }, select: { technicianId: true, groupId: true } });
        // Phase 334: an assignment someone made after the page was drawn is left as it is.
        await skipStale("Problem", id, pageMark(formData), patch as Record<string, unknown>, current, ASSIGNED);
        if (ASSIGNED.some((k) => k in patch && (patch[k] ?? null) !== current[k])) {
          return { error: "You cannot change who this problem is assigned to." };
        }
      }
      // Phase 274: a page opened before someone else's change asks before putting their values back.
      // Phase 278: links the form could not show the person stay linked.
      const options = { custom: readRecordFieldInput(formData), ...seenOptions(formData, user), involvedWithin: involvedWithin(user) };
      number = (await saveWithFormFiles(user, "problem", files, removals, () => updateProblem(id, patch, actorOf(user), options), (p) => p.id)).number;
    } else {
      if (!can(user, "problems", "create")) return { error: "You cannot create problems." };
      // The source request must be one the user may edit.
      if (fromRequestId) {
        const w = oneRequestWhere(user, "edit", fromRequestId);
        if (!w || !(await db.request.findFirst({ where: w, select: { id: true } }))) fromRequestId = null;
      }
      const templateId = String(formData.get("templateId") ?? "") || undefined;
      const created = await saveWithFormFiles(
        user,
        "problem",
        files,
        [],
        () => createProblem({ ...patch, title: String(patch.title ?? "") }, actorOf(user), { fromRequestId: fromRequestId ?? undefined, templateId, custom: readRecordFieldInput(formData) }),
        (p) => p.id,
      );
      number = created.number;
    }
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/problems");
  redirect(`/problems/${number}`);
}

export async function saveSection(id: string, section: keyof typeof SECTION_KEYS, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, id, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  if (section === "assignment" && !can(user, "problems", "assign")) return { error: "You cannot change who this problem is assigned to." };
  const patch = readPatch(formData, [...SECTION_KEYS[section]]);
  if (patch.status && ["RESOLVED", "CLOSED", "CANCELLED"].includes(patch.status) && !can(user, "problems", "close")) {
    return { error: "You cannot close problems." };
  }
  try {
    await updateProblem(id, patch, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems/${p.number}`);
  return { ok: true, message: section === "assignment" ? "Assigned." : "Saved." };
}

export async function pickUpProblem(id: string): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, id, "edit");
  if (!p || !can(user, "problems", "assign")) return { error: "You cannot pick up this problem." };
  // Phase 306: unassigned problems only; one someone else picked up since the page was drawn is refused.
  try {
    await updateProblem(id, { technicianId: user.id }, actorOf(user), { pickUp: true });
  } catch (err) {
    if (err instanceof ProblemError) return { error: err.message };
    throw err;
  }
  revalidatePath(`/problems/${p.number}`);
  return undefined;
}

export async function trashProblemAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, id, "delete");
  if (!p) return { error: "You cannot delete this problem." };
  await trashProblem(id, actorOf(user));
  revalidatePath("/problems");
  redirect("/problems");
}

export async function restoreProblemAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const scope = problemWhereFor(user, "delete");
  const p = scope ? await db.problem.findFirst({ where: { ...scope, isDeleted: true, id }, select: { number: true } }) : null;
  if (!p) return { error: "You cannot restore this problem." };
  await restoreProblem(id, actorOf(user));
  revalidatePath("/problems");
  redirect(`/problems/${p.number}`);
}

const BULK_LIMIT = 100;

/** The ticked row ids of a list's bulk form, without repeats. */
function bulkIds(formData: FormData) {
  return [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
}

/** "" leaves a field as it is, "none" clears it, anything else is the new value. */
function bulkValue(formData: FormData, key: string): string | null | undefined {
  const v = String(formData.get(key) ?? "");
  return v === "" ? undefined : v === "none" ? null : v;
}

/**
 * The list toolbar's actions on the ticked problems (op: trash, restore, pickup or assign). Each
 * problem is checked the way its own page's action checks it; problems that fail are skipped.
 */
export async function bulkProblemAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const ids = bulkIds(formData);
  if (!ids.length) return { error: "Select at least one problem." };
  if (ids.length > BULK_LIMIT) return { error: `Select at most ${BULK_LIMIT} problems at a time.` };
  const op = String(formData.get("op") ?? "");
  const actor = actorOf(user);

  let scope: Prisma.ProblemWhereInput | null;
  let apply: (id: string) => Promise<unknown>;
  if (op === "trash") {
    scope = problemWhereFor(user, "delete");
    apply = (id) => trashProblem(id, actor);
  } else if (op === "restore") {
    const deleteScope = problemWhereFor(user, "delete");
    scope = deleteScope ? { ...deleteScope, isDeleted: true } : null;
    apply = (id) => restoreProblem(id, actor);
  } else if (op === "pickup" || op === "assign") {
    // Like Pick up and Assign on the problem's page: the edit scope and the assign permission.
    scope = can(user, "problems", "assign") ? problemWhereFor(user, "edit") : null;
    let patch: ProblemPatch = { technicianId: user.id };
    if (op === "assign") {
      const technicianId = bulkValue(formData, "technicianId");
      const groupId = bulkValue(formData, "groupId");
      if (technicianId === undefined && groupId === undefined) return { error: "Choose a technician or a group." };
      patch = { ...(technicianId !== undefined ? { technicianId } : {}), ...(groupId !== undefined ? { groupId } : {}) };
    }
    // Phase 306: Pick up takes the unassigned ones only.
    apply = (id) => updateProblem(id, patch, actor, { pickUp: op === "pickup" });
  } else {
    return { error: "Choose an action." };
  }

  const allowed = scope ? await db.problem.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } }) : [];
  let done = 0;
  let firstError: string | undefined;
  for (const { id } of allowed) {
    try {
      await apply(id);
      done++;
    } catch (err) {
      if (!(err instanceof ProblemError)) throw err;
      firstError ??= err.message;
    }
  }
  revalidatePath("/problems");
  if (!done) return { error: firstError ?? "You cannot change the selected problems." };
  const skipped = ids.length - done;
  return { ok: true, message: `${done} problem(s) updated.${skipped ? ` ${skipped} could not be changed${firstError ? `: ${firstError}` : "."}` : ""}` };
}

/** Parses "INC-12", "SR-12", "#12" or "12". */
function requestNumber(input: string) {
  return trailingRecordNumber(input);
}

export async function linkRequestToProblem(problemId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, problemId, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  const number = requestNumber(String(formData.get("request") ?? ""));
  if (!number) return { fieldErrors: { request: ["Enter a request number, such as INC-12."] } };
  const scope = requestWhereFor(user, "edit");
  const request = scope ? await db.request.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } }) : null;
  if (!request) return { fieldErrors: { request: ["No request with that number that you can edit."] } };
  try {
    await linkRequest(problemId, request.id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems/${p.number}`);
  return { ok: true, message: "Request linked." };
}

export async function unlinkRequestFromProblem(problemId: string, requestId: string): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, problemId, "edit");
  const w = oneRequestWhere(user, "edit", requestId);
  if (!p || !w || !(await db.request.findFirst({ where: w, select: { id: true } }))) return { error: "You cannot change this link." };
  try {
    await unlinkRequest(problemId, requestId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems/${p.number}`);
  return undefined;
}

// Phase 139: the Associations tab. As on the change and release pages, the person edits this
// problem and sees the other record; history is written on both ends.
export async function linkChangeToProblem(problemId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, problemId, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  const number = trailingRecordNumber(String(formData.get("change") ?? ""));
  if (!number) return { fieldErrors: { change: ["Enter a change number, such as CH-3."] } };
  const scope = changeWhereFor(user, "view");
  const change = scope ? await db.change.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!change) return { fieldErrors: { change: ["No change with that number that you can see."] } };
  try {
    await linkProblem(change.id, problemId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems/${p.number}`);
  return { ok: true, message: "Change attached." };
}

export async function unlinkChangeFromProblem(problemId: string, changeId: string): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, problemId, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  try {
    await unlinkProblem(changeId, problemId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems/${p.number}`);
  return undefined;
}

/** INITIATED: a release this problem started ("Releases caused by problem"); CAUSED: the one release that caused it. */
export async function linkReleaseToProblem(problemId: string, kind: "INITIATED" | "CAUSED", _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, problemId, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  const number = trailingRecordNumber(String(formData.get("release") ?? ""));
  if (!number) return { fieldErrors: { release: ["Enter a release number, such as RL-2."] } };
  const scope = releaseWhereFor(user, "view");
  const release = scope ? await db.release.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!release) return { fieldErrors: { release: ["No release with that number that you can see."] } };
  try {
    // "Release that initiated problem" holds one release: setting it here replaces the old one.
    await linkReleaseProblem(release.id, problemId, kind === "CAUSED" ? "CAUSED" : "INITIATED", actorOf(user), { replaceCause: true });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems/${p.number}`);
  return { ok: true, message: "Release attached." };
}

export async function unlinkReleaseFromProblem(problemId: string, releaseId: string): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, problemId, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  try {
    await unlinkReleaseProblem(releaseId, problemId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems/${p.number}`);
  return undefined;
}

/** From a request page: link it to a problem by number. */
export async function linkProblemFromRequest(requestId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const rw = oneRequestWhere(user, "edit", requestId);
  const request = rw ? await db.request.findFirst({ where: rw, select: { number: true } }) : null;
  if (!request) return { error: "You cannot edit this request." };
  const number = requestNumber(String(formData.get("problem") ?? ""));
  if (!number) return { fieldErrors: { problem: ["Enter a problem number, such as PB-3."] } };
  const scope = problemWhereFor(user, "view");
  const problem = scope ? await db.problem.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } }) : null;
  if (!problem) return { fieldErrors: { problem: ["No problem with that number that you can see."] } };
  try {
    await linkRequest(problem.id, requestId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: "Linked to the problem." };
}

export async function unlinkProblemFromRequest(requestId: string): Promise<FormState> {
  const user = await requireUser();
  const rw = oneRequestWhere(user, "edit", requestId);
  const request = rw ? await db.request.findFirst({ where: rw, select: { number: true, problemId: true } }) : null;
  if (!request?.problemId) return { error: "You cannot change this link." };
  try {
    await unlinkRequest(request.problemId, requestId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return undefined;
}

/** Board move: one problem to another status, with the same checks as the details section. */
export async function moveProblemAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, id, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  const status = String(formData.get("value") ?? "");
  if (!(PROBLEM_STATUSES as readonly string[]).includes(status)) return { error: "Choose a status." };
  if (["RESOLVED", "CLOSED", "CANCELLED"].includes(status) && !can(user, "problems", "close")) return { error: "You cannot close problems." };
  try {
    await updateProblem(id, { status: status as (typeof PROBLEM_STATUSES)[number] }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/problems");
  return { ok: true, message: "Moved." };
}

/** A life-cycle move from the status band (the button's target status). */
export async function problemTransitionAction(id: string, to: string): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, id, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  if (!(PROBLEM_STATUSES as readonly string[]).includes(to)) return { error: "Choose a status." };
  if (["RESOLVED", "CLOSED", "CANCELLED"].includes(to) && !can(user, "problems", "close")) return { error: "You cannot close problems." };
  try {
    await updateProblem(id, { status: to as (typeof PROBLEM_STATUSES)[number] }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems`, "layout");
  return { ok: true, message: "Status changed." };
}

/** "Revoke life cycle": status changes on this problem are no longer limited. */
export async function revokeLifeCycleAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, id, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  try {
    await revokeProblemLifeCycle(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems`, "layout");
  return { ok: true, message: "Life cycle revoked." };
}

export async function copyProblemAction(id: string): Promise<FormState> {
  const user = await requireUser();
  // SEC-22: copying is a console action, a technician's only, whatever rights a role grants.
  if (user.userType !== "TECHNICIAN" || !(await guard(user, id, "view")) || !can(user, "problems", "create")) return { error: "You cannot copy this problem." };
  let number: number;
  try {
    number = (await copyProblem(id, actorOf(user))).number;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/problems");
  redirect(`/problems/${number}`);
}

/** Phase 197: Actions > Mark as known error (or Unmark known error), the Solution tab's tick from the menu. */
export async function knownErrorAction(id: string, on: boolean): Promise<FormState> {
  const user = await requireUser();
  let p: Awaited<ReturnType<typeof setKnownError>>;
  try {
    p = await setKnownError(user, id, on, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  if (!p) return { error: "You cannot edit this problem." };
  revalidatePath(`/problems/${p.number}`);
  return { ok: true, message: on ? "Marked as a known error." : "No longer marked as a known error." };
}

export async function notifyProblemAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = await guard(user, id, "edit");
  if (!p) return { error: "You cannot edit this problem." };
  let sent: number;
  try {
    sent = await sendProblemNotification(
      id,
      {
        audience: (String(formData.get("audience") ?? "technicians") as "technicians" | "requesters" | "addresses"),
        to: String(formData.get("to") ?? "")
          .split(/[,;\s]+/)
          .filter(Boolean),
        subject: String(formData.get("subject") ?? ""),
        message: String(formData.get("message") ?? ""),
      },
      actorOf(user),
    );
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/problems/${p.number}`);
  return { ok: true, message: `Email queued for ${sent} ${sent === 1 ? "person" : "people"}.` };
}
