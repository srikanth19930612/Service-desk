// Phase 317: a solution's files on its Edit form (Phase 194's Attachments box, as problems, changes,
// releases and projects have it): new files to attach and the solution's own files ticked to remove.
// A solution's text is versioned and may wait for approval, but its files are not part of versions
// (the Versions card says so), so they change when the edit is saved, whatever happens to the text.
// The person's right to edit the solution is checked by the action first. Server only.
import { rm } from "node:fs/promises";
import { db } from "@/lib/db";
import { fileCapProblem } from "@/lib/form-files";
import { storagePath, validateFiles, type StoredFile } from "@/lib/storage";

/** The other owner columns a file can have; a solution's own file has none of them. */
const OTHER_OWNERS = ["requestId", "commentId", "problemId", "changeId", "releaseId", "projectId", "milestoneId", "projectTaskId", "requestTaskId", "workTaskId"] as const;

/** Whether a file is one of this solution's own. */
export function isSolutionFile(a: { solutionId: string | null } & Partial<Record<(typeof OTHER_OWNERS)[number], string | null>>, solutionId: string) {
  return a.solutionId === solutionId && !OTHER_OWNERS.some((c) => a[c]);
}

/** A solution's files for its Edit form, newest first. */
export const solutionFiles = (solutionId: string) =>
  db.attachment.findMany({ where: { solutionId }, orderBy: { createdAt: "desc" }, select: { id: true, fileName: true, size: true } });

/**
 * Checks the form's files before anything is saved: the ticked ones must be the solution's own, the
 * new ones within the usual limits, and the solution within the per-record cap once the ticked ones
 * are gone and the new ones are in. Returns the message for the form's Attachments, or null.
 */
export async function checkSolutionFiles(solutionId: string, files: File[], removals: string[]): Promise<string | null> {
  if (!files.length && !removals.length) return null;
  if (removals.length) {
    const rows = await db.attachment.findMany({ where: { id: { in: removals } } });
    if (rows.length !== removals.length || !rows.every((a) => isSolutionFile(a, solutionId))) return "That file is not one of this solution's.";
  }
  const problem = validateFiles(files);
  if (problem) return problem;
  const kept = (await db.attachment.count({ where: { solutionId } })) - removals.length;
  return fileCapProblem(kept, files.length);
}

/**
 * Once the solution is saved: attaches the stored files and removes the ticked ones still its own,
 * each recorded in its history ("File attached", "Attachment removed", with the names). The removed
 * files go from the disk after the transaction, best effort.
 */
export async function applySolutionFiles(actorId: string, solutionId: string, stored: StoredFile[], removals: string[]) {
  if (!stored.length && !removals.length) return;
  const gone = await db.$transaction(async (tx) => {
    const log = (action: string, names: string[]) => tx.auditLog.create({ data: { actorId, actorType: "user", action, entityType: "Solution", entityId: solutionId, changes: { detail: names.join(", ") } } });
    if (stored.length) {
      await tx.attachment.createMany({ data: stored.map((f) => ({ ...f, solutionId, uploadedById: actorId })) });
      await log("attachment.added", stored.map((f) => f.fileName));
    }
    const rows = removals.length ? await tx.attachment.findMany({ where: { id: { in: removals }, solutionId } }) : [];
    const mine = rows.filter((a) => isSolutionFile(a, solutionId));
    if (mine.length) {
      await tx.attachment.deleteMany({ where: { id: { in: mine.map((a) => a.id) } } });
      await log("attachment.removed", mine.map((a) => a.fileName));
    }
    return mine;
  });
  await Promise.all(gone.map((a) => rm(storagePath(a.storageKey), { force: true }).catch(() => undefined)));
}
