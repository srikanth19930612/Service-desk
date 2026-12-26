"use server";

import { revalidatePath } from "next/cache";
import { DateTime } from "luxon";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, zCheckbox, type FormState } from "@/lib/form";
import { CHANGE_ROLES } from "@/lib/changes/stages";
import { RELEASE_ROLES } from "@/lib/releases/stages";
import { APPROVAL_PARTIES, CI_PEOPLE, NOTIFICATION_EVENTS, pickedFor } from "@/lib/requests/notification-events";
import { saveSetting } from "@/lib/settings";
import { mailColourErrors } from "@/lib/mail/mail-colours";
import { unknownCustomFieldError } from "@/lib/requests/criteria-fields";
import { CriteriaSchema } from "@/lib/requests/criteria";
import { appTimeZone } from "@/lib/time";

const TemplateSchema = z.object({
  enabled: zCheckbox,
  subject: z.string().trim().min(1, { error: "Required." }).max(300),
  // Kept with plain line ends: a browser posts its own.
  body: z
    .string()
    .trim()
    .min(1, { error: "Required." })
    .max(10_000)
    .transform((s) => s.replace(/\r\n?/g, "\n")),
});

export async function saveTemplate(event: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  if (!NOTIFICATION_EVENTS.some((e) => e.event === event)) return { error: "Unknown event." };
  const parsed = parseForm(TemplateSchema, formData);
  if (!parsed.ok) return parsed.state;
  // Picked recipients belong to the events that ask for them; other saves leave them alone.
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
  const row = def.pick ? await db.notificationTemplate.findUnique({ where: { event }, select: { recipients: true } }) : null;
  const recipients = def.pick ? await readPicked(def.pick, formData, pickedFor(def, row)) : undefined;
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

/**
 * The technicians (active ones) or change roles (existing keys) ticked on the rule. Phase 288: one the
 * rule already picks stays when posted back, though switched off since (the page offers it, marked).
 */
async function readPicked(pick: NonNullable<(typeof NOTIFICATION_EVENTS)[number]["pick"]>, formData: FormData, stored: readonly string[]) {
  const ids = [...new Set(formData.getAll("recipients").filter((v): v is string => typeof v === "string" && v.length > 0))].slice(0, 200);
  const held = (id: string) => stored.includes(id);
  if (pick === "approvalParties") return ids.filter((k) => k in APPROVAL_PARTIES);
  const technicians = async () =>
    (await db.user.findMany({ where: { id: { in: ids }, userType: "TECHNICIAN" }, select: { id: true, isActive: true } })).filter((u) => u.isActive || held(u.id)).map((u) => u.id);
  if (pick === "ciPeople") {
    // "Owned by" / "Managed by", and technicians by name.
    return [...ids.filter((k) => k in CI_PEOPLE), ...(await technicians())];
  }
  if (pick === "technicians") return technicians();
  const release = pick === "releaseRoles";
  const builtIn = release ? RELEASE_ROLES.map((r) => r.key) : [...CHANGE_ROLES.map((r) => r.key), "cab"];
  const roles = await db.stageRole.findMany({ where: { module: release ? "RELEASE" : "CHANGE" }, select: { key: true, isActive: true } });
  const keys = new Set([...builtIn, ...roles.filter((r) => r.isActive || held(r.key)).map((r) => r.key)]);
  return ids.filter((k) => keys.has(k));
}

export async function resetTemplate(event: string): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) return { error: "Unknown event." };
  await db.notificationTemplate.upsert({
    where: { event },
    update: { subject: def.subject, body: def.body },
    // A rule that is off until switched on stays off: only its text is asked for.
    create: { event, subject: def.subject, body: def.body, enabled: def.defaultEnabled !== false },
  });
  await audit({ actorId: admin.id, action: "reset", entityType: "NotificationTemplate", entityId: event });
  revalidatePath(`/admin/notifications/${encodeURIComponent(event)}`);
  return { ok: true };
}

/** Phase 441: the colours of the mails to customers: the organisation's own, or two picked here. */
export async function saveMailLook(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  let look: { main: string | null; mark: string | null } = { main: null, mark: null };
  if (formData.get("mailOwn") === "on") {
    const picked = { main: String(formData.get("mailMain") ?? "").toLowerCase(), mark: String(formData.get("mailMark") ?? "").toLowerCase() };
    const fieldErrors = mailColourErrors(picked);
    if (Object.keys(fieldErrors).length) return { fieldErrors };
    look = picked;
  }
  await saveSetting("mailLook", look);
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.mailLook", changes: look });
  revalidatePath("/admin/notifications");
  return { ok: true, message: "Colours saved. The next mails use them." };
}

/** Phase 442: customers get no automatic mail about requests raised before this day; empty for no limit. */
export async function saveCustomerMailStart(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.automation");
  const raisedFrom = String(formData.get("raisedFrom") ?? "").trim() || null;
  if (raisedFrom && !z.iso.date().safeParse(raisedFrom).success) return { fieldErrors: { raisedFrom: ["Enter a date."] } };
  // A day still to come would silence the requests raised until then as well.
  if (raisedFrom && raisedFrom > DateTime.now().setZone(appTimeZone()).toISODate()!) return { fieldErrors: { raisedFrom: ["Choose today or an earlier day. With a later day, new requests would send no mail either."] } };
  await saveSetting("customerMail", { raisedFrom });
  await audit({ actorId: admin.id, action: "update", entityType: "Setting.customerMail", changes: { raisedFrom } });
  revalidatePath("/admin/notifications");
  return { ok: true, message: raisedFrom ? "Date saved. Older requests send customers no automatic mail." : "Date removed. Requests of any age send mail." };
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
