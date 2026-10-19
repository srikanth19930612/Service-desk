"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ActivityError, createActivity, deleteActivity, updateActivity, type ActivityInput } from "@/lib/activities";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { fromLocalInput } from "@/lib/local-time";
import { readTaskFields } from "@/lib/tasks/fields";

const fail = (err: unknown): FormState => {
  if (err instanceof ActivityError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
};

export async function saveActivityAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const s = (k: string) => String(formData.get(k) ?? "").trim() || null;
  const due = s("dueAt");
  const status = s("status");
  const input: ActivityInput = {
    title: s("title") ?? "",
    description: s("description"),
    ownerId: s("ownerId"),
    groupId: s("groupId"),
    dueAt: due ? fromLocalInput(due) : null,
    ...(status ? { status: status as ActivityInput["status"] } : {}),
    ...(readTaskFields(formData) as Partial<ActivityInput>),
  };
  let savedId: string;
  try {
    savedId = (id ? await updateActivity(id, input, user) : await createActivity(input, user)).id;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/activities");
  redirect(`/activities/${savedId}`);
}

export async function setActivityStatusAction(id: string, status: NonNullable<ActivityInput["status"]>): Promise<FormState> {
  const user = await requireUser();
  try {
    await updateActivity(id, { status }, user);
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/activities");
  revalidatePath(`/activities/${id}`);
  return { ok: true, message: "Updated." };
}

export async function deleteActivityAction(id: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteActivity(id, user);
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/activities");
  redirect("/activities");
}
