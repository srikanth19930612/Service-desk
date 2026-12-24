"use server";

import { readRecordFieldInput } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { oneRequestWhere } from "@/lib/requests/scope";
import {
  canEditSolution,
  createSolution,
  decideRevision,
  decideSolution,
  restoreSolution,
  restoreVersion,
  moveSolution,
  shareSolution,
  sharedWith,
  withdrawRevision,
  SolutionError,
  trashSolution,
  updateSolution,
  type Actor,
  type SolutionInput,
} from "@/lib/solutions/service";
import { removeFiles, saveFiles, checkFiles } from "@/lib/storage";
import { formFiles, formRemovals } from "@/lib/form-files";
import { applySolutionFiles, checkSolutionFiles } from "@/lib/solutions/files";
import { ForwardError, forwardSolution } from "@/lib/solutions/forward";
import { takeRichText } from "@/lib/rich-text/sanitize";

const actorOf = (u: CurrentUser): Actor => ({ id: u.id, name: u.name, type: "user" });

function fail(err: unknown): FormState {
  if (err instanceof SolutionError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

function readInput(formData: FormData): SolutionInput {
  // The editor's formatting: cleaned, and its text put in place of the posted text.
  const contentHtml = takeRichText(formData, "content");
  const raw = formToObject(formData);
  return {
    title: String(raw.title ?? ""),
    content: String(raw.content ?? ""),
    contentHtml,
    keywords: String(raw.keywords ?? ""),
    topicId: String(raw.topicId ?? ""),
    isPublic: raw.isPublic === "on",
    reviewAt: String(raw.reviewAt ?? ""),
    expiresAt: String(raw.expiresAt ?? ""),
    internalComments: String(raw.internalComments ?? ""),
  };
}

export async function saveSolution(id: string | null, fromRequestId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (id) {
    const current = await db.solution.findUnique({ where: { id }, select: { authorId: true, status: true, isDeleted: true } });
    if (!current || !can(user, "solutions", "view") || !canEditSolution(user.id, can(user, "solutions", "edit"), current)) {
      return { error: "You cannot edit this solution." };
    }
  } else if (!can(user, "solutions", "create")) return { error: "You cannot do that." };
  const submit = formData.get("intent") === "submit";
  const canApprove = can(user, "solutions", "approve");
  // A request link must point at a request the author can see.
  if (fromRequestId) {
    const w = oneRequestWhere(user, "view", fromRequestId);
    if (!w || !(await db.request.findFirst({ where: w, select: { id: true } }))) fromRequestId = null;
  }
  // Sharing: only existing technician groups; none ticked means every technician.
  const askedGroups = formData.getAll("sharedGroupIds").map(String).filter(Boolean);
  const sharedGroupIds = askedGroups.length ? (await db.technicianGroup.findMany({ where: { id: { in: askedGroups } }, select: { id: true } })).map((g) => g.id) : [];
  // Which requesters may read it in the portal (none ticked: every requester).
  const askedUserGroups = formData.getAll("userGroupIds").map(String).filter(Boolean);
  const userGroupIds = askedUserGroups.length ? (await db.userGroup.findMany({ where: { id: { in: askedUserGroups } }, select: { id: true } })).map((g) => g.id) : [];
  let number: number;
  try {
    if (id) {
      // Phase 317: the Edit form's Attachments, checked before the save and applied after it (files
      // are not part of versions, so they change even when the text waits for approval).
      const files = formFiles(formData);
      const removals = formRemovals(formData);
      const fileError = await checkSolutionFiles(id, files, removals);
      if (fileError) return { fieldErrors: { files: [fileError] } };
      const stored = files.length ? await saveFiles(files) : [];
      try {
        number = (await updateSolution(id, readInput(formData), actorOf(user), { submit, canApprove, custom: readRecordFieldInput(formData), sharedGroupIds, userGroupIds })).number;
        await applySolutionFiles(user.id, id, stored, removals);
      } catch (err) {
        // Nothing half-done: the files written for a failed save go again.
        if (stored.length) await removeFiles(stored);
        throw err;
      }
    } else {
      const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
      const fileError = await checkFiles(files);
      if (fileError) return { fieldErrors: { files: [fileError] } };
      const stored = files.length ? await saveFiles(files) : [];
      number = (await createSolution(readInput(formData), actorOf(user), { submit, canApprove, fromRequestId: fromRequestId ?? undefined, files: stored, custom: readRecordFieldInput(formData), sharedGroupIds, userGroupIds })).number;
    }
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/solutions");
  redirect(`/solutions/${number}`);
}

export async function decide(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "solutions", "approve")) return { error: "You cannot approve solutions." };
  const decision = formData.get("decision") === "REJECTED" ? "REJECTED" : "APPROVED";
  try {
    await decideSolution(id, decision, String(formData.get("comment") ?? "") || null, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  const s = await db.solution.findUniqueOrThrow({ where: { id }, select: { number: true } });
  revalidatePath(`/solutions/${s.number}`);
  return { ok: true, message: decision === "APPROVED" ? "Published." : "Sent back to the author." };
}

export async function decideRevisionAction(revisionId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "solutions", "approve")) return { error: "You cannot approve solutions." };
  const decision = formData.get("decision") === "REJECTED" ? "REJECTED" : "APPROVED";
  try {
    await decideRevision(revisionId, decision, String(formData.get("comment") ?? "") || null, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/solutions", "layout");
  return { ok: true, message: decision === "APPROVED" ? "Changes published." : "Changes sent back to the author." };
}

export async function withdrawRevisionAction(revisionId: string): Promise<FormState> {
  const user = await requireUser();
  const rev = await db.solutionRevision.findUnique({ where: { id: revisionId }, select: { authorId: true } });
  if (!rev || (rev.authorId !== user.id && !can(user, "solutions", "approve"))) return { error: "Only the author or an approver can withdraw these changes." };
  try {
    await withdrawRevision(revisionId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/solutions", "layout");
}

export async function restoreVersionAction(solutionId: string, version: number): Promise<FormState> {
  const user = await requireUser();
  const current = await db.solution.findUnique({ where: { id: solutionId }, select: { authorId: true, status: true, isDeleted: true, number: true } });
  if (!current || !can(user, "solutions", "view") || !canEditSolution(user.id, can(user, "solutions", "edit"), current)) return { error: "You cannot edit this solution." };
  let result: Awaited<ReturnType<typeof restoreVersion>>;
  try {
    result = await restoreVersion(solutionId, version, actorOf(user), { canApprove: can(user, "solutions", "approve") });
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/solutions", "layout");
  redirect(`/solutions/${current.number}?restored=${result.pendingRevision ? "pending" : "published"}`);
}

/** Forward: email the solution to people (To, Cc, Bcc) with files; technicians who may see it. */
export async function forwardSolutionAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN" || !can(user, "solutions", "view")) return { error: "You cannot forward solutions." };
  const s = await db.solution.findUnique({ where: { id }, select: { number: true, sharedGroupIds: true, authorId: true, status: true, isDeleted: true } });
  if (!s || !sharedWith(s, { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") })) return { error: "You cannot forward this solution." };
  const list = (k: string) =>
    String(formData.get(k) ?? "")
      .split(/[,;\s]+/)
      .map((e) => e.trim())
      .filter(Boolean);
  const uploads = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const fileError = await checkFiles(uploads);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  const stored = uploads.length ? await saveFiles(uploads) : [];
  try {
    await forwardSolution(id, { to: list("to"), cc: list("cc"), bcc: list("bcc"), subject: String(formData.get("subject") ?? ""), body: String(formData.get("body") ?? "") }, stored, { id: user.id, name: user.name });
  } catch (err) {
    // The files stay only with a mail that was queued; otherwise they go again.
    if (stored.length) await removeFiles(stored);
    if (err instanceof ForwardError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath(`/solutions/${s.number}`);
  return { ok: true, message: "Solution forwarded." };
}

export async function trash(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "solutions", "delete")) return { error: "You cannot delete solutions." };
  await trashSolution(id, actorOf(user));
  revalidatePath("/solutions");
  redirect("/solutions");
}

// Phase 144: the reference's actions on the solution list ------------------------------------
const BULK_LIMIT = 100;

/**
 * Share, Approve, Reject, Move and Delete (or Restore, in the trash) on the selected solutions.
 * Each one is checked as on its own page: Share and Move need the right to edit it, Approve and
 * Reject the approve permission, Delete and Restore the delete permission; the person must be
 * able to see it. Those that cannot be changed are counted and skipped.
 */
export async function bulkSolutionAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: "Select at least one solution." };
  if (ids.length > BULK_LIMIT) return { error: `Select at most ${BULK_LIMIT} solutions at a time.` };
  const op = String(formData.get("op") ?? "");
  const actor = actorOf(user);
  const canApprove = can(user, "solutions", "approve");
  const viewer = { id: user.id, groupIds: user.groupIds, canApprove };
  const rows = await db.solution.findMany({ where: { id: { in: ids } }, select: { id: true, authorId: true, status: true, isDeleted: true, sharedGroupIds: true } });
  const visible = rows.filter((s) => sharedWith(s, viewer));

  let allowed: typeof visible;
  let apply: (id: string) => Promise<unknown>;
  if (op === "share") {
    const asked = formData.getAll("groupIds").map(String).filter(Boolean);
    allowed = visible.filter((s) => canEditSolution(user.id, can(user, "solutions", "edit"), s));
    apply = (id) => shareSolution(id, asked, actor);
  } else if (op === "move") {
    const topicId = String(formData.get("topicId") ?? "") || null;
    allowed = visible.filter((s) => canEditSolution(user.id, can(user, "solutions", "edit"), s));
    apply = (id) => moveSolution(id, topicId, actor);
  } else if (op === "approve" || op === "reject") {
    const comment = String(formData.get("comment") ?? "").trim() || null;
    if (op === "reject" && !comment) return { error: "Say why the solutions are rejected." };
    allowed = canApprove ? visible.filter((s) => !s.isDeleted) : [];
    apply = (id) => decideSolution(id, op === "approve" ? "APPROVED" : "REJECTED", comment, actor);
  } else if (op === "trash" || op === "restore") {
    allowed = can(user, "solutions", "delete") ? visible.filter((s) => s.isDeleted === (op === "restore")) : [];
    apply = (id) => (op === "trash" ? trashSolution(id, actor) : restoreSolution(id, actor));
  } else {
    return { error: "Choose an action." };
  }

  let done = 0;
  let firstError: string | undefined;
  for (const { id } of allowed) {
    try {
      await apply(id);
      done++;
    } catch (err) {
      if (!(err instanceof SolutionError)) throw err;
      firstError ??= err.message;
    }
  }
  revalidatePath("/solutions");
  if (!done) return { error: firstError ?? "You cannot change the selected solutions." };
  const skipped = ids.length - done;
  return { ok: true, message: `${done} solution(s) updated.${skipped ? ` ${skipped} could not be changed.` : ""}` };
}

/**
 * Phase 408: "Move to trash" and "Restore" of one row's menu on the solution list. It carries that
 * row's id alone (the list's toolbar buttons send every ticked row), is checked as the list's own
 * actions are (the delete permission, and the solution shared with the person), and stays on the
 * list, in the view it was in.
 */
export async function solutionRowAction(id: string, op: "trash" | "restore"): Promise<FormState> {
  const user = await requireUser();
  if (op !== "trash" && op !== "restore") return { error: "Choose an action." };
  if (!can(user, "solutions", "view") || !can(user, "solutions", "delete")) return { error: op === "trash" ? "You cannot delete solutions." : "You cannot restore solutions." };
  const s = await db.solution.findUnique({ where: { id: String(id) }, select: { id: true, authorId: true, sharedGroupIds: true, isDeleted: true } });
  // One answer for a solution that is not there and for one the person may not see.
  if (!s || !sharedWith(s, { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") })) return { error: "You cannot change this solution." };
  if (s.isDeleted !== (op === "restore")) return { error: op === "trash" ? "This solution is already in the trash." : "This solution is not in the trash." };
  if (op === "trash") await trashSolution(s.id, actorOf(user));
  else await restoreSolution(s.id, actorOf(user));
  revalidatePath("/solutions");
  return { ok: true, message: op === "trash" ? "Moved to the trash." : "Restored." };
}

export async function restore(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "solutions", "delete")) return { error: "You cannot restore solutions." };
  await restoreSolution(id, actorOf(user));
  const s = await db.solution.findUniqueOrThrow({ where: { id }, select: { number: true } });
  revalidatePath(`/solutions/${s.number}`);
}

// Topics ----------------------------------------------------------------------

const TopicSchema = z.object({
  name: z.string().trim().min(1, { error: "Enter a name." }).max(120),
  parentId: z
    .string()
    .optional()
    .transform((v) => v || null),
  ownerId: z
    .string()
    .optional()
    .transform((v) => v || null),
});

/** A topic owner must be an active technician (they hear of the topic's review and expiry dates). */
const technicianOwner = async (id: string | null) => !id || Boolean(await db.user.findFirst({ where: { id, isActive: true, userType: "TECHNICIAN" }, select: { id: true } }));

export async function addTopic(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "solutions", "edit")) return { error: "You cannot manage topics." };
  const parsed = TopicSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const dup = await db.solutionTopic.findFirst({ where: { name: parsed.data.name, parentId: parsed.data.parentId } });
  if (dup) return { fieldErrors: { name: ["A topic with this name already exists here."] } };
  // Phase 408: the list's own "New topic" names the topic it goes inside; one deleted meanwhile is said, not an error page.
  if (parsed.data.parentId && !(await db.solutionTopic.findUnique({ where: { id: parsed.data.parentId }, select: { id: true } }))) return { fieldErrors: { parentId: ["That topic no longer exists. Choose another."] } };
  if (!(await technicianOwner(parsed.data.ownerId))) return { fieldErrors: { ownerId: ["Choose an active technician."] } };
  const t = await db.solutionTopic.create({ data: parsed.data });
  await audit({ actorId: user.id, action: "create", entityType: "SolutionTopic", entityId: t.id, changes: parsed.data });
  revalidatePath("/solutions/topics");
  // Phase 408: the solution list shows the topics as a tree, with New topic on it.
  revalidatePath("/solutions");
  return { ok: true, message: "Topic added." };
}

export async function setTopicOwnerAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "solutions", "edit")) return { error: "You cannot manage topics." };
  const ownerId = String(formData.get("ownerId") ?? "") || null;
  // Phase 295: the topic's own owner may stay once switched off; a new owner must be an active technician.
  const held = (await db.solutionTopic.findUnique({ where: { id }, select: { ownerId: true } }))?.ownerId ?? null;
  if (ownerId !== held && !(await technicianOwner(ownerId))) return { fieldErrors: { ownerId: ["Choose an active technician."] } };
  const t = await db.solutionTopic.update({ where: { id }, data: { ownerId } });
  await audit({ actorId: user.id, action: "update", entityType: "SolutionTopic", entityId: id, changes: { ownerId } });
  revalidatePath("/solutions/topics");
  return { ok: true, message: `Owner of ${t.name} saved.` };
}

export async function deleteTopic(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "solutions", "edit")) return { error: "You cannot manage topics." };
  const [children, solutions] = await Promise.all([
    db.solutionTopic.count({ where: { parentId: id } }),
    db.solution.count({ where: { topicId: id, isDeleted: false } }),
  ]);
  if (children || solutions) return { error: "Move its sub-topics and solutions first." };
  await db.solutionTopic.delete({ where: { id } });
  await audit({ actorId: user.id, action: "delete", entityType: "SolutionTopic", entityId: id });
  revalidatePath("/solutions/topics");
  // Phase 408: the list's topic tree loses the topic too.
  revalidatePath("/solutions");
}
