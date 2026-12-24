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
import { removeFiles, saveFiles, storagePath, checkFiles, type StoredFile } from "@/lib/storage";
import { fileCapProblem, MAX_RECORD_FILES } from "@/lib/form-files";
import { boxName, isBoxKind, stageFileBox, type BoxKind } from "@/lib/stage-file-boxes";

export const ATTACHMENT_KINDS = ["problem", "change", "release", "project", "milestone", "task", "requestTask", "workTask"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export const isAttachmentKind = (v: unknown): v is AttachmentKind => typeof v === "string" && (ATTACHMENT_KINDS as readonly string[]).includes(v);

// Files one record keeps at most (the reference's "Maximum attachment limit reached"); Phase 194
// moved it beside the form's readers (pure).
export { MAX_RECORD_FILES, formFiles, formRemovals } from "@/lib/form-files";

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

type OwnerColumns = { requestId: string | null; commentId: string | null; solutionId: string | null; chatMessageId?: string | null } & Record<Column, string | null>;

/**
 * Who a file belongs to: one of the kinds above, "other" for a request, comment or solution file
 * (the download route checks those as before), or null when it has no owner or more than one of
 * of them, so one record's permission never covers another's file. A live chat file (Phase 347) is
 * never a record's: the download route checks the chat itself.
 */
export function attachmentOwner(a: OwnerColumns): { kind: AttachmentKind; id: string } | "other" | null {
  if (a.chatMessageId) return null;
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

/**
 * A record's files, newest first: its own (`slot` null, the default), or, for a release, the files
 * in one of its stage boxes (Phase 203).
 */
export function recordAttachments(kind: AttachmentKind, id: string, slot: string | null = null) {
  return db.attachment.findMany({
    where: { [KINDS[kind].column]: id, slot },
    orderBy: { createdAt: "desc" },
    select: { id: true, fileName: true, size: true, createdAt: true, uploadedBy: { select: { name: true } } },
  });
}

/** Every file a record keeps, in all its boxes: what the MAX_RECORD_FILES cap counts. */
export function countRecordFiles(kind: AttachmentKind, id: string) {
  return db.attachment.count({ where: { [KINDS[kind].column]: id } });
}

/**
 * Phase 203 (releases) and 204 (changes): whether a person may change the files in one of the
 * record's stage boxes: the record's edit scope, and the box's own stage under their release or
 * change roles (a later stage too, so its files can be gathered ahead of time; an earlier one as
 * the roles allow). A change's box must be on a stage of its workflow.
 */
export async function mayEditStageBox(user: AttachmentUser, kind: BoxKind, id: string, slot: string) {
  const b = stageFileBox(kind, slot);
  if (!b || !isTechnician(user)) return false;
  if (kind === "release") {
    const where = oneReleaseWhere(user, "edit", id);
    if (!where || !(await db.release.findFirst({ where, select: { id: true } }))) return false;
  } else {
    const where = oneChangeWhere(user, "edit", id);
    const c = where ? await db.change.findFirst({ where, select: { workflow: { select: { stages: true } } } }) : null;
    if (!c || !c.workflow.stages.includes(b.stage)) return false;
  }
  const rights = await stageRights(user, kind === "release" ? "RELEASE" : "CHANGE", id);
  return Boolean(rights?.canEdit(b.stage));
}

/** The history's detail for files in a box ("Testing: Test cases: plan.txt") or not. */
const filesDetail = (kind: AttachmentKind, slot: string | null, names: string) => {
  const b = slot && isBoxKind(kind) ? stageFileBox(kind, slot) : null;
  return b ? `${boxName(b)}: ${names}` : names;
};

const history = (kind: AttachmentKind, id: string, actorId: string, action: "attachment.added" | "attachment.removed", detail: string) =>
  db.auditLog.create({ data: { actorId, actorType: "user", action, entityType: KINDS[kind].entity, entityId: id, changes: { detail } } });

/**
 * Attaches files to a record the person may edit: the usual limits, at most MAX_RECORD_FILES on the
 * record (all its boxes together). Phase 203: `slot` puts them in one of a release's boxes.
 */
export async function attachToRecord(user: AttachmentUser, kind: AttachmentKind, id: string, files: File[], slot: string | null = null): Promise<{ ok: true; count: number } | { error: string }> {
  if (slot !== null && !(isBoxKind(kind) && stageFileBox(kind, slot))) return { error: "That box is not one of this record's." };
  const may = slot ? await mayEditStageBox(user, kind as BoxKind, id, slot) : await mayEditRecordFiles(user, kind, id);
  if (!may) return { error: "You cannot attach files to this record." };
  const real = files.filter((f) => f.size > 0);
  if (!real.length) return { error: "Choose a file to attach." };
  const problem = await checkFiles(real);
  if (problem) return { error: problem };
  const column = KINDS[kind].column;
  const already = await db.attachment.count({ where: { [column]: id } });
  if (already + real.length > MAX_RECORD_FILES) return { error: `A record keeps at most ${MAX_RECORD_FILES} files; this one has ${already}.` };
  let stored: StoredFile[] = [];
  try {
    stored = await saveFiles(real);
    await db.$transaction([
      db.attachment.createMany({ data: stored.map((f) => ({ ...f, [column]: id, slot, uploadedById: user.id })) }),
      db.auditLog.create({ data: { actorId: user.id, actorType: "user", action: "attachment.added", entityType: KINDS[kind].entity, entityId: id, changes: { detail: filesDetail(kind, slot, stored.map((f) => f.fileName).join(", ")) } } }),
    ]);
  } catch (err) {
    // Nothing half-done: the files written for a failed save go again.
    if (stored.length) await removeFiles(stored);
    throw err;
  }
  return { ok: true, count: stored.length };
}

// Phase 194: files on a record's new and edit forms (and every task form), as the reference's
// forms have their Attachments box. The form's checks run before anything is saved; the files go
// on once the record is.

const ownedHere = (a: Parameters<typeof attachmentOwner>[0], kind: AttachmentKind, id: string) => {
  const owner = attachmentOwner(a);
  return Boolean(owner && owner !== "other" && owner.kind === kind && owner.id === id);
};

/**
 * Checks a form's files before the record is saved, so a refused file leaves nothing behind (no
 * new record, no change to an existing one): only technicians; on an existing record (`id`) the
 * right to change its files, and the ticked files must be its own; the usual limits; and at most
 * MAX_RECORD_FILES on the record once the ticked ones are gone and the new ones are in. A new
 * record (`id` null) takes its creator's files without the edit check: creating it is enough, as
 * on the reference's New forms. Returns the message for the form's Attachments, or null.
 */
export async function checkFormFiles(user: AttachmentUser, kind: AttachmentKind, id: string | null, files: File[], removals: string[]): Promise<string | null> {
  if (!files.length && !removals.length) return null;
  if (!isTechnician(user) || (id && !(await KINDS[kind].canEdit(user, id)))) return "You cannot change the files of this record.";
  if (removals.length) {
    const rows = id ? await db.attachment.findMany({ where: { id: { in: removals } } }) : [];
    // Phase 203: the form holds the record's own files only, never one in a release's stage box.
    if (rows.length !== removals.length || !rows.every((a) => ownedHere(a, kind, id!) && a.slot === null)) return "That file is not one of this record's.";
  }
  const problem = await checkFiles(files);
  if (problem) return problem;
  const kept = id ? (await db.attachment.count({ where: { [KINDS[kind].column]: id } })) - removals.length : 0;
  return fileCapProblem(kept, files.length);
}

/**
 * Saves a record with the files from its form (checked first with checkFormFiles). The new files
 * are written to disk before the save and go again if it fails. Once the record is saved (`save`;
 * `idOf` names the record it saved, never one taken from the form), one transaction attaches them
 * ("File attached" in its history) and removes the ticked ones that are still its own ("Attachment
 * removed"); their stored files go after it commits. With no files and nothing ticked it is just
 * the save, with no history.
 */
export async function saveWithFormFiles<T>(user: { id: string }, kind: AttachmentKind, files: File[], removals: string[], save: () => Promise<T>, idOf: (saved: T) => string): Promise<T> {
  const stored = files.length ? await saveFiles(files) : [];
  let saved: T;
  try {
    saved = await save();
  } catch (err) {
    if (stored.length) await removeFiles(stored);
    throw err;
  }
  if (!stored.length && !removals.length) return saved;
  const id = idOf(saved);
  const def = KINDS[kind];
  let gone: { storageKey: string }[] = [];
  try {
    gone = await db.$transaction(async (tx) => {
      if (stored.length) {
        await tx.attachment.createMany({ data: stored.map((f) => ({ ...f, [def.column]: id, uploadedById: user.id })) });
        await tx.auditLog.create({ data: { actorId: user.id, actorType: "user", action: "attachment.added", entityType: def.entity, entityId: id, changes: { detail: stored.map((f) => f.fileName).join(", ") } } });
      }
      const rows = removals.length ? await tx.attachment.findMany({ where: { id: { in: removals }, [def.column]: id, slot: null } }) : [];
      const mine = rows.filter((a) => ownedHere(a, kind, id));
      if (mine.length) {
        await tx.attachment.deleteMany({ where: { id: { in: mine.map((a) => a.id) } } });
        await tx.auditLog.create({ data: { actorId: user.id, actorType: "user", action: "attachment.removed", entityType: def.entity, entityId: id, changes: { detail: mine.map((a) => a.fileName).join(", ") } } });
      }
      return mine;
    });
  } catch (err) {
    // A database failure just after the save: the record stands without them, and the files
    // written for it go again (as attachToRecord does). The error page follows, not a form
    // message that would read as if nothing was saved.
    if (stored.length) await removeFiles(stored);
    throw err;
  }
  // The rows are gone; the files on disk go too, best effort.
  await Promise.all(gone.map((a) => rm(storagePath(a.storageKey), { force: true }).catch(() => undefined)));
  return saved;
}

/** The files of several records of one kind (a Tasks tab's rows), each record's newest first. */
export async function filesByRecord(kind: AttachmentKind, ids: string[]) {
  const column = KINDS[kind].column;
  const rows = ids.length
    ? await db.attachment.findMany({ where: { [column]: { in: ids } }, orderBy: { createdAt: "desc" }, select: { id: true, fileName: true, size: true, [column]: true } })
    : [];
  const out = new Map<string, { id: string; fileName: string; size: number }[]>();
  for (const r of rows as unknown as ({ id: string; fileName: string; size: number } & Record<Column, string>)[]) {
    const key = r[column];
    out.set(key, [...(out.get(key) ?? []), { id: r.id, fileName: r.fileName, size: r.size }]);
  }
  return out;
}

/**
 * Removes one file by its id: the record it belongs to comes from the file itself, and the
 * person must be able to edit that record. Request, comment and solution files are not removed here.
 */
export async function removeRecordAttachment(user: AttachmentUser, attachmentId: string): Promise<{ ok: true; kind: AttachmentKind; id: string } | { error: string }> {
  const a = await db.attachment.findUnique({ where: { id: attachmentId } });
  const owner = a ? attachmentOwner(a) : null;
  if (!a || !owner || owner === "other") return { error: "You cannot remove this file." };
  // Phases 203 and 204: a file in a release's or change's box goes as its stage allows.
  const may = a.slot ? isBoxKind(owner.kind) && (await mayEditStageBox(user, owner.kind, owner.id, a.slot)) : await mayEditRecordFiles(user, owner.kind, owner.id);
  if (!may) return { error: "You cannot remove this file." };
  await db.attachment.delete({ where: { id: a.id } });
  await history(owner.kind, owner.id, user.id, "attachment.removed", filesDetail(owner.kind, a.slot, a.fileName));
  // The row is gone; the file on disk goes too, best effort.
  await rm(storagePath(a.storageKey), { force: true }).catch(() => undefined);
  return { ok: true, ...owner };
}
