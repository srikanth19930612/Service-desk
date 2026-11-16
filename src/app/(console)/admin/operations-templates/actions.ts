"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { CONTRACT_TEMPLATE_KEYS, PURCHASE_TEMPLATE_KEYS, readPurchaseLines, purchaseTemplateLines } from "@/lib/operations-templates";
import { defaultMemberRoleId, ProjectError } from "@/lib/projects/service";
import { RULE_KEYS, type RuleKey } from "@/lib/projects/rules";
import { bulkTemplateMembers, isTemplateMemberOp, setTemplateMember, setTemplateRule, templateMembers } from "@/lib/projects/template-members";
import { readDependencies, readMilestones, readTasks } from "@/lib/projects/templates";

const Base = z.object({
  name: zText(120),
  description: zOptionalText(500),
  isActive: zCheckbox,
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

const LIST = "/admin/operations-templates";
const field = (formData: FormData, k: string) => String(formData.get(k) ?? "").trim();
const defaultsFrom = (formData: FormData, keys: readonly string[]) =>
  Object.fromEntries(keys.flatMap((k) => (field(formData, `d_${k}`) ? [[k, field(formData, `d_${k}`).slice(0, k.endsWith("Id") ? 100 : 5000)]] : [])));

async function finish(kind: string, id: string | null, adminId: string, write: () => Promise<{ id: string }>, name: string): Promise<FormState> {
  try {
    const row = await write();
    await audit({ actorId: adminId, action: id ? "update" : "create", entityType: kind, entityId: row.id, changes: { name } });
  } catch (err) {
    return dbErrorToState(err);
  }
  revalidatePath(LIST);
  redirect(LIST);
}

export async function saveProjectTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  const parsed = parseForm(Base, formData);
  if (!parsed.ok) return parsed.state;
  const ms = readMilestones(field(formData, "milestones"));
  if (ms.error) return { fieldErrors: { milestones: [ms.error] } };
  // Phase 186: a task's owner is one of the template's members (a new template has none yet).
  const people = id ? (await templateMembers(id)).map((m) => m.user) : [];
  // Untrimmed: "#n" in the dependencies box counts the lines as the admin sees them.
  const ts = readTasks(String(formData.get("tasks") ?? ""), ms.milestones, people);
  if (ts.error) return { fieldErrors: { tasks: [ts.error] } };
  const deps = readDependencies(field(formData, "dependencies"), ts.tasks, ts.lines);
  if (deps.error) return { fieldErrors: { dependencies: [deps.error] } };
  const hours = field(formData, "d_estimatedHours");
  if (hours && !(Number.isInteger(Number(hours)) && Number(hours) >= 0)) return { fieldErrors: { d_estimatedHours: ["A whole number of hours."] } };
  const defaults = { ...defaultsFrom(formData, ["title", "description"]), ...(hours ? { estimatedHours: Number(hours) } : {}) };
  const data = { ...parsed.data, defaults, milestones: ms.milestones, tasks: deps.tasks };
  return finish("ProjectTemplate", id, admin.id, () => (id ? db.projectTemplate.update({ where: { id }, data }) : db.projectTemplate.create({ data })), data.name);
}

// Phase 186: a project template's Members and Settings (lib/projects/template-members.ts).
const templatePage = (id: string) => `/admin/operations-templates/project-${id}`;

async function templateStep(id: string, run: (adminId: string) => Promise<unknown>, message?: string): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  try {
    await run(admin.id);
  } catch (err) {
    if (err instanceof ProjectError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath(templatePage(id));
  return { ok: true, message };
}

export async function templateMemberAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const userId = field(formData, "userId");
  if (!userId) return { fieldErrors: { userId: ["Choose a person."] } };
  const roleId = field(formData, "roleId") || (await defaultMemberRoleId());
  if (!roleId) return { fieldErrors: { roleId: ["Choose a role."] } };
  return templateStep(id, (adminId) => setTemplateMember(id, userId, roleId, adminId), "Member saved.");
}

export async function removeTemplateMemberAction(id: string, userId: string): Promise<FormState> {
  return templateStep(id, (adminId) => setTemplateMember(id, userId, null, adminId));
}

export async function bulkTemplateMemberAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  const op = formData.get("op");
  if (!isTemplateMemberOp(op)) return { error: "Choose what to do with the selected members." };
  const result = await bulkTemplateMembers(id, formData.getAll("ids").map(String), op, op === "role" ? field(formData, "newRoleId") || null : null, admin.id);
  if (result.error) return { error: result.error };
  revalidatePath(templatePage(id));
  return { ok: true, message: result.message };
}

