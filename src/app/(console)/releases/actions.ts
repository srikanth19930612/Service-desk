"use server";

import { zoneOf } from "@/lib/time";
import { readRecordFieldInput } from "@/lib/record-fields";
import { fromLocalInput } from "@/lib/local-time";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { changeWhereFor, oneChangeWhere } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "@/lib/projects/trash";
import { formToObject, type FormState } from "@/lib/form";
import { involvedWithin, readInvolved } from "@/lib/involved";
import { oneReleaseWhere, releaseWhereFor } from "@/lib/releases/scope";
import {
  advanceRelease,
  approveReleaseStage,
  cancelRelease,
  createRelease,
  linkChange,
  ReleaseError,
  restoreRelease,
  saveReleaseStageNote,
  saveReleaseStageSchedule,
  sendBackRelease,
  setReleaseStatus,
  trashRelease,
  unlinkChange,
  updateRelease,
  type ReleaseActor,
  type ReleaseInput,
} from "@/lib/releases/service";
import { RELEASE_ROLES } from "@/lib/releases/stages";
import { checkModuleFormRules } from "@/lib/form-rule-modules";
import { oneProblemWhere, problemWhereFor } from "@/lib/problems/scope";
import { linkReleaseMilestone, linkReleaseProblem, linkReleaseProject, setParentRelease, unlinkReleaseMilestone, unlinkReleaseProblem, unlinkReleaseProject } from "@/lib/record-links";
import { checkFormFiles, formFiles, formRemovals, saveWithFormFiles } from "@/lib/record-attachments";
import { copyReleaseParts, releaseCopySource, releaseOwnFiles, storeReleaseCopyFiles } from "@/lib/copy-records";
import { fileCapProblem } from "@/lib/form-files";
import { copyFileSelection } from "@/lib/releases/file-boxes";
import { readCopyParts } from "@/lib/releases/copy-parts";
import { removeFiles } from "@/lib/storage";
import { projectWhereFor } from "@/lib/projects/service";
import { linkRelease, unlinkRelease } from "@/lib/requests/associations";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { deleteReleaseDowntime, saveReleaseDowntime } from "@/lib/releases/downtimes";
import { readRoleHolders, stageRights } from "@/lib/stage-roles";
import { trailingRecordNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { pageMark, seenOptions, skipStale } from "@/lib/edit-collisions";

const actorOf = (u: CurrentUser): ReleaseActor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof ReleaseError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

const DATE_KEYS = new Set(["scheduledStart", "scheduledEnd", "nextReviewAt"]);
const FORM_KEYS = [
  "title", "description", "typeId", "impactId", "urgencyId", "priorityId", "riskId", "reasonId", "siteId", "groupId", "categoryId", "subCategoryId", "itemId",
  "servicesAffected", ...RELEASE_ROLES.map((r) => r.field), "scheduledStart", "scheduledEnd",
];
const PLAN_KEYS = ["impactDetails", "rolloutPlan", "backoutPlan", "checklist"];
const CLOSURE_KEYS = ["closureCodeId", "closureComments"];
const ASSIGN_KEYS = ["groupId", ...RELEASE_ROLES.filter((r) => r.key !== "requester").map((r) => r.field)];

function readPatch(formData: FormData, keys: string[], zone?: string): Partial<ReleaseInput> {
  const raw = formToObject(formData);
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (!(k in raw)) continue;
    const v = String(raw[k] ?? "");
    out[k] = v === "" ? null : DATE_KEYS.has(k) ? fromLocalInput(v, zone) : v;
  }
  return out as Partial<ReleaseInput>;
}

/**
 * The release when the person may do `action` on it. Editing also needs their release roles to
 * allow editing `stage` (default: the current one; Setup > Release roles).
 */
async function guard(user: CurrentUser, id: string, action: string, stage?: string) {
  const where = oneReleaseWhere(user, action, id);
  const r = where ? await db.release.findFirst({ where, select: { id: true, number: true } }) : null;
  if (!r || action !== "edit") return r;
  const rights = await stageRights(user, "RELEASE", id);
  return rights?.canEdit(stage ?? rights.stage) ? r : null;
}

