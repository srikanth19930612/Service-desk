"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dbErrorToState, parseForm, zCheckbox, zOptionalText, zText, type FormState } from "@/lib/form";
import { CONTRACT_TEMPLATE_KEYS, PURCHASE_TEMPLATE_KEYS, readPurchaseLines, purchaseTemplateLines } from "@/lib/operations-templates";
import { readMilestones, readTasks } from "@/lib/projects/templates";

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
  const ts = readTasks(field(formData, "tasks"), ms.milestones);
  if (ts.error) return { fieldErrors: { tasks: [ts.error] } };
  const hours = field(formData, "d_estimatedHours");
  if (hours && !(Number.isInteger(Number(hours)) && Number(hours) >= 0)) return { fieldErrors: { d_estimatedHours: ["A whole number of hours."] } };
  const defaults = { ...defaultsFrom(formData, ["title", "description"]), ...(hours ? { estimatedHours: Number(hours) } : {}) };
  const data = { ...parsed.data, defaults, milestones: ms.milestones, tasks: ts.tasks };
  return finish("ProjectTemplate", id, admin.id, () => (id ? db.projectTemplate.update({ where: { id }, data }) : db.projectTemplate.create({ data })), data.name);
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
