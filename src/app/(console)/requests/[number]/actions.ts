"use server";

import { zoneOf } from "@/lib/time";
import { moveTask } from "@/lib/tasks/order";
import { updateResources } from "@/lib/requests/resources";
import { changeEditor } from "@/lib/requests/editors";
import { askForInfo } from "@/lib/requests/need-info";
import { delegateApproval, takeBackApproval } from "@/lib/requests/approval-delegation";
import { acceptCancelFlag, rejectCancelFlag } from "@/lib/requests/cancel-flags";
import { closeEscalation, describeRecipients, isEscalationRecipient, passEscalationUp, raiseTechnicianEscalation } from "@/lib/requests/escalations";
import { getSetting } from "@/lib/settings";

import { fromLocalInput } from "@/lib/local-time";
import { businessMinutesBetween } from "@/lib/requests/business-hours";
import { loadCalendar } from "@/lib/requests/calendar";
import { isSpanError, worklogSpan } from "@/lib/requests/worklog-entry";
import { readResolutionWorklog } from "@/lib/requests/resolution-extras";
import { recordHistory } from "@/lib/requests/history";
import { removeRequestFile } from "@/lib/requests/files";
import { addRcaReport } from "@/lib/requests/rca";
import { deleteNote, editNote } from "@/lib/requests/note-edits";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { can, requireTechnician, requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { seenMark, seenOptions } from "@/lib/edit-collisions";
import { formToObject, type FormState } from "@/lib/form";
import { restoreArchived } from "@/lib/requests/archive";
import { patchPermissionError } from "@/lib/requests/patch-permissions";
import { quickPatch } from "@/lib/requests/quick-patch";
import { readRecordFieldInput } from "@/lib/record-fields";
import { checkFormFiles, formFiles, formRemovals, saveWithFormFiles } from "@/lib/record-attachments";
import { readTaskFields, readTaskBase } from "@/lib/tasks/fields";
import { oneRequestWhere } from "@/lib/requests/scope";
import { linkContract, linkRelease, unlinkContract, unlinkRelease } from "@/lib/requests/associations";
import { contractWhereFor } from "@/lib/contracts/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { addComment, RequestError, updateRequest, type Actor } from "@/lib/requests/service";
import { cancelStatusSchedule, checkStatusSchedule, readStatusSchedule, scheduleStatusChange } from "@/lib/requests/status-schedule";
import { TIMER_TARGET, timerActionOf } from "@/lib/requests/request-timer";
import { conversationOrderOf } from "@/lib/requests/conversation-order";
import { saveConversationOrder } from "@/lib/requests/conversation-order-store";
import {
  addWorklog,
  decideApproval,
  deleteTask,
  deleteWorklog,
  mergeRequests,
  saveTask,
  submitForApproval,
  toggleFollow,
  toggleTimer,
  autoStartTimer,
  discardTimer,
  startTimer,
  trashRequests,
} from "@/lib/requests/service-extras";
import { linkChildren, unlinkChild } from "@/lib/requests/links";
import { requestWhereFor } from "@/lib/requests/scope";
import { linkSolutionToRequest, sharedWith, solutionRef } from "@/lib/solutions/service";
import { removeFiles, saveFiles, checkFiles } from "@/lib/storage";
import { digitsRecordNumber, trailingRecordNumber } from "@/lib/record-number";
import { richFromHtml, takeRichText } from "@/lib/rich-text/sanitize";
import { takePictures } from "@/lib/rich-text/picture-files";
import { escapeHtml, textToHtml } from "@/lib/rich-text/text";

const actorOf = (u: CurrentUser): Actor => ({ id: u.id, name: u.name, type: "user" });

/**
 * Loads the request if the user may perform `action` on it; otherwise null. Technicians only
 * (SEC-18): a requester's own request is in their scope, so without this they could post staff
 * notes or run other console actions on it. Approvals (used from /approvals) do not come here.
 */
async function guard(id: string, action: string) {
  const user = await requireTechnician();
  const where = oneRequestWhere(user, action, id);
  const request = where ? await db.request.findFirst({ where, select: { id: true, number: true } }) : null;
  return { user, request };
}

function fail(err: unknown): FormState {
  if (err instanceof RequestError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

const refresh = (number: number) => revalidatePath(`/requests/${number}`);

/** Phase 316: removes one of a request's own files (its side panel's Attachments). */
export async function removeRequestFileAction(attachmentId: string): Promise<FormState> {
  const user = await requireTechnician(); // console only (SEC-18)
  const r = await removeRequestFile(user, attachmentId);
  if ("error" in r) return { error: r.error };
  refresh(r.number);
  return { ok: true, message: "Attachment removed." };
}

/** Phase 318: changes the text of one of the person's own notes. */
export async function editNoteAction(commentId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireTechnician(); // console only (SEC-18)
  const bodyHtml = takeRichText(formData, "body", { pictures: true });
  // Phase 321: the note's visibility and files, as on its Add form.
  const files = formFiles(formData);
  const fileError = await checkFiles(files);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  // Phase 420: pictures pasted into the text.
  const taken = await takePictures(formData, "body", bodyHtml);
  if ("error" in taken) return { fieldErrors: { body: [taken.error] } };
  const attached = files.length ? await saveFiles(files) : [];
  // Everything written for this edit, to take away again if it is refused or fails.
  const stored = [...attached, ...taken.pictures.map((p) => p.file)];
  let r: Awaited<ReturnType<typeof editNote>>;
  try {
    r = await editNote(user, commentId, { body: String(formData.get("body") ?? ""), bodyHtml, isPublic: formData.get("isPublic") === "on", files: attached, removals: formRemovals(formData), pictures: taken.pictures });
  } catch (err) {
    if (stored.length) await removeFiles(stored);
    throw err;
  }
  if ("error" in r) {
    // Nothing was attached: the files written for it go again.
    if (stored.length) await removeFiles(stored);
    return { error: r.error, fieldErrors: r.fieldErrors };
  }
  refresh(r.number);
  return { ok: true, message: "Note saved." };
}

/** Phase 318: deletes a note (its author, or someone who may delete the request). */
export async function deleteNoteAction(commentId: string): Promise<FormState> {
  const user = await requireTechnician(); // console only (SEC-18)
  const r = await deleteNote(user, commentId);
  if ("error" in r) return { error: r.error };
  refresh(r.number);
  return { ok: true, message: "Note deleted." };
}

const rcaFilesOf = (formData: FormData) => formData.getAll("rcaFile").filter((f): f is File => f instanceof File && f.size > 0);

/** Phase 450: the RCA report's own form (Details). */
export async function addRcaAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const r = await addRcaReport(id, rcaFilesOf(formData), user);
  if ("error" in r) return { fieldErrors: { rcaFile: [r.error] } };
  refresh(request.number);
  return { ok: true, message: "RCA report uploaded." };
}

/** Phase 450: a report chosen on a form that closes the request is kept first, so the closing finds it. */
async function takeRca(id: string, number: number, user: CurrentUser, formData: FormData): Promise<FormState> {
  const files = rcaFilesOf(formData);
  if (!files.length) return undefined;
  const r = await addRcaReport(id, files, user);
  if ("error" in r) return { fieldErrors: { rcaFile: [r.error] } };
  // Kept even when the closing is then refused for something else: the page no longer asks for it.
  refresh(number);
  return undefined;
}

export async function quickUpdate(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const rcaProblem = await takeRca(id, request.number, user, formData);
  if (rcaProblem) return rcaProblem;
  const raw = formToObject(formData);
  // The properties panel's in-place editing can be switched off (Close and Cancel still use this).
  if (raw.spotEdit && !(await getSetting("requests")).spotEdit) return { error: "Change the request with Edit." };
  // Close and Cancel send only what they set; Phase 272: the panel and Assign only what was changed.
  const patch = quickPatch(raw);
  const denied = await patchPermissionError(user, id, patch);
  if (denied) return { error: denied };
  // The status scheduler: a later status change set along with this one.
  const schedule = readStatusSchedule({ on: formData.get("scheduleOn"), statusId: formData.get("scheduleStatusId"), at: formData.get("scheduleAt") }, zoneOf(user));
  if (!schedule.ok) return { error: "Check the scheduled status change.", fieldErrors: schedule.fieldErrors };
  try {
    // The schedule is checked before the status change is saved, so a refusal leaves both undone.
    if (schedule.value) await checkStatusSchedule(user, id, schedule.value);
    await updateRequest(id, patch, actorOf(user), {
      // Phase 269: the reason the settings ask for, or the person's own Comments; kept even alone.
      reason: String(raw.reason ?? "").trim().slice(0, 500) || undefined,
      keepComment: true,
      acknowledged: formData.get("acknowledged") === "on",
      // The First Call Resolution box, where the form showed it.
      ...(formData.get("fcrAsked") ? { firstCallResolved: formData.get("firstCallResolved") === "on" } : {}),
      // Phase 303: the panel posts when its page was drawn; a property it changes that someone else
      // changed since is refused, unless the person ticks Save anyway. Phase 304: Assign, Close and Cancel too.
      ...seenOptions(formData, user),
    });
    if (schedule.value) await scheduleStatusChange(user, id, schedule.value);
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: schedule.value ? "Updated; the status change is scheduled." : "Updated." };
}

/**
 * Phase 237: "Stop timer" (the request's own clock): the request goes On Hold, with the comments as
 * the status change's reason and, if asked, a status change scheduled for later.
 */
export async function stopRequestTimerAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const current = await db.request.findUniqueOrThrow({ where: { id }, select: { status: { select: { statusType: true, stopTimer: true } } } });
  if (timerActionOf(current.status) !== "stop") return { error: "The request's timer is not running." };
  const onHold = await db.status.findFirst({ where: { systemKey: TIMER_TARGET.stop }, select: { id: true } });
  if (!onHold) return { error: "There is no On Hold status." };
  const schedule = readStatusSchedule({ on: formData.get("scheduleOn"), statusId: formData.get("scheduleStatusId"), at: formData.get("scheduleAt") }, zoneOf(user));
  if (!schedule.ok) return { error: "Check the scheduled status change.", fieldErrors: schedule.fieldErrors };
  try {
    if (schedule.value) await checkStatusSchedule(user, id, schedule.value);
    await updateRequest(id, { statusId: onHold.id }, actorOf(user), { reason: String(formData.get("comments") ?? "").trim() || undefined });
    if (schedule.value) await scheduleStatusChange(user, id, schedule.value);
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: schedule.value ? "Timer stopped; the status change is scheduled." : "Timer stopped." };
}

/** Phase 237: "Start timer": the request goes back to Open and its clock runs again. */
export async function startRequestTimerAction(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const current = await db.request.findUniqueOrThrow({ where: { id }, select: { status: { select: { statusType: true, stopTimer: true } } } });
  if (timerActionOf(current.status) !== "start") return { error: "The request's timer is already running." };
  const open = await db.status.findFirst({ where: { systemKey: TIMER_TARGET.start }, select: { id: true } });
  if (!open) return { error: "There is no Open status." };
  try {
    await updateRequest(id, { statusId: open.id }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Timer started." };
}

/** Cancels the request's scheduled status change. */
export async function cancelStatusScheduleAction(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  await cancelStatusSchedule(user, id);
  refresh(request.number);
  return { ok: true, message: "Scheduled status change cancelled." };
}

export async function pickUp(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "assign");
  if (!request) return { error: "You cannot assign this request." };
  try {
    // Phase 305: unassigned requests only; one someone else picked up since the page was drawn is refused.
    await updateRequest(id, { technicianId: user.id }, actorOf(user), { pickUp: true });
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
}

/**
 * The Resolution form. Phase 248: the reference's form also attaches files to the request, logs a
 * worklog with the resolution, and "Save and Add To Solutions" opens a new solution from it. The
 * files and the worklog's time are checked before anything is saved; they are kept once the
 * resolution (and any status change) is.
 */
export async function resolveRequest(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const files = formData.getAll("resolutionFiles").filter((f): f is File => f instanceof File && f.size > 0);
  const fileError = await checkFiles(files);
  if (fileError) return { fieldErrors: { resolutionFiles: [fileError] } };
  const wl = readResolutionWorklog({
    add: formData.get("addWorklog") === "on",
    hours: String(formData.get("wlHours") ?? ""),
    minutes: String(formData.get("wlMinutes") ?? ""),
    typeId: String(formData.get("wlTypeId") ?? ""),
    description: String(formData.get("wlDescription") ?? ""),
  });
  if ("error" in wl) return { fieldErrors: { wlMinutes: [wl.error] } };
  const editor = await guard(id, "edit");
  if (!editor.request) return { error: "You cannot edit this request." };
  const rcaProblem = await takeRca(id, editor.request.number, editor.user, formData);
  if (rcaProblem) return rcaProblem;
  const state = await applyResolution(id, formData);
  if (!state?.ok) return state;
  const { user, request } = await guard(id, "edit");
  if (!request) return state;
  const actor = actorOf(user);
  const notes: string[] = [];
  try {
    if (wl.worklog) {
      await addWorklog(id, wl.worklog, actor, { useTimer: true, withResolution: true });
      notes.push("time logged");
    }
    if (files.length) {
      const stored = await saveFiles(files);
      await db.$transaction(async (tx) => {
        await tx.attachment.createMany({ data: stored.map((f) => ({ ...f, requestId: id, uploadedById: user.id })) });
        await recordHistory(tx, id, actor, "resolution.files_added", { files: stored.map((f) => f.fileName) });
      });
      notes.push(`${files.length} ${files.length === 1 ? "file" : "files"} attached`);
    }
  } catch (err) {
    refresh(request.number);
    const failed = fail(err);
    return { error: `${state.message ?? "Saved."} ${failed?.error ?? "The time or files could not be added."}` };
  }
  refresh(request.number);
  // "Save and add to solutions": a new solution filled from this request's resolution.
  if (formData.get("then") === "solution" && can(user, "solutions", "create")) redirect(`/solutions/new?fromRequest=${request.number}`);
  return { ok: true, message: notes.length ? `${state.message} (${notes.join(", ")}.)` : state.message };
}

/**
 * Phase 249: the reference's "Request Status" on the Resolution form. The current status saves the
 * resolution alone; another moves the request with it; a completed one resolves or closes it (which
 * needs the close permission). The life cycle's rules hold, as for any status change. Phase 397: each
 * of the three is refused when it would replace a resolution, status, closure code or comments someone
 * changed since the page was drawn, until the person ticks Save anyway.
 */
async function applyResolution(id: string, formData: FormData): Promise<FormState> {
  const current = await db.request.findUnique({ where: { id }, select: { statusId: true } });
  const picked = String(formData.get("resolutionStatusId") ?? "");
  if (!current || !picked || picked === current.statusId) return saveResolution(id, undefined, formData);
  const status = await db.status.findUnique({ where: { id: picked }, select: { id: true, name: true, statusType: true, systemKey: true, isActive: true } });
  if (!status?.isActive) return { fieldErrors: { resolutionStatusId: ["Choose a status."] } };
  return status.statusType === "COMPLETED" ? closeWithResolution(id, formData, status) : moveWithResolution(id, formData, status);
}

/** Saves the resolution and moves the request to a status that does not complete it. */
async function moveWithResolution(id: string, formData: FormData, status: { id: string; name: string }): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const resolutionHtml = takeRichText(formData, "resolution");
  try {
    await updateRequest(id, { statusId: status.id, resolution: String(formData.get("resolution") ?? "").trim() || null }, actorOf(user), {
      ...(resolutionHtml !== undefined ? { html: { resolution: resolutionHtml } } : {}),
      ...seenOptions(formData, user),
    });
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: `Resolution saved; the request is now ${status.name}.` };
}

/** Resolves or closes the request (a completed status) with its resolution, closure code and comments. */
async function closeWithResolution(id: string, formData: FormData, status: { id: string; name: string; systemKey: string | null }): Promise<FormState> {
  const resolutionHtml = takeRichText(formData, "resolution");
  const raw = formToObject(formData);
  const { user, request } = await guard(id, "close");
  if (!request) return { error: "You cannot close this request." };
  try {
    await updateRequest(
      id,
      {
        statusId: status.id,
        resolution: String(raw.resolution ?? "").trim() || null,
        closureCodeId: String(raw.closureCodeId ?? "") || null,
        closureComments: String(raw.closureComments ?? "").trim() || null,
      },
      actorOf(user),
      { acknowledged: formData.get("acknowledged") === "on", ...(resolutionHtml !== undefined ? { html: { resolution: resolutionHtml } } : {}), ...seenOptions(formData, user) },
    );
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: status.systemKey === "closed" ? "Request closed." : status.systemKey === "resolved" ? "Request resolved." : `Request set to ${status.name}.` };
}

export async function saveResolution(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const resolutionHtml = takeRichText(formData, "resolution");
  try {
    await updateRequest(id, { resolution: String(formData.get("resolution") ?? "").trim() || null }, actorOf(user), {
      ...(resolutionHtml !== undefined ? { html: { resolution: resolutionHtml } } : {}),
      ...seenOptions(formData, user),
    });
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Resolution saved." };
}

/** Phase 240: the conversation's order, kept for the person on every request. */
export async function setConversationOrderAction(number: number, order: string) {
  const user = await requireUser();
  await saveConversationOrder(user.id, conversationOrderOf(order));
  revalidatePath(`/requests/${number}`);
}

export async function postComment(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "view");
  if (!request) return { error: "You cannot access this request." };
  const kind = formData.get("kind") === "REPLY" ? "REPLY" : "NOTE";
  if (kind === "REPLY") {
    const canReply = oneRequestWhere(user, "edit", id);
    if (!canReply || !(await db.request.findFirst({ where: canReply, select: { id: true } }))) return { error: "You cannot reply on this request." };
  }
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const fileError = await checkFiles(files);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  const cc = String(formData.get("cc") ?? "").split(/[,;\s]+/).filter(Boolean);
  const bad = cc.filter((e) => !z.email().safeParse(e).success);
  if (bad.length) return { fieldErrors: { cc: [`Not a valid address: ${bad.join(", ")}`] } };
  const bodyHtml = takeRichText(formData, "body", { pictures: true });
  // Phase 420: pictures pasted into the text.
  const taken = await takePictures(formData, "body", bodyHtml);
  if ("error" in taken) return { fieldErrors: { body: [taken.error] } };
  try {
    const stored = files.length ? await saveFiles(files) : [];
    await addComment(
      id,
      {
        kind,
        body: String(formData.get("body") ?? ""),
        bodyHtml,
        isPublic: formData.get("isPublic") === "on",
        cc,
        mentionIds: kind === "NOTE" ? formData.getAll("mentionIds").map(String) : [],
        ...(formData.get("emailTechnicianOffered") ? { emailTechnician: formData.get("emailTechnician") === "on" } : {}),
      },
      actorOf(user),
      stored,
      taken.pictures,
    );
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: kind === "REPLY" ? "Reply sent." : "Note added." };
}

export async function follow(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "view");
  if (!request) return { error: "Not found." };
  await toggleFollow(id, user.id);
  refresh(request.number);
}

export async function trash(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "delete");
  if (!request) return { error: "You cannot delete this request." };
  const { refused } = await trashRequests([id], actorOf(user));
  // A business rule may keep it (abort), with its own message.
  if (refused.length) return { error: refused[0].message };
  revalidatePath("/requests");
  redirect("/requests");
}