export async function saveRelease(id: string | null, fromChangeId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // Phase 194: the form's files, checked before anything is saved.
  const files = formFiles(formData);
  const removals = formRemovals(formData);
  const fileError = await checkFormFiles(user, "release", id, files, removals);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  // Form rules: fill-ins go into the form data, missing mandatory fields come back as errors.
  const ruleTemplate = id ? ((await db.release.findUnique({ where: { id }, select: { templateId: true } }))?.templateId ?? null) : String(formData.get("templateId") ?? "") || null;
  const ruleErrors = await checkModuleFormRules("RELEASE", ruleTemplate, !id, formData);
  if (ruleErrors) return { error: "Fill in the required fields.", fieldErrors: ruleErrors };
  const patch = readPatch(formData, FORM_KEYS, zoneOf(user));
  Object.assign(patch, await readInvolved(formData, user));
  // Custom release roles; giving them is assigning work, like the built-in ones.
  const roles = readRoleHolders(formData);
  let number: number;
  try {
    if (id) {
      if (!(await guard(user, id, "edit"))) return { error: "You cannot edit this release." };
      if (!can(user, "releases", "assign")) {
        const current = await db.release.findUniqueOrThrow({ where: { id } });
        const holders = await db.releaseRoleHolder.findMany({ where: { releaseId: id }, select: { roleId: true, userId: true } });
        // Phase 334: roles someone gave after the page was drawn are left as they are.
        await skipStale("Release", id, pageMark(formData), patch as Record<string, unknown>, current as Record<string, unknown>, ASSIGN_KEYS);
        const customChanged = Object.entries(roles ?? {}).some(([roleId, userId]) => (holders.find((h) => h.roleId === roleId)?.userId ?? null) !== userId);
        if (customChanged || ASSIGN_KEYS.some((k) => k in patch && (patch as Record<string, unknown>)[k] !== (current as Record<string, unknown>)[k])) {
          return { error: "You cannot change who works on this release." };
        }
      }
      // Phase 274: a page opened before someone else's change asks before putting their values back.
      // Phase 278: links the form could not show the person stay linked.
      const options = { custom: readRecordFieldInput(formData), roles, ...seenOptions(formData, user), involvedWithin: involvedWithin(user) };
      number = (await saveWithFormFiles(user, "release", files, removals, () => updateRelease(id, patch, actorOf(user), options), (r) => r.id)).number;
    } else {
      if (!can(user, "releases", "create")) return { error: "You cannot create releases." };
      if (fromChangeId) {
        const w = oneChangeWhere(user, "view", fromChangeId);
        if (!w || !(await db.change.findFirst({ where: w, select: { id: true } }))) fromChangeId = null;
      }
      const templateId = String(formData.get("templateId") ?? "") || undefined;
      // Started from a request the person may still see: linked to it as one the request started.
      const fromRequestId = String(formData.get("fromRequestId") ?? "");
      const requestWhere = fromRequestId ? oneRequestWhere(user, "view", fromRequestId) : null;
      const fromRequest = requestWhere ? await db.request.findFirst({ where: requestWhere, select: { id: true } }) : null;
      // Or from a problem (Phase 139): the problem started it.
      const fromProblemId = String(formData.get("fromProblemId") ?? "");
      const problemWhere = fromProblemId ? oneProblemWhere(user, "view", fromProblemId) : null;
      const fromProblem = problemWhere ? await db.problem.findFirst({ where: { AND: [problemWhere, { isDeleted: false }] }, select: { id: true } }) : null;
      // Phase 199: Copy release's second step: the source again (one the person may see, not in the
      // trash), only the known parts, and its files counted with the form's against the cap.
      const copyFrom = String(formData.get("copyFrom") ?? "");
      const copySource = copyFrom ? await releaseCopySource(user, copyFrom) : null;
      if (copyFrom && !copySource) return { error: "The release being copied is no longer available." };
      const copyParts = copySource ? readCopyParts(formData.get("copyParts")) : new Set<string>();
      // Phase 203: the release's own files (Attachments) and the ticked stages' boxes, each keeping its box.
      const pick = copyFileSelection(copyParts);
      const copyingFiles = Boolean(copySource && (pick.own || pick.slots.length));
      if (copySource && copyingFiles) {
        const capped = fileCapProblem((await releaseOwnFiles(copySource.id, pick)).length, files.length);
        if (capped) return { fieldErrors: { files: [capped] } };
      }
      // Stored before the release is created, and removed again if it is not.
      const copiedFiles = copySource && copyingFiles ? await storeReleaseCopyFiles(copySource.id, pick) : [];
      let created: Awaited<ReturnType<typeof createRelease>>;
      try {
        created = await saveWithFormFiles(
          user,
          "release",
          files,
          [],
          () =>
            createRelease({ ...patch, title: String(patch.title ?? "") }, actorOf(user), {
              fromChangeId: fromChangeId ?? undefined,
              // A copy takes the source's template afterwards (copyReleaseParts), so its tasks are not added twice.
              templateId: copySource ? undefined : templateId,
              custom: readRecordFieldInput(formData),
              roles: can(user, "releases", "assign") ? roles : undefined,
            }),
          (r) => r.id,
        );
      } catch (err) {
        if (copiedFiles.length) await removeFiles(copiedFiles);
        throw err;
      }
      if (copySource) await copyReleaseParts(copySource, created, copyParts, copiedFiles, actorOf(user));
      number = created.number;
      if (fromRequest) await linkRelease(fromRequest.id, number, actorOf(user), "INITIATED");
      if (fromProblem) await linkReleaseProblem(created.id, fromProblem.id, "INITIATED", actorOf(user));
    }
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/releases");
  redirect(`/releases/${number}`);
}

async function simple(id: string, fn: (user: CurrentUser) => Promise<unknown>, message: string, stage?: string): Promise<FormState> {
  const user = await requireUser();
  const r = await guard(user, id, "edit", stage);
  if (!r) return { error: "You cannot edit this release." };
  try {
    await fn(user);
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/releases/${r.number}`);
  return { ok: true, message };
}

export async function saveReleasePlan(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => updateRelease(id, readPatch(formData, PLAN_KEYS, zoneOf(u)), actorOf(u)), "Plan saved.", "planning");
}

/** Phase 132: the release's own downtimes, kept by the people who may edit its Planning stage. */
export async function saveReleaseDowntimeAction(id: string, downtimeId: string | null, _: FormState, formData: FormData) {
  return simple(
    id,
    (u) => {
      const s = (k: string) => String(formData.get(k) ?? "").trim();
      const when = (k: string) => (s(k) ? fromLocalInput(s(k), zoneOf(u)) : (undefined as never));
      return saveReleaseDowntime(
        id,
        downtimeId,
        {
          description: s("description"),
          typeId: s("typeId") || null,
          scheduledStart: when("scheduledStart"),
          scheduledEnd: when("scheduledEnd"),
          ciIds: formData.getAll("ciIds").map(String).filter(Boolean),
          servicesAffected: s("servicesAffected") || null,
          changeIds: formData.getAll("changeIds").map(String).filter(Boolean),
        },
        actorOf(u),
        // Phase 282: associated changes the form did not show the person stay.
        { changesWithin: changeWhereFor(u, "view") },
      );
    },
    downtimeId ? "Downtime saved." : "Downtime added.",
    "planning",
  );
}

export async function deleteReleaseDowntimeAction(id: string, downtimeId: string) {
  return simple(id, (u) => deleteReleaseDowntime(id, downtimeId, actorOf(u)), "Downtime deleted.", "planning");
}

export async function saveReleaseClosure(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => updateRelease(id, readPatch(formData, CLOSURE_KEYS), actorOf(u)), "Saved.", "closure");
}

/** Phase 202: a stage's own schedule, for people who may edit that stage. */
export async function saveReleaseStageScheduleAction(id: string, stage: string, _: FormState, formData: FormData) {
  return simple(
    id,
    (u) => {
      const when = (k: string) => {
        const v = String(formData.get(k) ?? "").trim();
        return v ? fromLocalInput(v, zoneOf(u)) : null;
      };
      return saveReleaseStageSchedule(id, stage, { scheduledStart: when("scheduledStart"), scheduledEnd: when("scheduledEnd"), actualStart: when("actualStart"), actualEnd: when("actualEnd") }, actorOf(u));
    },
    "Schedule saved.",
    stage,
  );
}

/** Phase 205: the Review stage's Next review on, for people who may edit that stage. */
export async function saveReleaseNextReviewAction(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => updateRelease(id, readPatch(formData, ["nextReviewAt"], zoneOf(u)), actorOf(u)), "Saved.", "review");
}

export async function saveReleaseNote(id: string, stage: string, _: FormState, formData: FormData) {
  return simple(id, (u) => saveReleaseStageNote(id, stage, String(formData.get("note") ?? ""), actorOf(u)), "Saved.", stage);
}

export async function setReleaseStatusAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const statusId = String(formData.get("statusId") ?? "");
  const status = await db.stageStatus.findUnique({ where: { id: statusId }, select: { systemKey: true } });
  if ((status?.systemKey === "closure.completed" || status?.systemKey === "closure.cancelled") && !can(user, "releases", "close")) {
    return { error: "You cannot close releases." };
  }
  return simple(id, (u) => setReleaseStatus(id, statusId, String(formData.get("comment") ?? "").trim() || null, actorOf(u)), "Status updated.");
}

/** Signs off the current stage, for anyone whose release role may approve it (also from My approvals). */
export async function approveReleaseStageAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await db.release.findFirst({ where: { id, isDeleted: false }, select: { number: true } });
  if (!r) return { error: "That release no longer exists." };
  try {
    await approveReleaseStage(id, String(formData.get("comment") ?? "").trim() || null, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/releases/${r.number}`);
  revalidatePath("/approvals");
  return { ok: true, message: "Stage signed off." };
}

export async function advanceReleaseAction(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => advanceRelease(id, String(formData.get("comment") ?? "").trim() || null, actorOf(u)), "Moved to the next stage.");
}

