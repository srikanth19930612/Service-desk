"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { markAllRead, markRead } from "@/lib/notifications";
import { safeLocalPath } from "@/lib/safe-redirect";

/** Marks a notice read and opens what it is about (or stays on the list). */
export async function openNotification(id: string, listPath: string): Promise<void> {
  const user = await requireUser();
  const link = await markRead(user.id, id);
  revalidatePath(listPath);
  // Links are stored as same-site paths; check again rather than trust the row.
  redirect(safeLocalPath(link) ?? safeLocalPath(listPath) ?? "/");
}

export async function markAllNotificationsRead(listPath: string): Promise<FormState> {
  const user = await requireUser();
  await markAllRead(user.id);
  revalidatePath(listPath);
  return { ok: true, message: "All marked as read." };
}
