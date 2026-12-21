"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { watchSystem } from "@/lib/monitoring/alerts";
import { saveChannel, testChannel } from "@/lib/monitoring/channel";
import { parseWatchDates } from "@/lib/monitoring/dates";
import { saveSetting } from "@/lib/settings";

const PATH = "/admin/system-status";

/** "Check now": one round of the system watch, as the worker runs every 5 minutes. */
export async function checkNowAction(): Promise<FormState> {
  await requireAdmin("admin.data");
  const { raised, cleared } = await watchSystem();
  revalidatePath(PATH);
  const told = [raised ? `${raised} new ${raised === 1 ? "problem" : "problems"} announced` : "", cleared ? `${cleared} resolved` : ""].filter(Boolean);
  return { ok: true, message: told.length ? `Checked: ${told.join(", ")}.` : "Checked." };
}

/** Phase 396: where problems are announced besides the bell and mail. */
export async function saveChannelAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const enabled = formData.get("channelEnabled") === "on";
  const result = await saveChannel({ enabled, format: String(formData.get("channelFormat") ?? ""), url: String(formData.get("channelUrl") ?? "") }, admin.id);
  if (!result.ok) return { error: "Check the highlighted fields.", fieldErrors: result.fieldErrors };
  revalidatePath(PATH);
  return { ok: true, message: enabled ? "Saved. Problems are posted to the channel." : "Saved. The channel is off." };
}

/** Phase 396: one test post, right away. */
export async function testChannelAction(): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const problem = await testChannel(admin.id);
  return problem ? { error: `The test did not arrive. ${problem}` } : { ok: true, message: "Test sent. Look for it in the channel." };
}

/** Phase 396: dates to be warned about, one a line. */
export async function saveDatesAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const parsed = parseWatchDates(String(formData.get("dates") ?? ""));
  if (!parsed.ok) return { error: "Check the highlighted fields.", fieldErrors: { dates: parsed.errors } };
  await saveSetting("watchDates", { items: parsed.items });
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.watchDates", changes: { items: parsed.items } });
  revalidatePath(PATH);
  return { ok: true, message: "Dates saved." };
}

/** Phase 396: empties the list of errors, once they have been looked at. */
export async function clearErrorsAction(): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const { count } = await db.appError.deleteMany({});
  await audit({ actorId: admin.id, action: "clear", entityType: "AppError", changes: { errors: count } });
  revalidatePath(PATH);
  return { ok: true, message: "List cleared." };
}