export async function sendBackReleaseAction(id: string, _: FormState, formData: FormData) {
  return simple(id, (u) => sendBackRelease(id, String(formData.get("target") ?? ""), String(formData.get("comment") ?? ""), actorOf(u)), "Sent back.");
}

export async function cancelReleaseAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "releases", "close")) return { error: "You cannot cancel releases." };
  return simple(id, (u) => cancelRelease(id, String(formData.get("comment") ?? ""), actorOf(u)), "Release cancelled.");
}

export async function linkChangeAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const changeNumber = trailingRecordNumber(String(formData.get("change") ?? ""));
  if (!changeNumber) return { fieldErrors: { change: ["Enter a change number, such as CH-4."] } };
  const scope = changeWhereFor(user, "view");
  const change = scope ? await db.change.findFirst({ where: { AND: [scope, { number: changeNumber }] }, select: { id: true } }) : null;
  if (!change) return { fieldErrors: { change: ["No change with that number that you can see."] } };
  return simple(id, (u) => linkChange(id, change.id, actorOf(u)), "Change linked.");
}

export async function unlinkChangeAction(id: string, changeId: string): Promise<FormState> {
  return simple(id, (u) => unlinkChange(id, changeId, actorOf(u)), "Change unlinked.");
}

/** The Assign popover of the release page: the release manager and engineer. */
export async function assignReleaseAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // The same rule as the edit form: changing who works on a release needs the assign permission.
  if (!can(user, "releases", "assign")) return { error: "You cannot change who works on this release." };
  return simple(id, (u) => updateRelease(id, readPatch(formData, ["managerId", "engineerId"]), actorOf(u)), "Assigned.");
}

