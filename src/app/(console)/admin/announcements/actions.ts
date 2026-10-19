"use server";

import { appTimeZone } from "@/lib/time";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, zCheckbox, type FormState } from "@/lib/form";

const ZONE = appTimeZone();
const localDate = (optional: boolean) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) {
        if (optional) return null;
        ctx.addIssue({ code: "custom", message: "Required." });
        return z.NEVER;
      }
      const d = DateTime.fromISO(v, { zone: ZONE });
      if (!d.isValid) {
        ctx.addIssue({ code: "custom", message: "Pick a date and time." });
        return z.NEVER;
      }
      return d.toJSDate();
    });

const AnnouncementSchema = z
  .object({
    title: z.string().trim().min(1, { error: "Required." }).max(200),
    body: z.string().trim().min(1, { error: "Required." }).max(10_000),
    showToRequesters: zCheckbox,
    isBanner: zCheckbox,
    startsAt: localDate(false),
    endsAt: localDate(true),
  })
  .refine((v) => !v.endsAt || !v.startsAt || v.endsAt > v.startsAt, { path: ["endsAt"], error: "Must be after the start." });

export async function saveAnnouncement(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.portal");
  const parsed = parseForm(AnnouncementSchema, formData);
  if (!parsed.ok) return parsed.state;
  // Type: only an active one; anything else posted is dropped.
  const askedType = String(formData.get("typeId") ?? "");
  const typeId = askedType ? ((await db.announcementType.findFirst({ where: { id: askedType, isActive: true }, select: { id: true } }))?.id ?? null) : null;
  const askedPriority = String(formData.get("priorityId") ?? "");
  const priorityId = askedPriority ? ((await db.priority.findFirst({ where: { id: askedPriority, isActive: true }, select: { id: true } }))?.id ?? null) : null;
  const data = { ...parsed.data, startsAt: parsed.data.startsAt!, typeId, priorityId };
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
