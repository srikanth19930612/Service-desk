"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { db } from "@/lib/db";
import { deleteRead, markAllRead, markRead } from "@/lib/notifications";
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

export async function deleteReadNotifications(listPath: string): Promise<FormState> {
  const user = await requireUser();
  const { count } = await deleteRead(user.id);
  revalidatePath(listPath);
  return { ok: true, message: `${count} deleted.` };
}

/** "Do not disturb": stop (or restart) bell notices; emails are not affected. */
export async function toggleDoNotDisturb(listPath: string): Promise<FormState> {
  const user = await requireUser();
  const me = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { notificationsPaused: true } });
  await db.user.update({ where: { id: user.id }, data: { notificationsPaused: !me.notificationsPaused } });
  revalidatePath(listPath);
  return { ok: true };
}
