"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { announcementLookups, announcementSchema, readShares, saveShares } from "@/lib/announcement-form";
import { zoneOf } from "@/lib/time";
import { notifyFollowers } from "@/lib/announcement-discussion";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, type FormState } from "@/lib/form";
import { htmlFor, takeRichText } from "@/lib/rich-text/sanitize";

export async function saveAnnouncement(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  const bodyHtml = takeRichText(formData, "body");
  const parsed = parseForm(announcementSchema(zoneOf(admin)), formData);
  if (!parsed.ok) return parsed.state;
  const shared = await readShares(parsed.data.access, formData);
  if (shared.error) return { fieldErrors: { shareWith: [shared.error] } };
  // Type and priority: only active ones; anything else posted is dropped.
  const data = {
    ...parsed.data,
    ...(bodyHtml !== undefined ? { bodyHtml: htmlFor(parsed.data.body, bodyHtml) } : {}),
    startsAt: parsed.data.startsAt!,
    ...(await announcementLookups(formData)),
  };
  const row = await db.$transaction(async (tx) => {
    const r = id ? await tx.announcement.update({ where: { id }, data }) : await tx.announcement.create({ data: { ...data, createdById: admin.id } });
    await saveShares(tx, r.id, shared.shares);
    return r;
  });
  await audit({ actorId: admin.id, action: id ? "update" : "create", entityType: "Announcement", entityId: row.id, changes: { title: data.title } });
  // Followers hear of the edit (those who may still read it).
  if (id) await notifyFollowers(id, admin.id, { what: `${admin.name} updated the announcement`, text: null });
  revalidatePath("/admin/announcements");
  revalidatePath("/portal");
  revalidatePath("/announcements");
  redirect("/admin/announcements");
}

export async function deleteAnnouncement(id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  await db.announcement.delete({ where: { id } });
  await audit({ actorId: admin.id, action: "delete", entityType: "Announcement", entityId: id });
  revalidatePath("/admin/announcements");
  redirect("/admin/announcements");
}
