"use server";

import { linkToProject, unlinkFromProject } from "@/lib/projects/links";
import { readRecordFieldInput } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { copyProject, saveProjectAsTemplate } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { formToObject, type FormState } from "@/lib/form";
import { addMilestone, moveMilestone, setMilestoneOwner, toggleMilestone } from "@/lib/projects/milestones";
import {
  defaultMemberRoleId,
  deleteTask,
  ProjectError,
  projectAccess,
  restoreProjects,
  deleteProjectsForGood,
  saveProject,
  setProjectClosed,
  saveProjectRule,
  saveTask,
  seesMilestone,
  seesTask,
  setMember,
  trashProject,
  type Actor,
  type ProjectAccess,
} from "@/lib/projects/service";
import { moveBoardTask } from "@/lib/projects/board-move";
import { addTasksFromTemplates } from "@/lib/projects/task-templates";
import { viewerTimeZone } from "@/lib/time";
import { RULE_KEYS, type RuleKey } from "@/lib/projects/rules";
import { recordNumber } from "@/lib/record-number";
import { readTaskFields } from "@/lib/tasks/fields";
import { checkFormFiles, formFiles, formRemovals, saveWithFormFiles } from "@/lib/record-attachments";
import { pageMark, seenOptions, skipStale } from "@/lib/edit-collisions";

