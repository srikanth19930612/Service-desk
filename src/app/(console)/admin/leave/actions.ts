"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { formToObject, type FormState } from "@/lib/form";
import { addLeaveFor, LeaveError, leaveFields, removeLeave } from "@/lib/leave";
import { zoneOf } from "@/lib/time";

export async function addLeave(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const raw = formToObject(formData);
  const userId = String(raw.userId ?? "");
  if (!userId) return { fieldErrors: { userId: ["Choose a technician."] } };
  const parsed = leaveFields(zoneOf(admin)).safeParse(raw);
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  try {
    await addLeaveFor(userId, parsed.data, admin.id);
  } catch (err) {
    if (err instanceof LeaveError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath("/admin/leave");
  return { ok: true, message: "Leave added." };
}

export async function deleteLeave(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  try {
    await removeLeave(id, admin.id);
  } catch (err) {
    if (err instanceof LeaveError) return { error: err.message };
    throw err;
  }
  revalidatePath("/admin/leave");
  return undefined;
}
