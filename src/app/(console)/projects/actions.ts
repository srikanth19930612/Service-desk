"use server";

import { linkToProject, unlinkFromProject } from "@/lib/projects/links";
import { readRecordFieldInput } from "@/lib/record-fields";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { copyProject, saveProjectAsTemplate } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { addMilestone, canManagePeople, deleteTask, ProjectError, projectWhereFor, saveProject, saveTask, setMember, toggleMilestone, trashProject, type Actor, type ProjectInput } from "@/lib/projects/service";
import { readTaskFields } from "@/lib/tasks/fields";

const actorOf = (u: CurrentUser): Actor => ({ id: u.id, name: u.name, type: "user" });
function fail(err: unknown): FormState {
  if (err instanceof ProjectError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}
const text = (formData: FormData, k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : String(formData.get(k)).trim());

async function guard(user: CurrentUser, id: string, action: string) {
  const scope = projectWhereFor(user, action);
  return scope ? db.project.findFirst({ where: { AND: [scope, { id }] }, select: { id: true } }) : null;
}

export async function saveProjectAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (id ? !(await guard(user, id, "edit")) : !can(user, "projects", "create")) return { error: "You cannot change projects." };
  const raw = formToObject(formData);
  const s = (k: string) => (String(raw[k] ?? "").trim() === "" ? null : String(raw[k]).trim());
  if (id && s("ownerId")) {
    const current = await db.project.findUnique({ where: { id }, select: { ownerId: true } });
    if (current?.ownerId !== s("ownerId") && !(await canManagePeople(user, id))) return { error: "Only the project manager can hand the project to someone else." };
  }
  let projectId: string;
  try {
    projectId = (
      await saveProject(
        id,
        {
          title: s("title") ?? "",
          description: s("description"),
          status: (s("status") ?? "PLANNED") as ProjectInput["status"],
          // Only an active type; anything else posted is dropped.
          typeId: s("typeId") ? ((await db.projectType.findFirst({ where: { id: s("typeId")!, isActive: true }, select: { id: true } }))?.id ?? null) : null,
          ownerId: s("ownerId"),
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
        { templateId: s("templateId") ?? undefined, custom: readRecordFieldInput(formData) },
      )
    ).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/projects");
  redirect(`/projects/${projectId}`);
}

async function step(id: string, fn: (u: CurrentUser) => Promise<unknown>, message?: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "edit"))) return { error: "You cannot change this project." };
  try {
    await fn(user);
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/projects/${id}`);
  return { ok: true, message };
}

export async function memberAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await canManagePeople(user, id))) return { error: "Only the project manager can change members." };
  const userId = text(formData, "userId");
  if (!userId) return { fieldErrors: { userId: ["Choose a person."] } } satisfies FormState;
  const role = text(formData, "role") as "MANAGER" | "MEMBER" | "STAKEHOLDER" | null;
  return step(id, (u) => setMember(id, userId, role ?? "MEMBER", actorOf(u)), "Member saved.");
}

export async function removeMemberAction(id: string, userId: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await canManagePeople(user, id))) return { error: "Only the project manager can change members." };
  return step(id, (u) => setMember(id, userId, null, actorOf(u)));
}

export async function milestoneAction(id: string, _: FormState, formData: FormData) {
  const due = text(formData, "dueDate");
  return step(id, (u) => addMilestone(id, text(formData, "title") ?? "", due ? new Date(`${due}T00:00:00Z`) : null, actorOf(u)), "Milestone added.");
}

export async function toggleMilestoneAction(id: string, milestoneId: string) {
  return step(id, (u) => toggleMilestone(id, milestoneId, actorOf(u)));
}

export async function taskAction(id: string, taskId: string | null, _: FormState, formData: FormData) {
  const day = (k: string) => {
    const v = text(formData, k);
    return v ? new Date(`${v}T00:00:00Z`) : null;
  };
  return step(
    id,
    (u) =>
      saveTask(
        id,
        taskId,
        {
          title: text(formData, "title") ?? "",
          description: text(formData, "description"),
          milestoneId: text(formData, "milestoneId"),
          ownerId: text(formData, "ownerId"),
          startDate: day("startDate"),
          dueDate: day("dueDate"),
          percent: text(formData, "percent") ?? 0,
          estimatedHours: text(formData, "estimatedHours"),
          ...readTaskFields(formData),
        },
        actorOf(u),
      ),
    taskId ? "Task saved." : "Task added.",
  );
}

export async function deleteTaskAction(id: string, taskId: string) {
  return step(id, (u) => deleteTask(id, taskId, actorOf(u)));
}

export async function trashProjectAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "delete"))) return { error: "You cannot delete this project." };
  await trashProject(id, actorOf(user));
  revalidatePath("/projects");
  redirect("/projects");
}

export async function linkProjectAction(id: string, kind: "request" | "change", _: FormState, formData: FormData): Promise<FormState> {
  const number = Number(String(formData.get("number") ?? "").replace(/\D/g, ""));
  return step(id, (u) => linkToProject(id, kind, number, u), kind === "request" ? "Request linked." : "Change linked.");
}

export async function unlinkProjectAction(id: string, kind: "request" | "change", recordId: string): Promise<FormState> {
  return step(id, (u) => unlinkFromProject(id, kind, recordId, u.id));
}

export async function copyProjectAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await guard(user, id, "view")) || !can(user, "projects", "create")) return { error: "You cannot copy this project." };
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
  if (!(await guard(user, id, "view")) || !can(user, "admin.assets", "manage")) return { error: "You cannot save project templates." };
  try {
    await saveProjectAsTemplate(id, String(formData.get("name") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/admin/operations-templates");
  return { ok: true, message: "Saved as a project template." };
}
