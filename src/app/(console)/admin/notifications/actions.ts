"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, zCheckbox, type FormState } from "@/lib/form";
import { CHANGE_ROLES } from "@/lib/changes/stages";
import { RELEASE_ROLES } from "@/lib/releases/stages";
import { APPROVAL_PARTIES, CI_PEOPLE, NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";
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
  // Picked recipients belong to the events that ask for them; other saves leave them alone.
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
  const recipients = def.pick ? await readPicked(def.pick, formData) : undefined;
  // "Notify N days before", on the rules that have it.
  let leadDays: number | null | undefined;
  if (def.days) {
    const raw = String(formData.get("leadDays") ?? "").trim();
    leadDays = raw === "" ? null : Number(raw);
    if (leadDays !== null && (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 365)) return { fieldErrors: { leadDays: ["Enter a whole number of days from 0 to 365."] } };
  }
  // "Keep reminding every N days" (1 to 7), on the rules that repeat.
  let repeatDays: number | null | undefined;
  if (def.repeat) {
    const raw = String(formData.get("repeatDays") ?? "").trim();
    repeatDays = raw === "" ? null : Number(raw);
    if (repeatDays !== null && (!Number.isInteger(repeatDays) || repeatDays < 1 || repeatDays > 7)) return { fieldErrors: { repeatDays: ["Choose 1 to 7 days."] } };
  }
  const data = {
    ...parsed.data,
    ...(recipients ? { recipients } : {}),
    ...(leadDays !== undefined ? { leadDays } : {}),
    ...(def.when ? { leadAfter: formData.get("leadAfter") === "after" } : {}),
    ...(repeatDays !== undefined ? { repeatDays } : {}),
  };
  await db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
  await audit({ actorId: admin.id, action: "update", entityType: "NotificationTemplate", entityId: event, changes: parsed.data });
  revalidatePath("/admin/notifications");
  return { ok: true, message: "Template saved." };
}

/** The technicians (active ones) or change roles (existing keys) ticked on the rule. */
async function readPicked(pick: NonNullable<(typeof NOTIFICATION_EVENTS)[number]["pick"]>, formData: FormData) {
  const ids = [...new Set(formData.getAll("recipients").filter((v): v is string => typeof v === "string" && v.length > 0))].slice(0, 200);
  if (pick === "approvalParties") return ids.filter((k) => k in APPROVAL_PARTIES);
  if (pick === "ciPeople") {
    // "Owned by" / "Managed by", and technicians by name.
    const techs = (await db.user.findMany({ where: { id: { in: ids }, isActive: true, userType: "TECHNICIAN" }, select: { id: true } })).map((u) => u.id);
    return [...ids.filter((k) => k in CI_PEOPLE), ...techs];
  }
  if (pick === "technicians") {
    return (await db.user.findMany({ where: { id: { in: ids }, isActive: true, userType: "TECHNICIAN" }, select: { id: true } })).map((u) => u.id);
  }
  const release = pick === "releaseRoles";
  const builtIn = release ? RELEASE_ROLES.map((r) => r.key) : [...CHANGE_ROLES.map((r) => r.key), "cab"];
  const keys = new Set([...builtIn, ...(await db.stageRole.findMany({ where: { module: release ? "RELEASE" : "CHANGE", isActive: true }, select: { key: true } })).map((r) => r.key)]);
  return ids.filter((k) => keys.has(k));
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
