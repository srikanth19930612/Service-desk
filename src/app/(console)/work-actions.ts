"use server";

// Notes, tasks and time entries on problems (and, later, changes and releases).
// Each action re-checks that the user may edit the owning record.
import { moveTask } from "@/lib/tasks/order";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addWorkTasksFromTemplates } from "@/lib/work/task-templates";
import type { WorkTemplateKind } from "@/lib/work/template-tasks";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import { formToObject, type FormState } from "@/lib/form";
import { mayDeleteAnyNote, ownerPathFor } from "@/lib/work/access";
import { readRecordFieldInput } from "@/lib/record-fields";
import { checkFormFiles, formFiles, formRemovals, saveWithFormFiles } from "@/lib/record-attachments";
import { readTaskFields, readTaskBase } from "@/lib/tasks/fields";
import { sendRecordNotification } from "@/lib/record-notifications";
import type { NotifyKind } from "@/lib/record-notify";
import {
  addLog,
  addNote,
  addTask,
  deleteLog,
  deleteNote,
  deleteTask,
  editNote,
  setTaskStatus,
  updateTask,
  WorkError,
  type Owner,
  type OwnerKind,
  type WorkTaskStatus,
} from "@/lib/work/items";

async function run(kind: OwnerKind, id: string, fn: (owner: Owner, user: CurrentUser) => Promise<unknown>, message?: string): Promise<FormState> {
  const user = await requireUser();
  const owner = { kind, id };
  const path = await ownerPathFor(user, owner);
  if (!path) return { error: "You cannot change this record." };
  try {
    await fn(owner, user);
  } catch (err) {
    if (err instanceof WorkError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath(path);
  // Task pages show the same tasks.
  revalidatePath("/tasks/[kind]/[id]", "page");
  return { ok: true, message };
}

const actorOf = (u: CurrentUser) => ({ id: u.id, name: u.name, type: "user" as const });

export async function addNoteAction(kind: OwnerKind, id: string, _: FormState, formData: FormData) {
  return run(kind, id, (o, u) => addNote(o, String(formData.get("body") ?? ""), actorOf(u)), "Note added.");
}

/** Phase 319: changes one of the person's own notes. */
export async function editNoteAction(kind: OwnerKind, id: string, noteId: string, _: FormState, formData: FormData) {
  return run(kind, id, (o, u) => editNote(o, noteId, String(formData.get("body") ?? ""), actorOf(u)), "Note saved.");
}

export async function deleteNoteAction(kind: OwnerKind, id: string, noteId: string) {
  // Phase 322: someone who may delete the record may delete anyone's note on it.
  return run(kind, id, async (o, u) => deleteNote(o, noteId, actorOf(u), { anyNote: await mayDeleteAnyNote(u, o) }));
}

/** Phase 200: Send notification on a change or release, for people who may add its notes. */
export async function notifyRecordAction(kind: NotifyKind, id: string, _: FormState, formData: FormData) {
  let sent = 0;
  const state = await run(kind, id, async (_o, u) => {
    sent = await sendRecordNotification(
      kind,
      id,
      { roles: formData.getAll("roles"), groups: formData.getAll("groups"), to: formData.get("to"), cc: formData.get("cc"), bcc: formData.get("bcc"), subject: formData.get("subject"), message: formData.get("message") },
      actorOf(u),
    );
  });
  return state?.ok ? { ...state, message: `Notification sent to ${sent} ${sent === 1 ? "person" : "people"}.` } : state;
}

/** Phase 194: the task form's files, checked before anything is saved: the files to add and remove, or the form's error. */
async function taskFormFiles(taskId: string | null, formData: FormData): Promise<{ files: File[]; removals: string[] } | { error: FormState }> {
  const files = formFiles(formData);
  const removals = formRemovals(formData);
  const fileError = await checkFormFiles(await requireUser(), "workTask", taskId, files, removals);
  return fileError ? { error: { fieldErrors: { files: [fileError] } } } : { files, removals };
}

export async function addTaskAction(kind: OwnerKind, id: string, stage: string | null, _: FormState, formData: FormData) {
  const raw = formToObject(formData);
  const picked = await taskFormFiles(null, formData);
  if ("error" in picked) return picked.error;
  return run(
    kind,
    id,
    (o, u) =>
      saveWithFormFiles(
        u,
        "workTask",
        picked.files,
        [],
        () =>
          addTask(
            o,
            {
              title: String(raw.title ?? ""),
              ...readTaskBase(formData),
              stage,
              ...readTaskFields(formData),
            },
            actorOf(u),
            { custom: readRecordFieldInput(formData) },
          ),
        (t) => t.id,
      ),
    "Task added.",
  );
}

export async function updateTaskAction(kind: OwnerKind, id: string, taskId: string, _: FormState, formData: FormData) {
  const raw = formToObject(formData);
  const picked = await taskFormFiles(taskId, formData);
  if ("error" in picked) return picked.error;
  return run(
    kind,
    id,
    (o, u) =>
      saveWithFormFiles(
        u,
        "workTask",
        picked.files,
        picked.removals,
        () =>
          updateTask(
            o,
            taskId,
            {
              title: String(raw.title ?? ""),
              // Only what the form showed (its task layout): hidden fields keep their values.
              ...readTaskBase(formData),
              ...readTaskFields(formData),
            },
            actorOf(u),
            { custom: readRecordFieldInput(formData) },
          ),
        (t) => t.id,
      ),
    "Task saved.",
  );
}

/** Phase 198: a problem's, change's or release's Add task from template; back to its Tasks tab. */
export async function addTasksFromTemplatesAction(kind: WorkTemplateKind, id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const result = await addWorkTasksFromTemplates(user, kind, id, formData.getAll("templateIds").map(String));
  if ("error" in result) return { error: result.error };
  revalidatePath(result.path);
  revalidatePath("/tasks/[kind]/[id]", "page");
  redirect(`${result.path}?tab=tasks&added=${result.added}`);
}

export async function taskStatusAction(kind: OwnerKind, id: string, taskId: string, status: WorkTaskStatus) {
  return run(kind, id, (o, u) => setTaskStatus(o, taskId, status, actorOf(u)));
}

export async function deleteTaskAction(kind: OwnerKind, id: string, taskId: string) {
  return run(kind, id, (o, u) => deleteTask(o, taskId, actorOf(u)));
}

export async function addLogAction(kind: OwnerKind, id: string, _: FormState, formData: FormData) {
  const raw = formToObject(formData);
  const hours = Number(raw.hours || 0);
  const minutes = Number(raw.minutes || 0);
  return run(
    kind,
    id,
    (o, u) =>
      addLog(
        o,
        { minutes: Math.round(hours * 60 + minutes), description: String(raw.description ?? "") || null, typeId: String(raw.typeId ?? "") || null, otherCharges: String(raw.otherCharges ?? "").trim() || 0 },
        actorOf(u),
      ),
    "Time logged.",
  );
}

export async function deleteLogAction(kind: OwnerKind, id: string, logId: string) {
  return run(kind, id, (o, u) => deleteLog(o, logId, actorOf(u)));
}

/** Moves a task up or down on the record's Tasks tab. */
export async function moveTaskAction(kind: OwnerKind, id: string, taskId: string, direction: "up" | "down") {
  // Project tasks keep their date order (see src/lib/tasks/order.ts).
  if (kind === "project") return { error: "Project tasks run in date order." };
  return run(kind, id, () => moveTask(kind, id, taskId, direction));
}