const actorOf = (u: CurrentUser): Actor => ({ id: u.id, name: u.name, type: "user" });
function fail(err: unknown): FormState {
  if (err instanceof ProjectError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}
const text = (formData: FormData, k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : String(formData.get(k)).trim());

export async function saveProjectAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const access = id ? await projectAccess(user, id) : null;
  if (id ? !access?.projects.edit : !can(user, "projects", "create")) return { error: "You cannot change projects." };
  // Phase 194: the form's files, checked before anything is saved.
  const files = formFiles(formData);
  const removals = formRemovals(formData);
  const fileError = await checkFormFiles(user, "project", id, files, removals);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  const raw = formToObject(formData);
  const s = (k: string) => (String(raw[k] ?? "").trim() === "" ? null : String(raw[k]).trim());
  // Phase 334: a manager someone set after the page was drawn is left as it is (`keepOwner`) for a
  // person who may not hand the project on; any other manager they send is refused.
  let keepOwner = false;
  if (id && s("ownerId") && !access?.manageMembers) {
    const current = await db.project.findUnique({ where: { id }, select: { ownerId: true } });
    const posted: Record<string, unknown> = { ownerId: s("ownerId") };
    keepOwner = (await skipStale("Project", id, pageMark(formData), posted, current ?? {}, ["ownerId"])).length > 0;
    if (!keepOwner && current?.ownerId !== s("ownerId")) return { error: "Only the project manager can hand the project to someone else." };
  }
  let projectId: string;
  try {
    projectId = (
      await saveWithFormFiles(user, "project", files, removals, async () => saveProject(
        id,
        {
          title: s("title") ?? "",
          description: s("description"),
          statusId: s("statusId"),
          // Only an active type, or (Phase 295) the type the project already has once switched off;
          // anything else posted is dropped.
          typeId: s("typeId")
            ? ((await db.projectType.findFirst({
                where: { id: s("typeId")!, OR: [{ isActive: true }, ...(id ? [{ projects: { some: { id } } }] : [])] },
                select: { id: true },
              }))?.id ?? null)
            : null,
          ...(keepOwner ? {} : { ownerId: s("ownerId") }),
          percentComplete: s("percentComplete"),
          projectedEnd: s("projectedEnd") as never,
          startDate: s("startDate") as never,
          endDate: s("endDate") as never,
          estimatedHours: s("estimatedHours"),
          code: s("code"),
          priorityId: s("priorityId"),
          requesterId: s("requesterId"),
          departmentId: s("departmentId"),
          siteId: s("siteId"),
          estimatedCost: s("estimatedCost"),
        },
        actorOf(user),
        // Phase 275: an edit page opened before someone else's change asks before putting their values back.
        { templateId: s("templateId") ?? undefined, custom: readRecordFieldInput(formData), ...(id ? seenOptions(formData, user) : {}) },
      ), (p) => p.id)
    ).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/projects");
  redirect(`/projects/${projectId}`);
}

/**
 * Runs one change to a project when the person's rights allow it (`allowed` gets their access
 * and returns whether this change is theirs to make).
 */
async function step(id: string, allowed: (a: ProjectAccess, u: CurrentUser) => boolean | Promise<boolean>, fn: (u: CurrentUser) => Promise<unknown>, message?: string): Promise<FormState> {
  const user = await requireUser();
  const access = await projectAccess(user, id);
  if (!access || !(await allowed(access, user))) return { error: "You cannot change this project." };
  try {
    await fn(user);
  } catch (err) {
    return fail(err);
  }
  // The layout too: the milestone pages under the project.
  revalidatePath(`/projects/${id}`, "layout");
  // Task pages show the same tasks.
  revalidatePath("/tasks/[kind]/[id]", "page");
  return { ok: true, message };
}

const milestoneOf = (projectId: string, milestoneId: string | null) =>
  milestoneId ? db.projectMilestone.findFirst({ where: { id: milestoneId, projectId, ...LIVE_MILESTONE }, select: { ownerId: true } }) : Promise.resolve(null);
const taskOf = (projectId: string, taskId: string) => db.projectTask.findFirst({ where: { id: taskId, projectId, ...LIVE_TASK }, select: { ownerId: true, milestone: { select: { ownerId: true } } } });

/** The Settings tab: turns one of the project's own rules on or off (for those who may edit the project). */
export async function projectRuleAction(id: string, key: RuleKey, on: boolean): Promise<FormState> {
  if (!RULE_KEYS.includes(key)) return { error: "Unknown setting." };
  return step(id, (a) => a.projects.edit, (u) => saveProjectRule(id, key, on, actorOf(u)), on ? "Turned on." : "Turned off.");
}

export async function memberAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const userId = text(formData, "userId");
  if (!userId) return { fieldErrors: { userId: ["Choose a person."] } } satisfies FormState;
  const roleId = text(formData, "roleId") ?? (await defaultMemberRoleId());
  if (!roleId) return { fieldErrors: { roleId: ["Choose a role."] } } satisfies FormState;
  return step(id, (a) => a.manageMembers, (u) => setMember(id, userId, roleId, actorOf(u)), "Member saved.");
}

export async function removeMemberAction(id: string, userId: string): Promise<FormState> {
  return step(id, (a) => a.manageMembers, (u) => setMember(id, userId, null, actorOf(u)));
}

export async function milestoneAction(id: string, _: FormState, formData: FormData) {
  const due = text(formData, "dueDate");
  const ownerId = text(formData, "ownerId");
  return step(
    id,
    // Someone who sees only their own milestones adds milestones they own.
    (a, u) => a.milestones.add && seesMilestone(a, u.id, { ownerId }),
    (u) => addMilestone(id, text(formData, "title") ?? "", due ? new Date(`${due}T00:00:00Z`) : null, actorOf(u), ownerId),
    "Milestone added.",
  );
}

export async function toggleMilestoneAction(id: string, milestoneId: string) {
  return step(
    id,
    async (a, u) => {
      const m = await milestoneOf(id, milestoneId);
      return a.milestones.edit && Boolean(m) && seesMilestone(a, u.id, m!);
    },
    (u) => toggleMilestone(id, milestoneId, actorOf(u)),
  );
}

/** "Organize": one place up or down in the project's milestone order. */
export async function moveMilestoneAction(id: string, milestoneId: string, direction: "up" | "down") {
  return step(
    id,
    async (a, u) => {
      const m = await milestoneOf(id, milestoneId);
      return a.milestones.edit && !a.limit && Boolean(m) && seesMilestone(a, u.id, m!);
    },
    (u) => moveMilestone(id, milestoneId, direction, actorOf(u)),
  );
}