export async function templateRuleAction(id: string, key: RuleKey, on: boolean): Promise<FormState> {
  if (!RULE_KEYS.includes(key)) return { error: "Unknown setting." };
  return templateStep(id, (adminId) => setTemplateRule(id, key, on, adminId), on ? "Turned on." : "Turned off.");
}

export async function savePurchaseTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  const parsed = parseForm(Base, formData);
  if (!parsed.ok) return parsed.state;
  // Products already on the template stay usable after they are switched off.
  const stored = id ? await db.purchaseTemplate.findUnique({ where: { id }, select: { lines: true } }) : null;
  const keptIds = purchaseTemplateLines(stored?.lines).flatMap((l) => (l.productId ? [l.productId] : []));
  const products = await db.product.findMany({ where: keptIds.length ? { OR: [{ isActive: true }, { id: { in: keptIds } }] } : { isActive: true }, select: { id: true, name: true } });
  const lines = readPurchaseLines(field(formData, "lines"), products);
  if (lines.error) return { fieldErrors: { lines: [lines.error] } };
  const data = { ...parsed.data, defaults: defaultsFrom(formData, PURCHASE_TEMPLATE_KEYS), lines: lines.lines };
  return finish("PurchaseTemplate", id, admin.id, () => (id ? db.purchaseTemplate.update({ where: { id }, data }) : db.purchaseTemplate.create({ data })), data.name);
}

export async function saveContractTemplate(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  const parsed = parseForm(Base, formData);
  if (!parsed.ok) return parsed.state;
  const months = field(formData, "durationMonths");
  if (months && !(Number.isInteger(Number(months)) && Number(months) >= 1 && Number(months) <= 120)) return { fieldErrors: { durationMonths: ["1 to 120 months."] } };
  const notify = field(formData, "d_notifyDaysBefore");
  if (notify && !(Number.isInteger(Number(notify)) && Number(notify) >= 0 && Number(notify) <= 365)) return { fieldErrors: { d_notifyDaysBefore: ["0 to 365 days."] } };
  const value = field(formData, "d_value");
  if (value && !(Number.isFinite(Number(value)) && Number(value) >= 0)) return { fieldErrors: { d_value: ["A positive amount."] } };
  const data = { ...parsed.data, defaults: defaultsFrom(formData, CONTRACT_TEMPLATE_KEYS), durationMonths: months ? Number(months) : null };
  return finish("ContractTemplate", id, admin.id, () => (id ? db.contractTemplate.update({ where: { id }, data }) : db.contractTemplate.create({ data })), data.name);
}

export async function deleteOperationsTemplate(kind: "project" | "purchase" | "contract", id: string): Promise<FormState> {
  const admin = await requireAdmin("admin.assets");
  if (kind === "project") await db.projectTemplate.delete({ where: { id } });
  else if (kind === "purchase") await db.purchaseTemplate.delete({ where: { id } });
  else if (kind === "contract") await db.contractTemplate.delete({ where: { id } });
  else return { error: "Unknown template." };
  await audit({ actorId: admin.id, action: "delete", entityType: `${kind}Template`, entityId: id });
  revalidatePath(LIST);
  redirect(LIST);
}