/**
 * Phase 307: Pick up on the release's page, as the list's: the person becomes the release engineer
 * while the release has none; one someone else took since the page was drawn is refused (Phase 306).
 */
export async function pickUpReleaseAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "releases", "assign")) return { error: "You cannot pick up this release." };
  return simple(id, (u) => updateRelease(id, { engineerId: u.id }, actorOf(u), { pickUp: true }), "Picked up.");
}

const BULK_LIMIT = 100;

/** "" leaves a field as it is, "none" clears it, anything else is the new value. */
function bulkValue(formData: FormData, key: string): string | null | undefined {
  const v = String(formData.get(key) ?? "");
  return v === "" ? undefined : v === "none" ? null : v;
}

/**
 * The list toolbar's actions on the ticked releases (op: trash, restore, pickup or assign). Each
 * release is checked the way its own page's action checks it; releases that fail are skipped.
 */
/**
 * Close on the list, as for changes: each selected release through its own page's checks; Completed
 * only for releases in their Closure stage, Cancelled for any open release with a comment. Each
 * release that is not closed is named with the reason.
 */
async function bulkClose(user: CurrentUser, ids: string[], formData: FormData): Promise<FormState> {
  if (!can(user, "releases", "close")) return { error: "You cannot close releases." };
  const as = String(formData.get("closeAs") ?? "");
  if (as !== "completed" && as !== "cancelled") return { error: "Choose Completed or Cancelled." };
  const comment = String(formData.get("closeComment") ?? "").trim();
  if (as === "cancelled" && !comment) return { error: "Say why the releases are cancelled (Status comment)." };
  const code = String(formData.get("closureCodeId") ?? "");
  const comments = String(formData.get("closureComments") ?? "").trim();
  // Left empty, the closure code and comments stay as each release has them.
  const closure = { ...(code ? { closureCodeId: code } : {}), ...(comments ? { closureComments: comments } : {}) };
  const actor = actorOf(user);
  const [rows, completed, { releasePrefix }] = await Promise.all([
    db.release.findMany({ where: { id: { in: ids }, isDeleted: false }, orderBy: { number: "asc" }, select: { id: true, number: true, stage: true, completedAt: true } }),
    db.stageStatus.findFirst({ where: { module: "RELEASE", systemKey: "closure.completed" }, select: { id: true } }),
    getSetting("itsm"),
  ]);
  const notes: string[] = [];
  let done = 0;
  for (const r of rows) {
    const ref = `${releasePrefix}${r.number}`;
    if (!(await guard(user, r.id, "edit"))) {
      notes.push(`${ref}: you cannot change it.`);
      continue;
    }
    if (r.completedAt) {
      notes.push(`${ref}: it is already closed.`);
      continue;
    }
    try {
      if (as === "completed") {
        if (r.stage !== "closure" || !completed) {
          notes.push(`${ref}: it is not in its Closure stage yet; move it there from its page.`);
          continue;
        }
        await setReleaseStatus(r.id, completed.id, comment || null, actor, closure);
      } else {
        await cancelRelease(r.id, comment, actor, closure);
      }
      done++;
    } catch (err) {
      if (!(err instanceof ReleaseError)) throw err;
      notes.push(`${ref}: ${err.message}`);
    }
  }
  const missing = ids.length - rows.length;
  if (missing) notes.push(`${missing === 1 ? "1 release no longer exists" : `${missing} releases no longer exist`}.`);
  revalidatePath("/releases");
  const verb = as === "completed" ? "completed" : "cancelled";
  if (!done) return { error: `No release was ${verb}.`, notes };
  return { ok: true, message: `${done} ${done === 1 ? "release" : "releases"} ${verb}.${notes.length ? ` ${notes.length} not:` : ""}`, notes };
}

