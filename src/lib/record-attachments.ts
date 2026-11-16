// Phase 179: files on problems, changes, releases and projects, in the Attachment table that
// request and solution files use (one owner per file), with the same limits and blocked types
// (storage.ts) and the same access-checked download route. Only technicians reach these
// modules, so nobody else ever gets one of their files. Each kind names its own view and edit
// checks, history and page: a kind missing here is a type error, never another kind's check.
// Phase 181 adds a project's milestones and tasks, each with its own files, checked as their
// pages are: the project role's milestone or task rights, and what the role lets the person see.
// Phase 188 adds request tasks and problem, change and release tasks ("work" tasks), checked as
// their task pages are (taskContext to see the task, taskRights to change it).
// Server only.
import type { CurrentUser } from "@/lib/auth/user-context";
import { oneChangeWhere } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { oneProblemWhere } from "@/lib/problems/scope";
import { projectAccess, seesMilestone, seesTask } from "@/lib/projects/service";
import { oneReleaseWhere } from "@/lib/releases/scope";
import type { ScopedUser } from "@/lib/requests/scope";
import { stageRights } from "@/lib/stage-roles";
import { taskContext } from "@/lib/tasks/context";
import { taskRights } from "@/lib/tasks/operations";
import { rm } from "node:fs/promises";
import { removeFiles, saveFiles, storagePath, validateFiles, type StoredFile } from "@/lib/storage";

