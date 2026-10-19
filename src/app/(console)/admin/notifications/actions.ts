"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, zCheckbox, type FormState } from "@/lib/form";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";
import { saveSetting } from "@/lib/settings";
import { unknownCustomFieldError } from "@/lib/requests/criteria-fields";
import { CriteriaSchema } from "@/lib/requests/criteria";

const TemplateSchema = z.object({
  enabled: zCheckbox,
  subject: z.string().trim().min(1, { error: "Required." }).max(300),
  body: z.string().trim().min(1, { error: "Required." }).max(10_000),
});

export async function saveTemplate(event: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  if (!NOTIFICATION_EVENTS.some((e) => e.event === event)) return { error: "Unknown event." };
  const parsed = parseForm(TemplateSchema, formData);
  if (!parsed.ok) return parsed.state;
  await db.notificationTemplate.upsert({ where: { event }, update: parsed.data, create: { event, ...parsed.data } });
  await audit({ actorId: admin.id, action: "update", entityType: "NotificationTemplate", entityId: event, changes: parsed.data });
  revalidatePath("/admin/notifications");
  return { ok: true, message: "Template saved." };
}

export async function resetTemplate(event: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) return { error: "Unknown event." };
  await db.notificationTemplate.upsert({
    where: { event },
    update: { subject: def.subject, body: def.body },
    create: { event, subject: def.subject, body: def.body },
  });
  await audit({ actorId: admin.id, action: "reset", entityType: "NotificationTemplate", entityId: event });
  revalidatePath(`/admin/notifications/${encodeURIComponent(event)}`);
  return { ok: true };
}

/** Junk notification filter: requests matching these conditions send no notifications. */
export async function saveJunkFilter(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("junkCriteria") ?? ""));
  } catch {
    raw = undefined;
  }
  const parsed = CriteriaSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: { junkCriteria: ["Every condition needs a value."] } };
  const unknown = await unknownCustomFieldError(parsed.data);
  if (unknown) return { fieldErrors: { junkCriteria: [unknown] } };
  await saveSetting("notifications", { junkCriteria: parsed.data });
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.notifications", changes: { junkCriteria: parsed.data } as object });
  revalidatePath("/admin/notifications");
  return { ok: true, message: "Junk filter saved." };
}
