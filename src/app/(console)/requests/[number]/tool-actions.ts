"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { can, requireTechnician, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { FormState } from "@/lib/form";
import { addChecklistFromTemplate, addTaskFromTemplate, removeChecklist, setChecklistItem } from "@/lib/requests/checklists";
import { convertRequestKind, duplicateRequest, forwardRequest } from "@/lib/requests/request-tools";
import { oneRequestWhere } from "@/lib/requests/scope";
import { addFollower, emailTechnician, removeFollower } from "@/lib/requests/followers";
import { shareRequest, unshareRequest } from "@/lib/requests/shares";
import { RequestError, type Actor } from "@/lib/requests/service";
import { runCustomActions } from "@/lib/automation/run";

const actorOf = (u: CurrentUser): Actor => ({ id: u.id, name: u.name, type: "user" });

/** Runs a custom-menu entry's action on the request by hand. */
export async function runMenuItemAction(id: string, itemId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const item = await db.customMenuItem.findFirst({ where: { id: itemId, isActive: true }, include: { action: { select: { name: true } } } });
  if (!item) return { error: "That menu entry no longer exists." };
  const result = await runCustomActions([item.actionId], id, actorOf(user), `Menu "${item.label}"`);
  revalidatePath(`/requests/${request.number}`);
  if (result.failed.length) return { error: `${item.action.name}: ${result.failed[0].error}` };
  return { ok: true, message: `${item.action.name} ran.` };
}

/** Technicians only (SEC-18): "view" actions here (duplicate, service request) were open to a requester on their own request. */
async function guard(id: string, action: string) {
  const user = await requireTechnician();
  const where = oneRequestWhere(user, action, id);
  const request = where ? await db.request.findFirst({ where, select: { id: true, number: true } }) : null;
  return { user, request };
}

function fail(err: unknown): FormState {
  if (err instanceof RequestError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

export async function duplicateAction(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "view");
  if (!request || !can(user, "requests", "create")) return { error: "You cannot create requests." };
  let number: number;
  try {
    number = (await duplicateRequest(id, actorOf(user))).number;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/requests");
  redirect(`/requests/${number}`);
}

export async function convertAction(id: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  try {
    await convertRequestKind(id, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: "Converted." };
}

/**
 * Create service request (the reference's Actions entry on an incident): the new request form
 * opens with the chosen service template and the incident's requester; the request created
 * there is linked under the incident (createRequestAction reads `fromRequestId`).
 */
export async function createServiceRequestAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "view");
  if (!request || !can(user, "requests", "create")) return { error: "You cannot create requests." };
  const templateId = String(formData.get("templateId") ?? "");
  const template = templateId ? await db.requestTemplate.findFirst({ where: { id: templateId, isActive: true, kind: "SERVICE_REQUEST" }, select: { id: true } }) : null;
  if (!template) return { fieldErrors: { templateId: ["Choose a service template."] } };
  const source = await db.request.findUnique({ where: { id }, select: { requesterId: true } });
  redirect(`/requests/new?template=${encodeURIComponent(template.id)}&from=${encodeURIComponent(id)}&requesterId=${encodeURIComponent(source?.requesterId ?? "")}`);
}

export async function forwardAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const to = String(formData.get("to") ?? "")
    .split(/[,;\s]+/)
    .map((a) => a.trim())
    .filter(Boolean);
  try {
    await forwardRequest(id, { to, note: String(formData.get("note") ?? "") || undefined }, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: `Forwarded to ${to.join(", ")}.` };
}

// Checklists and task templates -----------------------------------------------------

export async function addChecklistAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const templateId = String(formData.get("templateId") ?? "");
  if (!templateId) return { fieldErrors: { templateId: ["Choose a checklist."] } };
  try {
    await addChecklistFromTemplate(id, templateId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: "Checklist added." };
}

export async function checklistItemAction(id: string, checklistId: string, index: number, done: boolean): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  try {
    await setChecklistItem(id, checklistId, index, done, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
}

/** Ticks an item that asks for input, with the value given in the form. */
export async function checklistItemValueAction(id: string, checklistId: string, index: number, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  try {
    await setChecklistItem(id, checklistId, index, true, actorOf(user), String(formData.get("value") ?? ""));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true };
}

export async function removeChecklistAction(id: string, checklistId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  await removeChecklist(id, checklistId, actorOf(user));
  revalidatePath(`/requests/${request.number}`);
}

export async function taskFromTemplateAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot edit this request." };
  const templateId = String(formData.get("taskTemplateId") ?? "");
  if (!templateId) return { fieldErrors: { taskTemplateId: ["Choose a task template."] } };
  try {
    await addTaskFromTemplate(id, templateId, actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: "Task added." };
}

export async function shareAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot share this request." };
  try {
    await shareRequest(id, String(formData.get("shareUserId") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: "Shared." };
}

export async function unshareAction(id: string, userId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot change sharing on this request." };
  await unshareRequest(id, userId, actorOf(user));
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: "No longer shared." };
}

export async function addFollowerAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot change followers on this request." };
  try {
    await addFollower(id, String(formData.get("followerId") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: "Follower added." };
}

export async function removeFollowerAction(id: string, userId: string): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot change followers on this request." };
  await removeFollower(id, userId, actorOf(user));
  revalidatePath(`/requests/${request.number}`);
  return { ok: true };
}

export async function emailTechnicianAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { user, request } = await guard(id, "edit");
  if (!request) return { error: "You cannot act on this request." };
  try {
    await emailTechnician(id, String(formData.get("message") ?? ""), actorOf(user));
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/requests/${request.number}`);
  return { ok: true, message: "Email sent to the technician." };
}