export async function bulkReleaseAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: "Select at least one release." };
  if (ids.length > BULK_LIMIT) return { error: `Select at most ${BULK_LIMIT} releases at a time.` };
  const op = String(formData.get("op") ?? "");
  const actor = actorOf(user);
  if (op === "close") return bulkClose(user, ids, formData);

  let scope: Prisma.ReleaseWhereInput | null;
  let apply: (id: string) => Promise<unknown>;
  if (op === "trash") {
    scope = releaseWhereFor(user, "delete");
    apply = (id) => trashRelease(id, actor);
  } else if (op === "restore") {
    const deleteScope = releaseWhereFor(user, "delete");
    scope = deleteScope ? { ...deleteScope, isDeleted: true } : null;
    apply = (id) => restoreRelease(id, actor);
  } else if (op === "pickup" || op === "assign") {
    // Like the release page: the edit scope, plus the assign permission to change who works on it.
    scope = can(user, "releases", "assign") ? releaseWhereFor(user, "edit") : null;
    let patch: Partial<ReleaseInput> = { engineerId: user.id };
    if (op === "assign") {
      const managerId = bulkValue(formData, "managerId");
      const engineerId = bulkValue(formData, "engineerId");
      if (managerId === undefined && engineerId === undefined) return { error: "Choose a release manager or a release engineer." };
      patch = { ...(managerId !== undefined ? { managerId } : {}), ...(engineerId !== undefined ? { engineerId } : {}) };
    }
    // Phase 306: Pick up takes the releases without an engineer only.
    apply = (id) => updateRelease(id, patch, actor, { pickUp: op === "pickup" });
  } else {
    return { error: "Choose an action." };
  }

  const allowed = scope ? await db.release.findMany({ where: { AND: [scope, { id: { in: ids } }] }, select: { id: true } }) : [];
  let done = 0;
  let firstError: string | undefined;
  for (const { id } of allowed) {
    try {
      await apply(id);
      done++;
    } catch (err) {
      if (!(err instanceof ReleaseError)) throw err;
      firstError ??= err.message;
    }
  }
  revalidatePath("/releases");
  if (!done) return { error: firstError ?? "You cannot change the selected releases." };
  const skipped = ids.length - done;
  return { ok: true, message: `${done} release(s) updated.${skipped ? ` ${skipped} could not be changed${firstError ? `: ${firstError}` : "."}` : ""}` };
}