export async function milestoneOwnerAction(id: string, milestoneId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ownerId = text(formData, "ownerId");
  return step(
    id,
    async (a, u) => {
      const m = await milestoneOf(id, milestoneId);
      return a.milestones.edit && Boolean(m) && seesMilestone(a, u.id, m!) && seesMilestone(a, u.id, { ownerId });
    },
    (u) => setMilestoneOwner(id, milestoneId, ownerId, actorOf(u)),
    "Milestone owner saved.",
  );
}

export async function taskAction(id: string, taskId: string | null, _: FormState, formData: FormData) {
  // Phase 194: the form's files, checked before anything is saved (the task's own rights below).
  const files = formFiles(formData);
  const removals = formRemovals(formData);
  const fileError = await checkFormFiles(await requireUser(), "task", taskId, files, removals);
  if (fileError) return { fieldErrors: { files: [fileError] } } satisfies FormState;
  const day = (k: string) => {
    const v = text(formData, k);
    return v ? new Date(`${v}T00:00:00Z`) : null;
  };
  // Only what the form showed (the task layout may hide a field): the rest keeps its value.
  const input: Record<string, unknown> = readTaskFields(formData);
  if (formData.has("title")) input.title = text(formData, "title") ?? "";
  for (const k of ["description", "milestoneId", "ownerId", "estimatedHours"]) if (formData.has(k)) input[k] = text(formData, k);
  for (const k of ["startDate", "dueDate"]) if (formData.has(k)) input[k] = day(k);
  if (formData.has("percent")) input.percent = text(formData, "percent") ?? 0;
  return step(
    id,
    async (a, u) => {
      const t = taskId ? await taskOf(id, taskId) : null;
      if (taskId) {
        if (!a.tasks.edit || !t || !seesTask(a, u.id, t)) return false;
      } else if (!a.tasks.add) return false;
      // The task must stay among the ones this person sees (a hidden field keeps what it had).
      const ownerId = formData.has("ownerId") ? text(formData, "ownerId") : (t?.ownerId ?? null);
      const milestone = formData.has("milestoneId") ? await milestoneOf(id, text(formData, "milestoneId")) : (t?.milestone ?? null);
      return seesTask(a, u.id, { ownerId, milestone });
    },
    (u) => saveWithFormFiles(u, "task", files, removals, () => saveTask(id, taskId, input as Parameters<typeof saveTask>[2], actorOf(u), { custom: readRecordFieldInput(formData) }), (t) => t.id),
    taskId ? "Task saved." : "Task added.",
  );
}

/** The task board's "Move to": the priority, owner or progress the chosen column stands for. */
export async function moveTaskAction(id: string, taskId: string, group: string, _: FormState, formData: FormData): Promise<FormState> {
  return step(id, (a) => a.tasks.edit, (u) => moveBoardTask(u, id, taskId, group, text(formData, "value")), "Task moved.");
}

export async function deleteTaskAction(id: string, taskId: string) {
  return step(
    id,
    async (a, u) => {
      const t = await taskOf(id, taskId);
      return a.tasks.delete && Boolean(t) && seesTask(a, u.id, t!);
    },
    (u) => deleteTask(id, taskId, actorOf(u)),
  );
}

/** Phase 178: Close and Reopen on the project page (through the project's save and its rules). */
export async function setProjectClosedAction(id: string, close: boolean): Promise<FormState> {
  return step(id, (a) => a.projects.edit, (u) => setProjectClosed(id, close, actorOf(u)), close ? "Project closed." : "Project reopened.");
}