export const ATTACHMENT_KINDS = ["problem", "change", "release", "project", "milestone", "task", "requestTask", "workTask"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export const isAttachmentKind = (v: unknown): v is AttachmentKind => typeof v === "string" && (ATTACHMENT_KINDS as readonly string[]).includes(v);

/** Files one record keeps at most (the reference's "Maximum attachment limit reached"). */
export const MAX_RECORD_FILES = 50;

export type AttachmentUser = ScopedUser & { name: string; userType: string };
type Column = "problemId" | "changeId" | "releaseId" | "projectId" | "milestoneId" | "projectTaskId" | "requestTaskId" | "workTaskId";

type KindDef = {
  column: Column;
  /** The audit log's entity: the record's History tab reads it (a task page reads "Task"). */
  entity: "Problem" | "Change" | "Release" | "Project" | "ProjectMilestone" | "Task";
  canView: (user: AttachmentUser, id: string) => Promise<boolean>;
  /** The record page's own edit rights: the edit scope, and for changes and releases the stage roles too. */
  canEdit: (user: AttachmentUser, id: string) => Promise<boolean>;
  /** The record's page, to show the new list (problems, changes and releases go by number). */
  path: (id: string) => Promise<string | null>;
};

const stageEdit = async (user: AttachmentUser, module: "CHANGE" | "RELEASE", id: string) => {
  const rights = await stageRights(user, module, id);
  return Boolean(rights?.canEdit(rights.stage));
};

/**
 * What a person may do on a milestone, as its page decides: they must see it (a role limited to
 * its own milestones sees only those), and edit it with the role's milestone edit right.
 */
async function milestoneRights(user: AttachmentUser, id: string) {
  const m = await db.projectMilestone.findUnique({ where: { id, ...LIVE_MILESTONE }, select: { projectId: true, ownerId: true } });
  const access = m ? await projectAccess(user, m.projectId) : null;
  if (!m || !access || !seesMilestone(access, user.id, m)) return null;
  return { edit: access.milestones.edit, projectId: m.projectId };
}

/** The same for a project task, as its page and taskRights decide (task edit right, and seeing it). */
async function projectTaskRights(user: AttachmentUser, id: string) {
  const t = await db.projectTask.findUnique({ where: { id, ...LIVE_TASK }, select: { projectId: true, ownerId: true, milestone: { select: { ownerId: true } } } });
  const access = t ? await projectAccess(user, t.projectId) : null;
  if (!t || !access || !seesTask(access, user.id, t)) return null;
  return { edit: access.tasks.edit };
}

/**
 * Phase 188: a request task, or a problem's, change's or release's task, as its own page decides:
 * the person sees it when they may view its record (technicians only), and changes it when they
 * may edit the record. Null when the task is gone or out of reach.
 */
async function pageTaskRights(user: AttachmentUser, kind: "request" | "work", id: string) {
  const ctx = await taskContext(user as CurrentUser, kind, id);
  return ctx ? { edit: (await taskRights(user as CurrentUser, ctx)).canEdit } : null;
}

const KINDS: Record<AttachmentKind, KindDef> = {
  problem: {
    column: "problemId",
    entity: "Problem",
    canView: async (user, id) => {
      const where = oneProblemWhere(user, "view", id);
      return Boolean(where && (await db.problem.findFirst({ where, select: { id: true } })));
    },
    canEdit: async (user, id) => {
      const where = oneProblemWhere(user, "edit", id);
      return Boolean(where && (await db.problem.findFirst({ where, select: { id: true } })));
    },
    path: async (id) => {
      const r = await db.problem.findUnique({ where: { id }, select: { number: true } });
      return r ? `/problems/${r.number}` : null;
    },
  },
  change: {
    column: "changeId",
    entity: "Change",
    canView: async (user, id) => {
      const where = oneChangeWhere(user, "view", id);
      return Boolean(where && (await db.change.findFirst({ where, select: { id: true } })));
    },
    canEdit: async (user, id) => {
      const where = oneChangeWhere(user, "edit", id);
      return Boolean(where && (await db.change.findFirst({ where, select: { id: true } })) && (await stageEdit(user, "CHANGE", id)));
    },
    path: async (id) => {
      const r = await db.change.findUnique({ where: { id }, select: { number: true } });
      return r ? `/changes/${r.number}` : null;
    },
  },
  release: {
    column: "releaseId",
    entity: "Release",
    canView: async (user, id) => {
      const where = oneReleaseWhere(user, "view", id);
      return Boolean(where && (await db.release.findFirst({ where, select: { id: true } })));
    },
    canEdit: async (user, id) => {
      const where = oneReleaseWhere(user, "edit", id);
      return Boolean(where && (await db.release.findFirst({ where, select: { id: true } })) && (await stageEdit(user, "RELEASE", id)));
    },
    path: async (id) => {
      const r = await db.release.findUnique({ where: { id }, select: { number: true } });
      return r ? `/releases/${r.number}` : null;
    },
  },
  project: {
    column: "projectId",
    entity: "Project",
    canView: async (user, id) => Boolean(await projectAccess(user, id)),
    // A supporting file is not a project field: "Restrict completed" does not hold it back.
    canEdit: async (user, id) => Boolean((await projectAccess(user, id))?.projects.edit),
    path: async (id) => `/projects/${id}`,
  },
  // Like the project's: a file is not a field, so a closed milestone or task still takes one.
  milestone: {
    column: "milestoneId",
    entity: "ProjectMilestone",
    canView: async (user, id) => Boolean(await milestoneRights(user, id)),
    canEdit: async (user, id) => Boolean((await milestoneRights(user, id))?.edit),
    path: async (id) => {
      const m = await db.projectMilestone.findUnique({ where: { id }, select: { projectId: true } });
      return m ? `/projects/${m.projectId}/milestones/${id}` : null;
    },
  },
  task: {
    column: "projectTaskId",
    entity: "Task",
    canView: async (user, id) => Boolean(await projectTaskRights(user, id)),
    canEdit: async (user, id) => Boolean((await projectTaskRights(user, id))?.edit),
    path: async (id) => `/tasks/project/${id}`,
  },
  // Phase 188: like a project task's, a file is not a field, so a closed task still takes one.
  requestTask: {
    column: "requestTaskId",
    entity: "Task",
    canView: async (user, id) => Boolean(await pageTaskRights(user, "request", id)),
    canEdit: async (user, id) => Boolean((await pageTaskRights(user, "request", id))?.edit),
    path: async (id) => `/tasks/request/${id}`,
  },
  workTask: {
    column: "workTaskId",
    entity: "Task",
    canView: async (user, id) => Boolean(await pageTaskRights(user, "work", id)),
    canEdit: async (user, id) => Boolean((await pageTaskRights(user, "work", id))?.edit),
    path: async (id) => `/tasks/work/${id}`,
  },
};

const isTechnician = (user: AttachmentUser) => user.userType === "TECHNICIAN";

type OwnerColumns = { requestId: string | null; commentId: string | null; solutionId: string | null } & Record<Column, string | null>;

/**
 * Who a file belongs to: one of the kinds above, "other" for a request, comment or solution file
 * (the download route checks those as before), or null when it has no owner or more than one of
 * of them, so one record's permission never covers another's file.
 */
export function attachmentOwner(a: OwnerColumns): { kind: AttachmentKind; id: string } | "other" | null {
  const mine = ATTACHMENT_KINDS.filter((k) => a[KINDS[k].column]);
  if (!mine.length) return a.requestId || a.commentId || a.solutionId ? "other" : null;
  if (mine.length > 1 || a.requestId || a.commentId || a.solutionId) return null;
  return { kind: mine[0], id: a[KINDS[mine[0]].column]! };
}

/** What a person may do with a problem, change, release, project, milestone or task file (any kind of task): "edit", "view" or nothing. */
export async function recordAttachmentAccess(user: AttachmentUser, owner: { kind: AttachmentKind; id: string }): Promise<"edit" | "view" | null> {
  if (!isTechnician(user)) return null;
  const def = KINDS[owner.kind];
  if (await def.canEdit(user, owner.id)) return "edit";
  return (await def.canView(user, owner.id)) ? "view" : null;
}

export async function mayEditRecordFiles(user: AttachmentUser, kind: AttachmentKind, id: string) {
  return isTechnician(user) && KINDS[kind].canEdit(user, id);
}

export const recordPath = (kind: AttachmentKind, id: string) => KINDS[kind].path(id);

/** A record's files, newest first. */
export function recordAttachments(kind: AttachmentKind, id: string) {
  return db.attachment.findMany({
    where: { [KINDS[kind].column]: id },
    orderBy: { createdAt: "desc" },
    select: { id: true, fileName: true, size: true, createdAt: true, uploadedBy: { select: { name: true } } },
  });
}

const history = (kind: AttachmentKind, id: string, actorId: string, action: "attachment.added" | "attachment.removed", detail: string) =>
  db.auditLog.create({ data: { actorId, actorType: "user", action, entityType: KINDS[kind].entity, entityId: id, changes: { detail } } });

/** Attaches files to a record the person may edit: the usual limits, at most MAX_RECORD_FILES on the record. */
export async function attachToRecord(user: AttachmentUser, kind: AttachmentKind, id: string, files: File[]): Promise<{ ok: true; count: number } | { error: string }> {
  if (!(await mayEditRecordFiles(user, kind, id))) return { error: "You cannot attach files to this record." };
  const real = files.filter((f) => f.size > 0);
  if (!real.length) return { error: "Choose a file to attach." };
  const problem = validateFiles(real);
  if (problem) return { error: problem };
  const column = KINDS[kind].column;
  const already = await db.attachment.count({ where: { [column]: id } });
  if (already + real.length > MAX_RECORD_FILES) return { error: `A record keeps at most ${MAX_RECORD_FILES} files; this one has ${already}.` };
  let stored: StoredFile[] = [];
  try {
    stored = await saveFiles(real);
    await db.$transaction([
      db.attachment.createMany({ data: stored.map((f) => ({ ...f, [column]: id, uploadedById: user.id })) }),
      db.auditLog.create({ data: { actorId: user.id, actorType: "user", action: "attachment.added", entityType: KINDS[kind].entity, entityId: id, changes: { detail: stored.map((f) => f.fileName).join(", ") } } }),
    ]);
  } catch (err) {
    // Nothing half-done: the files written for a failed save go again.
    if (stored.length) await removeFiles(stored);
    throw err;
  }
  return { ok: true, count: stored.length };
}

/**
 * Removes one file by its id: the record it belongs to comes from the file itself, and the
 * person must be able to edit that record. Request, comment and solution files are not removed here.
 */
export async function removeRecordAttachment(user: AttachmentUser, attachmentId: string): Promise<{ ok: true; kind: AttachmentKind; id: string } | { error: string }> {
  const a = await db.attachment.findUnique({ where: { id: attachmentId } });
  const owner = a ? attachmentOwner(a) : null;
  if (!a || !owner || owner === "other" || !(await mayEditRecordFiles(user, owner.kind, owner.id))) return { error: "You cannot remove this file." };
  await db.attachment.delete({ where: { id: a.id } });
  await history(owner.kind, owner.id, user.id, "attachment.removed", a.fileName);
  // The row is gone; the file on disk goes too, best effort.
  await rm(storagePath(a.storageKey), { force: true }).catch(() => undefined);
  return { ok: true, ...owner };
}