export async function trashReleaseAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "delete"))) return { error: "You cannot delete this release." };
  await trashRelease(id, actorOf(user));
  revalidatePath("/releases");
  redirect("/releases");
}

export async function restoreReleaseAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const scope = releaseWhereFor(user, "delete");
  const r = scope ? await db.release.findFirst({ where: { ...scope, isDeleted: true, id }, select: { number: true } }) : null;
  if (!r) return { error: "You cannot restore this release." };
  await restoreRelease(id, actorOf(user));
  revalidatePath("/releases");
  redirect(`/releases/${r.number}`);
}

// Phase 35: sub releases and problems ------------------------------------------------------

const trailing = (input: string) => trailingRecordNumber(input);

export async function setParentReleaseAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const raw = String(formData.get("parent") ?? "").trim();
  if (!raw) return simple(id, (u) => setParentRelease(id, null, actorOf(u)), "Removed from the parent release.");
  const number = trailing(raw);
  if (!number) return { fieldErrors: { parent: ["Enter a release number, such as RE-2."] } };
  const user = await requireUser();
  const scope = releaseWhereFor(user, "view");
  const parent = scope ? await db.release.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!parent) return { fieldErrors: { parent: ["No release with that number that you can see."] } };
  return simple(id, (u) => setParentRelease(id, parent.id, actorOf(u)), "Parent release set.");
}

export async function removeParentReleaseAction(id: string): Promise<FormState> {
  return simple(id, (u) => setParentRelease(id, null, actorOf(u)), "Removed from the parent release.");
}

export async function addSubReleaseAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const number = trailing(String(formData.get("sub") ?? ""));
  if (!number) return { fieldErrors: { sub: ["Enter a release number, such as RE-2."] } };
  const user = await requireUser();
  // Moving another release under this one edits that release too.
  const scope = releaseWhereFor(user, "edit");
  const sub = scope ? await db.release.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!sub) return { fieldErrors: { sub: ["No release with that number that you can edit."] } };
  return simple(id, (u) => setParentRelease(sub.id, id, actorOf(u)), "Sub release added.");
}

