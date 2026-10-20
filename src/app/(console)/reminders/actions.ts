"use server";

import { problemWhereFor } from "@/lib/problems/scope";
import { changeWhereFor } from "@/lib/changes/scope";
import { releaseWhereFor } from "@/lib/releases/scope";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, type FormState } from "@/lib/form";
import { addReminder, deleteReminder, ReminderError, ReminderSchema } from "@/lib/reminders";
import { oneRequestWhere } from "@/lib/requests/scope";

/** requestId (bound) is re-checked: the person must still be able to see that request. */
export async function addReminderAction(requestId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") return { error: "Reminders are for technicians." };
  const parsed = parseForm(ReminderSchema, formData);
  if (!parsed.ok) return parsed.state;
  let number: number | null = null;
  if (requestId) {
    const where = oneRequestWhere(user, "view", requestId);
    const request = where ? await db.request.findFirst({ where, select: { number: true } }) : null;
    if (!request) return { error: "That request is not available." };
    number = request.number;
  }
  try {
    await addReminder(user.id, parsed.data, requestId);
  } catch (err) {
    if (err instanceof ReminderError) return { error: err.message };
    throw err;
  }
  revalidatePath("/reminders");
  revalidatePath("/");
  if (number) revalidatePath(`/requests/${number}`);
  return { ok: true, message: "Reminder set." };
}

export async function deleteReminderAction(id: string): Promise<FormState> {
  const user = await requireUser();
  await deleteReminder(user.id, id);
  revalidatePath("/reminders");
  revalidatePath("/");
  revalidatePath("/requests/[number]", "page");
  return { ok: true, message: "Reminder removed." };
}

/** A reminder about a problem the person may see. */
export async function addProblemReminderAction(problemId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") return { error: "Reminders are for technicians." };
  const parsed = parseForm(ReminderSchema, formData);
  if (!parsed.ok) return parsed.state;
  const scope = problemWhereFor(user, "view");
  const problem = scope ? await db.problem.findFirst({ where: { AND: [scope, { id: problemId }] }, select: { number: true } }) : null;
  if (!problem) return { error: "That problem is not available." };
  try {
    await addReminder(user.id, parsed.data, null, problemId);
  } catch (err) {
    if (err instanceof ReminderError) return { error: err.message };
    throw err;
  }
  revalidatePath("/reminders");
  revalidatePath(`/problems/${problem.number}`);
  return { ok: true, message: "Reminder set." };
}

/** A reminder about a change or release the person may see. */
export async function addRecordReminderAction(kind: "change" | "release", recordId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") return { error: "Reminders are for technicians." };
  const parsed = parseForm(ReminderSchema, formData);
  if (!parsed.ok) return parsed.state;
  const scope = kind === "change" ? changeWhereFor(user, "view") : releaseWhereFor(user, "view");
  const record = scope
    ? kind === "change"
      ? await db.change.findFirst({ where: { AND: [scope as never, { id: recordId }] }, select: { number: true } })
      : await db.release.findFirst({ where: { AND: [scope as never, { id: recordId }] }, select: { number: true } })
    : null;
  if (!record) return { error: `That ${kind} is not available.` };
  try {
    await addReminder(user.id, parsed.data, null, null, kind === "change" ? { changeId: recordId } : { releaseId: recordId });
  } catch (err) {
    if (err instanceof ReminderError) return { error: err.message };
    throw err;
  }
  revalidatePath("/reminders");
  revalidatePath(`/${kind}s/${record.number}`);
  return { ok: true, message: "Reminder set." };
}
