// Phase 316: removing a request's own files (Phase 179 built Remove for problems, changes, releases
// and projects, but left request files out). A file goes by its id alone: the request comes from the
// file, never from the page, so the right to edit one request never reaches another's file. Only the
// request's own files go here (the side panel's Attachments): a conversation's files belong to their
// reply or note, and a solution's to the solution. Server only.
import { rm } from "node:fs/promises";
import { db } from "@/lib/db";
import { recordHistory } from "@/lib/requests/history";
import { oneRequestWhere, type ScopedUser } from "@/lib/requests/scope";
import { storagePath } from "@/lib/storage";

type FileOwner = { requestId: string | null; commentId: string | null; solutionId: string | null } & Record<string, unknown>;

/** The other owner columns a file can have (Phase 179's records and their tasks). */
const OTHER_OWNERS = ["problemId", "changeId", "releaseId", "projectId", "milestoneId", "projectTaskId", "requestTaskId", "workTaskId"] as const;

/** The request a file belongs to as one of its own files, or null (a conversation's, another record's, or shared). */
export function requestFileOwner(a: FileOwner): string | null {
  if (!a.requestId || a.commentId || a.solutionId) return null;
  return OTHER_OWNERS.some((c) => a[c]) ? null : a.requestId;
}

const REFUSED = { error: "You cannot remove this file." } as const;

/**
 * Removes one of a request's own files: the person must be a technician who may edit the request
 * (its edit scope; an archived or trashed request is read-only). The history says "Attachment removed"
 * with the file's name; the stored file goes from the disk too, best effort.
 */
export async function removeRequestFile(user: ScopedUser & { userType: string }, attachmentId: string): Promise<{ ok: true; number: number } | { error: string }> {
  if (user.userType !== "TECHNICIAN") return REFUSED;
  const a = await db.attachment.findUnique({ where: { id: attachmentId } });
  const requestId = a ? requestFileOwner(a) : null;
  if (!a || !requestId) return REFUSED;
  const where = oneRequestWhere(user, "edit", requestId);
  const request = where ? await db.request.findFirst({ where, select: { id: true, number: true } }) : null;
  if (!request) return REFUSED;
  const gone = await db.$transaction(async (tx) => {
    // Gone meanwhile (removed in another tab): nothing to record.
    const { count } = await tx.attachment.deleteMany({ where: { id: a.id, requestId: request.id, commentId: null } });
    if (count) await recordHistory(tx, request.id, { id: user.id, type: "user" }, "attachment.removed", { files: [a.fileName] });
    return count > 0;
  });
  if (gone) await rm(storagePath(a.storageKey), { force: true }).catch(() => undefined);
  return { ok: true, number: request.number };
}
