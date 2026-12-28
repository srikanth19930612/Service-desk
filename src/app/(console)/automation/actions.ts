"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { cleanParams, cleanRecipients, kindOf, paramErrors, type AutomationKind, type Params } from "@/lib/automation-manager/catalogue";
import { managementPeople, OWN, previewOf, restartOf, sampleMail, sendTest } from "@/lib/automation-manager/engine";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { loadCalendar } from "@/lib/requests/calendar";
import { withInstanceName } from "@/lib/instance-name";
import { mailColours } from "@/lib/mail/mail-colours";
import { withMailLook } from "@/lib/mail/staff-layout";
import { getSetting, saveSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const isId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{1,40}$/.test(id);

/** Automations mail the desk's people: only for administrators of the whole desk. */
async function administrator() {
  const { user, scope } = await requirePermission("admin.automation", "manage");
  if (scope !== "ALL") redirect("/forbidden");
  return user;
}

/** What the form holds: the kind's settings and who is told. */
function posted(kind: AutomationKind, form: FormData): { given: Params; recipients: string[] } {
  const given: Params = {};
  for (const f of kind.fields) given[f.name] = f.type === "multi" ? form.getAll(`p_${f.name}`).map(String).slice(0, 20) : String(form.get(`p_${f.name}`) ?? "").slice(0, 40);
  const recipients = [...form.getAll("to").map(String), ...form.getAll("person").filter(isId).map((id) => `user:${id}`)];
  return { given, recipients: cleanRecipients(kind, recipients) };
}

/** Why it cannot be on as it stands: nobody to tell. */
async function nobodyToTell(recipients: string[]): Promise<string | null> {
  if (!recipients.length) return "Choose who gets the mail.";
  if (recipients.every((r) => r === "management") && !(await managementPeople()).length) return "The Management list is empty. Choose its people at the top of the page first.";
  return null;
}

/** Only the desk's own people get an automation's mail; the form says who is not, instead of leaving them out unseen. */
async function outsiders(recipients: string[]): Promise<string[]> {
  const ids = recipients.flatMap((r) => (r.startsWith("user:") ? [r.slice(5)] : []));
  return ids.length ? (await db.user.findMany({ where: { id: { in: ids }, NOT: OWN }, select: { name: true } })).map((u) => u.name) : [];
}
const OWN_ONLY = "only your technicians and people from your own company's directory can be chosen, not customers or people who left.";

/** Saves an automation (id null makes one). `intent` "on" also switches it on. */
export async function saveAutomationAction(kindKey: string, id: string | null, _: FormState, form: FormData): Promise<FormState> {
  const user = await administrator();
  const kind = kindOf(kindKey);
  if (!kind || (id !== null && !isId(id))) return { error: "This automation no longer exists." };
  const { given, recipients } = posted(kind, form);
  const fieldErrors = paramErrors(kind, given);
  const name = String(form.get("name") ?? "").trim().slice(0, 120) || kind.title;
  const others = await outsiders(recipients);
  if (others.length) fieldErrors.person = [`${others.join(", ")}: ${OWN_ONLY}`];
  const before = id ? await db.automation.findUnique({ where: { id } }) : null;
  if (id && !before) return { error: "This automation no longer exists." };
  const on = form.get("intent") === "on" || Boolean(before?.isActive);
  if (on) {
    const why = await nobodyToTell(recipients);
    if (why) fieldErrors.to = [why];
  }
  if (Object.keys(fieldErrors).length) return { error: "Check the highlighted fields.", fieldErrors };
  const params = cleanParams(kind, given);
  // Switched on now: what lies behind it is no news, and a list waits for its next time.
  const started = !on ? {} : before?.isActive ? restartOf(kind, before, params, await loadCalendar(null)) : { activatedAt: new Date(), lastRunAt: null };
  const data = { name, params, recipients, isActive: on, ...started };
  const row = before ? await db.automation.update({ where: { id: before.id }, data }) : await db.automation.create({ data: { kind: kind.key, createdById: user.id, ...data } });
  await audit({ actorId: user.id, action: before ? "update" : "create", entityType: "Automation", entityId: row.id, changes: { name, on, params, recipients } });
  revalidatePath("/automation");
  if (!before) redirect(`/automation?open=${row.id}&saved=1`);
  return { ok: true, message: on && !before.isActive ? "Saved and switched on." : "Saved." };
}

/** The switch on the list. A ready-made one nobody has touched yet is made with its usual settings first. */
export async function switchAction(kindKey: string, id: string | null, on: boolean): Promise<FormState> {
  const user = await administrator();
  const kind = kindOf(kindKey);
  const before = id && isId(id) ? await db.automation.findUnique({ where: { id } }) : null;
  if (!kind || (id && !before)) return { error: "This automation no longer exists. Load the page again." };
  const recipients = before ? before.recipients : [...kind.defaultRecipients];
  if (on) {
    const why = await nobodyToTell(cleanRecipients(kind, recipients));
    if (why) return { error: why };
  }
  const started = on ? { activatedAt: new Date(), lastRunAt: null } : {};
  const row = before
    ? await db.automation.update({ where: { id: before.id }, data: { isActive: on === true, ...started } })
    : await db.automation.create({ data: { kind: kind.key, name: kind.title, params: kind.defaults, recipients, isActive: on === true, createdById: user.id, ...started } });
  await audit({ actorId: user.id, action: on ? "automation.on" : "automation.off", entityType: "Automation", entityId: row.id, changes: { name: row.name } });
  revalidatePath("/automation");
  return undefined;
}

export async function removeAutomationAction(id: string): Promise<FormState> {
  const user = await administrator();
  if (!isId(id)) return { error: "This automation no longer exists." };
  const row = await db.automation.findUnique({ where: { id }, select: { id: true, name: true } });
  if (row) {
    await db.automation.delete({ where: { id } });
    await audit({ actorId: user.id, action: "delete", entityType: "Automation", entityId: id, changes: { name: row.name } });
  }
  revalidatePath("/automation");
  redirect("/automation");
}

export async function saveManagementAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await administrator();
  const ids = [...new Set(form.getAll("management").filter(isId))].slice(0, 50);
  const others = await outsiders(ids.map((id) => `user:${id}`));
  if (others.length) return { error: `${others.join(", ")}: ${OWN_ONLY}` };
  if (!ids.length && (await db.automation.count({ where: { isActive: true, recipients: { equals: ["management"] } } }))) return { error: "Automations that are on go to Management only. Switch those off first, or choose someone." };
  await saveSetting("managementList", { userIds: ids });
  await audit({ actorId: user.id, action: "update", entityType: "Setting.managementList", entityId: "managementList", changes: { people: ids.length } });
  revalidatePath("/automation");
  return { ok: true, message: "Saved." };
}

