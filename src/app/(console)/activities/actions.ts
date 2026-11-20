"use server";

import { zoneOf } from "@/lib/time";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ActivityError, createActivity, deleteActivity, updateActivity, type ActivityInput } from "@/lib/activities";
import { moveCard, MoveError } from "@/lib/activity-moves";
import { groupByOf, type QueueSource } from "@/lib/activity-queue";
import { requireUser } from "@/lib/auth/session";
import { setHidden, togglePin } from "@/lib/board-columns";
import { saveBoardPrefs } from "@/lib/board-columns-store";
import type { FormState } from "@/lib/form";
import { fromLocalInput } from "@/lib/local-time";
import { ProjectError } from "@/lib/projects/service";
import { RequestError } from "@/lib/requests/service";
import { readStatusSchedule } from "@/lib/requests/status-schedule";
import { readTaskBase, readTaskFields } from "@/lib/tasks/fields";
import { TaskActionError } from "@/lib/tasks/operations";
import { WorkError } from "@/lib/work/items";

const fail = (err: unknown): FormState => {
  if (err instanceof ActivityError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
};

export async function saveActivityAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const status = String(formData.get("status") ?? "").trim();
  // Only the fields the form showed (the default task layout); the others keep their values.
  const input = {
    ...readTaskBase(formData, (v) => fromLocalInput(v, zoneOf(user))),
    ...readTaskFields(formData, zoneOf(user)),
    ...(status ? { status } : {}),
  } as ActivityInput;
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

const SOURCES: readonly QueueSource[] = ["request", "request-task", "work", "project", "activity"];

/**
 * Moves a card on the Activities board to another column (status, priority or owner). A
 * request's status dialog sends its reason and closure details as `formData`.
 */
export async function moveActivityCardAction(card: { source: QueueSource; id: string }, group: string, key: string, formData?: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!SOURCES.includes(card.source)) return { error: "That activity is not available." };
  const text = (k: string) => (formData ? String(formData.get(k) ?? "").trim() || null : null);
  const schedule = formData ? readStatusSchedule({ on: formData.get("scheduleOn"), statusId: formData.get("scheduleStatusId"), at: formData.get("scheduleAt") }, zoneOf(user)) : ({ ok: true, value: null } as const);
  if (!schedule.ok) return { error: "Check the scheduled status change.", fieldErrors: schedule.fieldErrors };
  let message: string;
  try {
    message = await moveCard(user, card, groupByOf(group), key, {
      // The reason the settings ask for, or (Phase 269) the person's own Comments.
      reason: text("reason")?.slice(0, 500) ?? null,
      resolution: text("resolution"),
      closureCodeId: text("closureCodeId"),
      closureComments: text("closureComments"),
      acknowledged: formData?.get("acknowledged") === "on",
      ...(formData?.get("fcrAsked") ? { firstCallResolved: formData.get("firstCallResolved") === "on" } : {}),
      schedule: schedule.value,
    });
  } catch (err) {
    if (err instanceof RequestError || err instanceof ActivityError) return { error: err.message, fieldErrors: err.fieldErrors };
    if (err instanceof MoveError || err instanceof TaskActionError || err instanceof WorkError || err instanceof ProjectError) return { error: err.message };
    throw err;
  }
  revalidatePath("/activities");
  return { ok: true, message };
}

/** Pins or unpins a board column, or removes an owner column, from the column itself. */
export async function boardColumnAction(group: string, op: "pin" | "hide" | "show", key: string): Promise<FormState> {
  const user = await requireUser();
  const by = groupByOf(group);
  if (op !== "pin" && by !== "owner") return { error: "Only owner columns can be removed." };
  await saveBoardPrefs(user.id, by, (p) => (op === "pin" ? togglePin(p, key) : setHidden(p, key, op === "hide")));
  revalidatePath("/activities");
  return { ok: true };
}

/**
 * The Manage panel: the columns in the order shown, which are pinned and (owners) which are
 * shown; "sort" puts them back in name order and "reset" back to the standard columns.
 */
export async function saveBoardColumnsAction(group: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const by = groupByOf(group);
  const op = formData.get("op");
  const keys = formData.getAll("key").map(String);
  const pinned = formData.getAll("pinned").map(String);
  const shown = new Set(formData.getAll("shown").map(String));
  if (op === "reset") await saveBoardPrefs(user.id, by, null);
  else
    await saveBoardPrefs(user.id, by, (current) => ({
      order: op === "sort" ? [] : keys,
      // Pins already made keep their order; new ones go after them.
      pinned: [...current.pinned.filter((k) => pinned.includes(k)), ...pinned.filter((k) => !current.pinned.includes(k))],
      hidden: by === "owner" ? keys.filter((k) => !shown.has(k)) : [],
    }));
  revalidatePath("/activities");
  return { ok: true, message: op === "reset" ? "Columns reset." : "Columns saved." };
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