export async function removeSubReleaseAction(id: string, subId: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, subId, "edit"))) return { error: "You cannot edit that release." };
  return simple(id, (u) => setParentRelease(subId, null, actorOf(u)), "Sub release removed.");
}

export async function linkReleaseProblemAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const number = trailing(String(formData.get("problem") ?? ""));
  if (!number) return { fieldErrors: { problem: ["Enter a problem number, such as PB-3."] } };
  const kind = formData.get("kind") === "CAUSED" ? "CAUSED" : "INITIATED";
  const user = await requireUser();
  const scope = problemWhereFor(user, "view");
  const problem = scope ? await db.problem.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!problem) return { fieldErrors: { problem: ["No problem with that number that you can see."] } };
  return simple(id, (u) => linkReleaseProblem(id, problem.id, kind, actorOf(u)), "Problem linked.");
}

export async function unlinkReleaseProblemAction(id: string, problemId: string): Promise<FormState> {
  return simple(id, (u) => unlinkReleaseProblem(id, problemId, actorOf(u)), "Problem unlinked.");
}

// Phase 128: requests attached from the release, as those that started it or those it caused -------
export async function linkReleaseRequestAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const number = trailing(String(formData.get("request") ?? ""));
  if (!number) return { fieldErrors: { request: ["Enter a request number, such as 42."] } };
  const kind = formData.get("kind") === "CAUSED" ? "CAUSED" : "INITIATED";
  const user = await requireUser();
  const scope = requestWhereFor(user, "view");
  const request = scope ? await db.request.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { id: true } }) : null;
  if (!request) return { fieldErrors: { request: ["No request with that number that you can see."] } };
  const release = await db.release.findUnique({ where: { id }, select: { number: true } });
  if (!release) return { error: "That release no longer exists." };
  return simple(id, (u) => linkRelease(request.id, release.number, actorOf(u), kind), "Request linked.");
}

export async function unlinkReleaseRequestAction(id: string, requestId: string): Promise<FormState> {
  return simple(id, (u) => unlinkRelease(requestId, id, actorOf(u)), "Request unlinked.");
}

// Phase 127: projects and milestones that started the release -------------------------------------
export async function linkReleaseProjectAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const number = trailing(String(formData.get("project") ?? ""));
  if (!number) return { fieldErrors: { project: ["Enter a project number, such as PJT-3."] } };
  const user = await requireUser();
  const scope = projectWhereFor(user, "view");
  const project = scope ? await db.project.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } }) : null;
  if (!project) return { fieldErrors: { project: ["No project with that number that you can see."] } };
  return simple(id, (u) => linkReleaseProject(id, project.id, actorOf(u)), "Project linked.");
}

export async function unlinkReleaseProjectAction(id: string, projectId: string): Promise<FormState> {
  return simple(id, (u) => unlinkReleaseProject(id, projectId, actorOf(u)), "Project unlinked.");
}

export async function linkReleaseMilestoneAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const milestoneId = String(formData.get("milestoneId") ?? "");
  if (!milestoneId) return { fieldErrors: { milestoneId: ["Pick a milestone."] } };
  const user = await requireUser();
  const scope = projectWhereFor(user, "view");
  const m = scope ? await db.projectMilestone.findFirst({ where: { id: milestoneId, project: scope, ...LIVE_MILESTONE }, select: { id: true } }) : null;
  if (!m) return { fieldErrors: { milestoneId: ["Pick one of the milestones."] } };
  return simple(id, (u) => linkReleaseMilestone(id, m.id, actorOf(u)), "Milestone linked.");
}

export async function unlinkReleaseMilestoneAction(id: string, milestoneId: string): Promise<FormState> {
  return simple(id, (u) => unlinkReleaseMilestone(id, milestoneId, actorOf(u)), "Milestone unlinked.");
}