/** Phase 178: Add task from template: tasks from the ticked task templates, then the Tasks tab. */
export async function addTasksFromTemplatesAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const result = await addTasksFromTemplates(user, id, formData.getAll("templateIds").map(String), text(formData, "milestoneId"), viewerTimeZone());
  if ("error" in result) return { error: result.error };
  revalidatePath(`/projects/${id}`, "layout");
  redirect(`/projects/${id}?tab=tasks&added=${result.added}`);
}

export async function trashProjectAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await projectAccess(user, id))?.projects.delete) return { error: "You cannot delete this project." };
  await trashProject(id, actorOf(user));
  revalidatePath("/projects");
  redirect("/projects");
}

/**
 * Phase 146: Delete on the project list, for the selected projects the person may delete
 * (`op` = trash); from Phase 175 also Restore on its Trash (`op` = restore), and from Phase 189
 * Delete there, for good (`op` = purge). Any other op does nothing.
 */
export async function bulkProjectAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const op = formData.get("op");
  if (op !== "trash" && op !== "restore" && op !== "purge") return { error: "Choose what to do with the selected projects." };
  const restore = op === "restore";
  const ids = [...new Set(formData.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) return { error: restore ? "Select at least one project to restore." : "Select at least one project to delete." };
  if (ids.length > 100) return { error: "Select at most 100 projects at a time." };
  if (op === "purge") {
    const gone = await deleteProjectsForGood(user, ids, actorOf(user));
    revalidatePath("/projects");
    if (!gone) return { error: "You cannot delete the selected projects." };
    const skipped = ids.length - gone;
    return { ok: true, message: `${gone} project(s) deleted for good.${skipped ? ` ${skipped} could not be deleted.` : ""}` };
  }
  if (restore) {
    const back = await restoreProjects(user, ids, actorOf(user));
    revalidatePath("/projects");
    if (!back) return { error: "You cannot restore the selected projects." };
    const skipped = ids.length - back;
    return { ok: true, message: `${back} project(s) restored.${skipped ? ` ${skipped} could not be restored.` : ""}` };
  }
  let done = 0;
  for (const id of ids) {
    if (!(await projectAccess(user, id))?.projects.delete) continue;
    await trashProject(id, actorOf(user));
    done++;
  }
  revalidatePath("/projects");
  if (!done) return { error: "You cannot delete the selected projects." };
  const skipped = ids.length - done;
  return { ok: true, message: `${done} project(s) deleted.${skipped ? ` ${skipped} could not be deleted.` : ""}` };
}

export async function linkProjectAction(id: string, kind: "request" | "change", _: FormState, formData: FormData): Promise<FormState> {
  const number = recordNumber(String(formData.get("number") ?? "")) ?? 0;
  const relation = formData.get("relation") === "INITIATED" ? "INITIATED" : "CAUSED";
  return step(id, (a) => a.projects.edit, (u) => linkToProject(id, kind, number, u, relation), kind === "request" ? "Request linked." : "Change linked.");
}

export async function unlinkProjectAction(id: string, kind: "request" | "change", recordId: string): Promise<FormState> {
  return step(id, (a) => a.projects.edit, (u) => unlinkFromProject(id, kind, recordId, u));
}

export async function copyProjectAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  // SEC-22: copying is a console action, a technician's only, whatever rights a role grants.
  if (user.userType !== "TECHNICIAN" || !(await projectAccess(user, id)) || !can(user, "projects", "create")) return { error: "You cannot copy this project." };
  let copyId: string;
  try {
    copyId = (await copyProject(id, actorOf(user), { title: String(formData.get("title") ?? ""), withPlan: formData.get("withPlan") === "on" })).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/projects");
  redirect(`/projects/${copyId}`);
}

export async function saveProjectAsTemplateAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await projectAccess(user, id)) || !can(user, "admin.assets", "manage")) return { error: "You cannot save project templates." };
  try {
    await saveProjectAsTemplate(id, String(formData.get("name") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/admin/operations-templates");
  return { ok: true, message: "Saved as a project template." };
}