/** Brings an archived request back to the working lists (needs edit rights on it). */
export async function unarchive(id: string): Promise<FormState> {
  const user = await requireTechnician(); // console only (SEC-18)
  // The edit scope, counting archived requests (the normal edit scope leaves them out).
  const where = oneRequestWhere(user, "edit", id, { includeArchived: true });
  const request = where ? await db.request.findFirst({ where, select: { id: true, number: true } }) : null;
  if (!request) return { error: "You cannot edit this request." };
  try {
    await restoreArchived(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true };
}

// Knowledge base -----------------------------------------------------------------

/**
 * Copies a published public solution into the resolution and records the link. The
 * resolution is shown to the requester, so an internal solution is only linked.
 */
export async function applySolution(id: string, solutionId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const solution = await db.solution.findFirst({ where: { id: solutionId, status: "APPROVED", isDeleted: false } });
  if (!solution) return { error: "That solution is not published." };
  if (!sharedWith(solution, { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") })) return { error: "That solution is not shared with you." };
  if (!solution.isPublic) {
    await linkSolutionToRequest(id, solutionId);
    refresh(request.number);
    return { ok: true, message: "Internal solution linked. Its text was not copied, because requesters see the resolution." };
  }
  // Phase 397: marked before it is read, so a resolution someone saves in between is not replaced.
  const seen = await seenMark("Request", id);
  const current = await db.request.findUniqueOrThrow({ where: { id }, select: { resolution: true, resolutionHtml: true } });
  // Both keep their formatting: the resolution so far, then the solution's title, text and reference.
  const added = `<p><strong>${escapeHtml(solution.title)}</strong></p>${solution.contentHtml || textToHtml(solution.content)}${textToHtml(`(From ${solutionRef(solution.number, (await getSetting("solutions")).prefix)})`)}`;
  const combined = richFromHtml(`${current.resolutionHtml || textToHtml(current.resolution)}${added}`);
  try {
    await updateRequest(id, { resolution: combined.text || null }, actorOf(user), { html: { resolution: combined.html }, unseenSince: seen });
    await linkSolutionToRequest(id, solutionId);
  } catch (err) {
    if (err instanceof RequestError && err.fieldErrors?.overwrite) return { error: "The resolution was changed at the same moment. Try again." };
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Solution added to the resolution." };
}

// Tasks ------------------------------------------------------------------------

export async function taskAction(id: string, taskId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  // Phase 194: the form's files, checked before anything is saved.
  const files = formFiles(formData);
  const removals = formRemovals(formData);
  const fileError = await checkFormFiles(user, "requestTask", taskId, files, removals);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  const raw = formToObject(formData);
  try {
    await saveWithFormFiles(
      user,
      "requestTask",
      files,
      removals,
      () =>
        saveTask(
          id,
          taskId,
          {
            title: String(raw.title ?? ""),
            // Only what the form showed (its task layout): hidden fields keep their values.
            ...readTaskBase(formData, (v) => fromLocalInput(v, zoneOf(user))),
            status: (raw.status as never) || undefined,
            ...readTaskFields(formData, zoneOf(user)),
          },
          actorOf(user),
          { custom: readRecordFieldInput(formData) },
        ),
      (t) => t.id,
    );
  } catch (err) {
    if (err instanceof z.ZodError) return { fieldErrors: z.flattenError(err).fieldErrors as Record<string, string[]> };
    return fail(err);
  }
  refresh(request.number);
  // The task's own page shows the same task.
  revalidatePath("/tasks/[kind]/[id]", "page");
  return { ok: true, message: "Task saved." };
}

export async function setTaskStatus(id: string, taskId: string, status: "OPEN" | "IN_PROGRESS" | "COMPLETED" | "CANCELED"): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const task = await db.requestTask.findFirstOrThrow({ where: { id: taskId, requestId: id } });
  try {
    await saveTask(id, taskId, { title: task.title, status }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
}

export async function removeTask(id: string, taskId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  await deleteTask(id, taskId, actorOf(user));
  refresh(request.number);
}

// Worklogs ---------------------------------------------------------------------

export async function logTime(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const raw = formToObject(formData);
  // Phase 245: the reference's Add Worklog: the owner, the executed time (a start and an end, in
  // the person's zone), the time taken (worked out from them in working hours when left blank), the
  // cost per hour, and the first response.
  const zone = zoneOf(user);
  const day = (v: unknown) => (typeof v === "string" && v.trim() ? fromLocalInput(v.trim(), zone) : null);
  const site = await db.request.findUnique({ where: { id }, select: { siteId: true } });
  const calendar = await loadCalendar(site?.siteId ?? null);
  const span = worklogSpan(
    { hours: String(raw.hours ?? ""), minutes: String(raw.minutes ?? ""), start: day(raw.startedAt), end: day(raw.endedAt), includeNonOperational: raw.includeNonOperational === "on" },
    new Date(),
    (from, to) => businessMinutesBetween(from, to, calendar),
  );
  if (isSpanError(span)) return { fieldErrors: { [span.field === "minutes" ? "minutes" : span.field === "start" ? "startedAt" : "endedAt"]: [span.error] } };
  const rate = String(raw.ratePerHour ?? "").trim();
  try {
    // Phase 230: time logged while the person's timer runs here is that timer's, and stops it.
    await addWorklog(
      id,
      {
        minutes: span.minutes,
        startedAt: span.startedAt,
        endedAt: span.endedAt,
        technicianId: String(raw.technicianId ?? "") || undefined,
        ratePerHour: rate || undefined,
        firstResponse: raw.firstResponse === "on",
        description: String(raw.description ?? "") || null,
        worklogTypeId: String(raw.worklogTypeId ?? "") || null,
        otherCharges: String(raw.otherCharges ?? "").trim() || 0,
      },
      actorOf(user),
      { useTimer: true },
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      const field = String(err.issues[0]?.path[0] ?? "minutes");
      return { fieldErrors: { [field === "ratePerHour" || field === "otherCharges" ? field : "minutes"]: [field === "ratePerHour" ? "Enter a cost per hour of 0 or more." : field === "otherCharges" ? "Enter other charges of 0 or more." : "Enter the time spent."] } };
    }
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Time logged." };
}

export async function timer(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  await toggleTimer(id, actorOf(user));
  refresh(request.number);
}

/**
 * Phase 230: "Start my timer" in the request's Properties, with the comments given. Called from a
 * button (the Properties may sit inside the quick update form), so it takes the comments as text.
 */
export async function startMyTimer(id: string, comment: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  try {
    await startTimer(id, actorOf(user), typeof comment === "string" ? comment : "");
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Worklog timer started." };
}

/** Phase 230: "Stop my timer": stops the person's timer without logging its time. */
export async function stopMyTimer(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  try {
    await discardTimer(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Worklog timer stopped." };
}

/** Opening the request as its technician starts their timer (Request settings). */
export async function autoStartTimerAction(id: string): Promise<boolean> {
  const { user, request } = await guard(id, "edit");
  if (!request) return false;
  return autoStartTimer(id, actorOf(user));
}

export async function removeWorklog(id: string, worklogId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const log = await db.worklog.findFirst({ where: { id: worklogId, requestId: id } });
  if (log && log.technicianId !== user.id && !user.grants.some((g) => g.module === "requests" && g.action === "delete")) {
    return { error: "You can only delete your own time entries." };
  }
  await deleteWorklog(id, worklogId, actorOf(user));
  refresh(request.number);
}

// Approvals --------------------------------------------------------------------

export async function requestApproval(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const stages = [1, 2, 3].map((n) => formData.getAll(`stage${n}`).map(String).filter(Boolean));
  try {
    await submitForApproval(id, stages, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Sent for approval." };
}

export async function decide(id: string, approvalId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const asked = formData.get("decision");
  const decision = asked === "REJECTED" ? "REJECTED" : asked === "NEED_INFO" ? "NEED_INFO" : "APPROVED";
  const comment = String(formData.get("comment") ?? "");
  try {
    // Need more info: the comment is the question for the requester; the approval stays open.
    if (decision === "NEED_INFO") await askForInfo(approvalId, comment, { id: user.id, name: user.name, type: "user" });
    else await decideApproval(approvalId, decision, comment || null, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  const r = await db.request.findUnique({ where: { id }, select: { number: true } });
  if (r) refresh(r.number);
  revalidatePath("/approvals");
  return { ok: true, message: decision === "APPROVED" ? "Approved." : decision === "REJECTED" ? "Rejected." : "Question sent to the requester." };
}

/** Phase 261: the approver hands this one approval to someone else (ad-hoc delegation). */
export async function delegateApprovalAction(id: string, approvalId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const email = String(formData.get("delegateEmail") ?? "").trim().toLowerCase();
  if (!email) return { fieldErrors: { delegateEmail: ["Enter their email address."] } };
  const delegate = await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
  if (!delegate) return { fieldErrors: { delegateEmail: ["No active person has that email address."] } };
  let name = "";
  try {
    name = (await delegateApproval(approvalId, delegate.id, { id: user.id, name: user.name, type: "user" })).name;
  } catch (err) {
    return fail(err);
  }
  const r = await db.request.findUnique({ where: { id }, select: { number: true } });
  if (r) refresh(r.number);
  revalidatePath("/approvals");
  return { ok: true, message: `Delegated to ${name}.` };
}

/** Phase 261: the approver takes a delegated approval back. */
export async function takeBackApprovalAction(id: string, approvalId: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await takeBackApproval(approvalId, { id: user.id, name: user.name, type: "user" });
  } catch (err) {
    return fail(err);
  }
  const r = await db.request.findUnique({ where: { id }, select: { number: true } });
  if (r) refresh(r.number);
  revalidatePath("/approvals");
  return { ok: true, message: "Taken back." };
}

// Links and merge --------------------------------------------------------------

export async function link(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const parts = String(formData.get("number") ?? "").split(/[,\s]+/).filter(Boolean);
  const numbers = parts.map((p) => digitsRecordNumber(p));
  if (!numbers.length) return { fieldErrors: { number: ["Enter a request number."] } };
  if (numbers.some((n) => !n)) return { fieldErrors: { number: ["Enter request numbers, comma separated."] } };
  // The children move under this request: they must be requests this user may edit.
  const scope = requestWhereFor(user, "edit");
  const rows = scope ? await db.request.findMany({ where: { AND: [scope, { number: { in: numbers as number[] } }] }, select: { id: true, number: true } }) : [];
  const missing = (numbers as number[]).filter((n) => !rows.some((r) => r.number === n));
  if (missing.length) return { fieldErrors: { number: [`No request you can edit with the number ${missing.join(", ")}.`] } };
  try {
    const { linked } = await linkChildren(id, rows.map((r) => r.id), String(formData.get("comment") ?? "") || null, actorOf(user), { strict: true });
    for (const r of rows) refresh(r.number);
    refresh(request.number);
    return { ok: true, message: linked === 1 ? "1 request linked." : `${linked} requests linked.` };
  } catch (err) {
    return fail(err);
  }
}

export async function unlink(id: string, otherId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  // Either this request's parent (Detach) or one of its children.
  const link = await db.requestLink.findFirst({ where: { OR: [{ fromId: id, toId: otherId }, { fromId: otherId, toId: id }] }, include: { from: { select: { number: true } }, to: { select: { number: true } } } });
  if (!link) return { error: "Those requests are not linked." };
  await unlinkChild(link.fromId, actorOf(user));
  refresh(link.from.number);
  refresh(link.to.number);
}

/** Associates a release, typed as "RL-12" or "12", that this person can see. */
export async function linkReleaseAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const releaseNumber = trailingRecordNumber(String(formData.get("release") ?? ""));
  if (!releaseNumber) return { fieldErrors: { release: ["Enter a release number, such as RL-4."] } };
  const scope = releaseWhereFor(user, "view");
  const release = scope ? await db.release.findFirst({ where: { AND: [scope, { number: releaseNumber }] }, select: { number: true } }) : null;
  if (!release) return { fieldErrors: { release: ["No release with that number that you can see."] } };
  try {
    await linkRelease(id, release.number, actorOf(user), formData.get("kind") === "CAUSED" ? "CAUSED" : "INITIATED");
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Release linked." };
}

export async function unlinkReleaseAction(id: string, releaseId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  await unlinkRelease(id, releaseId, actorOf(user));
  refresh(request.number);
}

/** Records a vendor contract, typed as "CT-3" or "3", as invoked for this request. */
export async function linkContractAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const contractNumber = trailingRecordNumber(String(formData.get("contract") ?? ""));
  if (!contractNumber) return { fieldErrors: { contract: ["Enter a contract number, such as CT-3."] } };
  const scope = contractWhereFor(user, "view");
  const contract = scope ? await db.contract.findFirst({ where: { AND: [scope, { number: contractNumber }] }, select: { number: true } }) : null;
  if (!contract) return { fieldErrors: { contract: ["No contract with that number that you can see."] } };
  try {
    await linkContract(id, contract.number, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Contract linked." };
}

export async function unlinkContractAction(id: string, contractId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  await unlinkContract(id, contractId, actorOf(user));
  refresh(request.number);
}

export async function mergeInto(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const numbers = String(formData.get("numbers") ?? "")
    .split(/[,\s]+/)
    .map((n) => digitsRecordNumber(n))
    .filter((n): n is number => n !== null);
  if (numbers.length === 0) return { fieldErrors: { numbers: ["Enter the numbers to merge into this request."] } };
  const children = await db.request.findMany({ where: { number: { in: numbers }, isDeleted: false }, select: { id: true } });
  const permitted = [];
  for (const c of children) {
    const w = oneRequestWhere(user, "edit", c.id);
    if (w && (await db.request.findFirst({ where: w, select: { id: true } }))) permitted.push(c.id);
  }
  if (permitted.length === 0) return { fieldErrors: { numbers: ["None of those requests can be merged by you."] } };
  try {
    await mergeRequests(id, permitted, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: `${permitted.length} request(s) merged.` };
}

/** Accept the requester's cancel flag: the request is canceled (needs the right to close). */
export async function acceptCancelFlagAction(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "close");
  if (!request) return { error: "You cannot cancel this request." };
  try {
    await acceptCancelFlag(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
}

/** Reject the requester's cancel flag, saying why; the request stays as it was. */
export async function rejectCancelFlagAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  try {
    await rejectCancelFlag(id, String(formData.get("reason") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "The request stays open." };
}

/** The request's number when the signed-in technician may deal with its escalation, else null. */
async function mayHandleEscalation(id: string): Promise<number | null> {
  const { user, request } = await guard(id, "edit");
  if (request) return request.number;
  const viewed = await guard(id, "view");
  const r = viewed.request ? await db.request.findUnique({ where: { id }, select: { number: true, escalationToIds: true, escalationToGroupId: true, archivedAt: true } }) : null;
  return r && !r.archivedAt && (await isEscalationRecipient(db, r, user.id)) ? r.number : null;
}

/**
 * Phase 399: marks a requester's escalation handled. Whoever may edit the request may, and so may
 * the people it went to (a manager may have no edit right on it), while they can still open it.
 */
export async function handleEscalationAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user } = await guard(id, "view");
  const number = await mayHandleEscalation(id);
  if (number === null) return { error: "You cannot edit this request." };
  try {
    await closeEscalation(id, String(formData.get("note") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(number);
  return { ok: true, message: "Escalation marked handled." };
}

/** Phase 447: a request that moved out of what the person may see: back to the list, which says where it went, not to a missing page. */
async function leaveIfMoved(id: string, number: number) {
  if (!(await guard(id, "view")).request) redirect(`/requests?escalated=${number}`);
}

/** Phase 447: the open escalation goes to the next manager up. The same people may do it as may mark it handled. */
export async function passEscalationAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user } = await guard(id, "view");
  const number = await mayHandleEscalation(id);
  if (number === null) return { error: "You cannot edit this request." };
  let message: string;
  try {
    const next = await passEscalationUp(id, String(formData.get("reason") ?? ""), { ...actorOf(user), id: user.id });
    message = `Escalated to ${next.name}.`;
  } catch (err) {
    return fail(err);
  }
  await leaveIfMoved(id, number);
  refresh(number);
  return { ok: true, message };
}

/** Phase 400: a technician who may edit the request escalates it (internal: the requester is not told). */
export async function escalateAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const picks = {
    userIds: formData.getAll("userIds").map(String).filter(Boolean).slice(0, 50),
    groupId: String(formData.get("groupId") ?? ""),
  };
  let message: string;
  try {
    const to = await raiseTechnicianEscalation(id, String(formData.get("reason") ?? ""), picks, { ...actorOf(user), id: user.id });
    message = `Escalated to ${describeRecipients(to)}.`;
  } catch (err) {
    return fail(err);
  }
  await leaveIfMoved(id, request.number);
  refresh(request.number);
  return { ok: true, message };
}

/** Hand the editor's update to someone else while the request waits for it. */
export async function changeEditorAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const editorId = String(formData.get("editorId") ?? "");
  if (!editorId) return { fieldErrors: { editorId: ["Choose the new editor."] } };
  try {
    await changeEditor(id, editorId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: "Editor changed." };
}

/** Change a service request's resources (the answers to its template's questions). */
export async function updateResourcesAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  let result: { changed: number; restarted: boolean };
  try {
    // Phase 328: a page opened before someone else changed an answer it would change is refused
    // (fieldErrors.overwrite names the change) unless the person ticks "Save anyway".
    result = await updateResources(id, formData, actorOf(user), seenOptions(formData, user));
  } catch (err) {
    return fail(err);
  }
  refresh(request.number);
  return { ok: true, message: !result.changed ? "Nothing changed." : result.restarted ? "Resources saved. Approval starts again." : "Resources saved." };
}

/** Moves a task up or down on the request's Tasks tab. */
export async function moveRequestTaskAction(id: string, taskId: string, direction: "up" | "down"): Promise<FormState> {
  const { request } = await guard(id, "edit");
  if (!request) return { error: "You cannot change this request's tasks." };
  await moveTask("request", id, taskId, direction);
  refresh(request.number);
}
