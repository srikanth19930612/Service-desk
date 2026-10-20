"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AnnouncementSchema, announcementLookups } from "@/lib/announcement-form";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, type FormState } from "@/lib/form";

export async function saveAnnouncement(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  const parsed = parseForm(AnnouncementSchema, formData);
  if (!parsed.ok) return parsed.state;
  // Type and priority: only active ones; anything else posted is dropped.
  const data = { ...parsed.data, startsAt: parsed.data.startsAt!, ...(await announcementLookups(formData)) };
  const row = id
    ? await db.announcement.update({ where: { id }, data })
    : await db.announcement.create({ data: { ...data, createdById: admin.id } });
  await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "Announcement", entityId: row.id, changes: { title: data.title } });
  revalidatePath("/admin/announcements");
  revalidatePath("/portal");
  redirect("/admin/announcements");
}

export async function deleteAnnouncement(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  await db.announcement.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "Announcement", entityId: id });
  revalidatePath("/admin/announcements");
  redirect("/admin/announcements");
}
