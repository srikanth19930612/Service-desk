"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { audit } from "@/lib/audit";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { ReportConfigSchema } from "@/lib/reports/config";
import { DATASETS } from "@/lib/reports/datasets";
import { createFolder, deleteFolder, FolderError, moveReport } from "@/lib/reports/folders";

const NameSchema = z.string().trim().min(1, { error: "Give the report a name." }).max(120);

/** Saves a new report, or updates one the user owns. The settings are checked again here. */
export async function saveReport(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "reports", "create")) return { error: "You cannot save reports." };
  const name = NameSchema.safeParse(formData.get("name"));
  if (!name.success) return { fieldErrors: { name: [name.error.issues[0].message] } };
  let config;
  try {
    config = ReportConfigSchema.parse(JSON.parse(String(formData.get("config") ?? "")));
  } catch {
    return { error: "These report settings are not valid." };
  }
  if (!DATASETS[config.dataset]) return { error: "Unknown data set." };
  const data = { name: name.data, description: String(formData.get("description") ?? "").trim().slice(0, 500) || null, config, isShared: formData.get("isShared") === "on" };
  let reportId: string;
  if (id) {
    const existing = await db.report.findUnique({ where: { id }, select: { ownerId: true } });
    if (!existing || existing.ownerId !== user.id) return { error: "Only the owner can change this report." };
    reportId = (await db.report.update({ where: { id }, data })).id;
  } else {
    reportId = (await db.report.create({ data: { ...data, ownerId: user.id } })).id;
  }
  await audit({ actorId: user.id, action: id ? "update" : "create", entityType: "Report", entityId: reportId, changes: { name: data.name, isShared: data.isShared } });
  revalidatePath("/reports");
  redirect(`/reports/${reportId}`);
}

export async function deleteReport(id: string): Promise<FormState> {
  const user = await requireUser();
  const report = await db.report.findUnique({ where: { id }, select: { ownerId: true } });
  if (!report) return { error: "That report no longer exists." };
  // Owners delete their own; people with reports "delete" may tidy up any.
  if (report.ownerId !== user.id && !can(user, "reports", "delete")) return { error: "You cannot delete this report." };
  await db.report.delete({ where: { id } });
  await audit({ actorId: user.id, action: "delete", entityType: "Report", entityId: id });
  revalidatePath("/reports");
  redirect("/reports");
}

export async function createFolderAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "reports", "create")) return { error: "You cannot save reports." };
  try {
    await createFolder(user.id, String(formData.get("name") ?? ""));
  } catch (err) {
    if (err instanceof FolderError) return { fieldErrors: { name: [err.message] } };
    throw err;
  }
  revalidatePath("/reports");
  return { ok: true, message: "Folder added." };
}

export async function deleteFolderAction(id: string): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteFolder(user.id, id);
  } catch (err) {
    if (err instanceof FolderError) return { error: err.message };
    throw err;
  }
  revalidatePath("/reports");
  return { ok: true, message: "Folder deleted; its reports are unfiled." };
}

export async function moveReportAction(reportId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await moveReport(user.id, reportId, String(formData.get("folderId") ?? "") || null);
  } catch (err) {
    if (err instanceof FolderError) return { error: err.message };
    throw err;
  }
  revalidatePath("/reports");
  return { ok: true, message: "Moved." };
}