export type PreviewState = { next: string | null; items: number; told: number; span: string; mails: number; people: string[]; nobody: number; noManagement: boolean } | null;

/** What would go out with the settings as they stand on the form. Sends nothing. */
export async function previewAction(kindKey: string, id: string | null, form: FormData): Promise<PreviewState> {
  await administrator();
  const kind = kindOf(kindKey);
  if (!kind || !(form instanceof FormData)) return null;
  const { given, recipients } = posted(kind, form);
  if (Object.keys(paramErrors(kind, given)).length) return null;
  const p = await previewOf(kind, cleanParams(kind, given), recipients, isId(id) ? id : null);
  return { ...p, next: p.next ? formatDateTime(p.next) : null };
}

/** The mail as it would look now, in the organisation's colour. Null when there is nothing to tell. */
export async function sampleAction(kindKey: string, form: FormData): Promise<{ subject: string; html: string } | null> {
  await administrator();
  const kind = kindOf(kindKey);
  if (!kind || !(form instanceof FormData)) return null;
  const { given } = posted(kind, form);
  const mail = await sampleMail(kind, String(form.get("name") ?? "").trim().slice(0, 120) || kind.title, cleanParams(kind, given));
  if (!mail) return null;
  const [instance, look, appearance] = await Promise.all([getSetting("instance"), getSetting("mailLook"), getSetting("appearance")]);
  return { subject: mail.subject, html: withMailLook(withInstanceName(mail.html, instance.name), { main: mailColours(look, appearance.accent).main, logo: null }) };
}

/** Mails it to whoever presses the button, marked as a test. */
export async function testAction(kindKey: string, form: FormData): Promise<{ message: string }> {
  const user = await administrator();
  const kind = kindOf(kindKey);
  if (!kind || !(form instanceof FormData)) return { message: "This automation no longer exists." };
  const { given } = posted(kind, form);
  const sent = await sendTest(kind, String(form.get("name") ?? "").trim().slice(0, 120) || kind.title, cleanParams(kind, given), { id: user.id, email: user.email });
  return { message: sent ? `Test mail sent to ${user.email}. Nobody else gets it.` : "There is nothing to tell right now, so there is no mail to send." };
}
