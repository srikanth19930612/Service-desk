"use server";

import { problemWhereFor } from "@/lib/problems/scope";
import { changeWhereFor } from "@/lib/changes/scope";
import { releaseWhereFor } from "@/lib/releases/scope";
import { revalidatePath } from "next/cache";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, type FormState } from "@/lib/form";
import { addReminder, deleteReminder, deleteReminders, ReminderError, reminderSchemas, setRemindersCompleted, updateReminder } from "@/lib/reminders";
import { zoneOf } from "@/lib/time";
import { oneRequestWhere } from "@/lib/requests/scope";

export type ReminderRecordKind = "request" | "problem" | "change" | "release";

/** Every page that lists reminders. */
function revalidateReminders() {
  revalidatePath("/reminders");
  revalidatePath("/");
  revalidatePath("/dashboard");
  revalidatePath("/portal/reminders");
  for (const p of ["/requests/[number]", "/problems/[number]", "/changes/[number]", "/releases/[number]", "/portal/requests/[number]"]) revalidatePath(p, "page");
}

const failed = (err: unknown): FormState => {
  if (err instanceof ReminderError) return err.field ? { fieldErrors: { [err.field]: [err.message] } } : { error: err.message };
  throw err;
};

/** The record's number when the person may see it. */
async function visibleRecord(user: CurrentUser, kind: ReminderRecordKind, id: string) {
  if (kind === "request") {
    const where = oneRequestWhere(user, "view", id);
    return where ? db.request.findFirst({ where, select: { number: true } }) : null;
  }
  const scope = kind === "problem" ? problemWhereFor(user, "view") : kind === "change" ? changeWhereFor(user, "view") : releaseWhereFor(user, "view");
  if (!scope) return null;
  const where = { AND: [scope as never, { id }] };
  return kind === "problem"
    ? db.problem.findFirst({ where, select: { number: true } })
    : kind === "change"
      ? db.change.findFirst({ where, select: { number: true } })
      : db.release.findFirst({ where, select: { number: true } });
}

/** A reminder about a record the person may see (re-checked here), from its Reminders tab or Actions menu. */
export async function addRecordReminderAction(kind: ReminderRecordKind, recordId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") return { error: "Reminders are for technicians." };
  const parsed = parseForm(reminderSchemas(zoneOf(user)).ReminderSchema, formData);
  if (!parsed.ok) return parsed.state;
  const record = await visibleRecord(user, kind, recordId);
  if (!record) return { error: `That ${kind} is not available.` };
  try {
    await addReminder(
      user.id,
      parsed.data,
      kind === "request" ? recordId : null,
      kind === "problem" ? recordId : null,
      kind === "change" ? { changeId: recordId } : kind === "release" ? { releaseId: recordId } : {},
    );
  } catch (err) {
    return failed(err);
  }
  revalidateReminders();
  return { ok: true, message: "Reminder set." };
}

/** A reminder about a request (bound), or about nothing in particular. */
export async function addReminderAction(requestId: string | null, state: FormState, formData: FormData): Promise<FormState> {
  if (requestId) return addRecordReminderAction("request", requestId, state, formData);
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") return { error: "Reminders are for technicians." };
  const parsed = parseForm(reminderSchemas(zoneOf(user)).ReminderSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await addReminder(user.id, parsed.data);
  } catch (err) {
    return failed(err);
  }
  revalidateReminders();
  return { ok: true, message: "Reminder set." };
}

export async function addProblemReminderAction(problemId: string, state: FormState, formData: FormData): Promise<FormState> {
  return addRecordReminderAction("problem", problemId, state, formData);
}

/** Edits one of the person's own reminders (technicians and requesters alike). */
export async function updateReminderAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(reminderSchemas(zoneOf(user)).ReminderEditSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    if (!(await updateReminder(user.id, id, parsed.data))) return { error: "That reminder is not yours or no longer exists." };
  } catch (err) {
    return failed(err);
  }
  revalidateReminders();
  return { ok: true, message: "Reminder saved." };
}

export async function deleteReminderAction(id: string): Promise<FormState> {
  const user = await requireUser();
  await deleteReminder(user.id, id);
  revalidateReminders();
  return { ok: true, message: "Reminder removed." };
}

/** Phase 435: the tick beside a reminder on Home. Only the person's own reminder changes. */
export async function completeReminderAction(id: string): Promise<void> {
  const user = await requireUser();
  await setRemindersCompleted(user.id, [id], true);
  revalidateReminders();
}

/** The list toolbar: Delete, or "Modify reminder state to" Completed / Open, on the ticked rows. */
export async function bulkReminderAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const ids = formData.getAll("ids").filter((v): v is string => typeof v === "string" && v.length > 0);
  if (ids.length === 0) return { error: "Tick the reminders first." };
  const op = formData.get("op");
  let message: string;
  if (op === "delete") {
    const n = await deleteReminders(user.id, ids);
    message = `${n} reminder${n === 1 ? "" : "s"} deleted.`;
  } else if (op === "complete" || op === "reopen") {
    const n = await setRemindersCompleted(user.id, ids, op === "complete");
    message = `${n} reminder${n === 1 ? "" : "s"} marked ${op === "complete" ? "completed" : "open"}.`;
  } else {
    return { error: "Pick what to do with them." };
  }
  revalidateReminders();
  return { ok: true, message };
}
