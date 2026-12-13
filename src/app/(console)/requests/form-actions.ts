"use server";

import { oneAssetWhere } from "@/lib/assets/scope";
import { linkRequestAsset } from "@/lib/cmdb/links";
import { redirect } from "next/navigation";
import * as z from "zod";
import { requireTechnician, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { fromLocalInput, toLocalInput } from "@/lib/local-time";
import { EDITABLE_DATE_ITEMS } from "@/lib/requests/form-layout";
import { zoneOf } from "@/lib/time";
import { readCustomInput } from "@/lib/requests/custom-fields";
import { pageMark, seenOptions } from "@/lib/edit-collisions";
import { patchPermissionError, skipStaleAssignment } from "@/lib/requests/patch-permissions";
import { linkChildren } from "@/lib/requests/links";
import { oneRequestWhere } from "@/lib/requests/scope";
import { createRequest, RequestError, updateRequest, type Actor, type RequestFields } from "@/lib/requests/service";
import { parseQuestions, readAnswers } from "@/lib/requests/catalog";
import { saveFiles, validateFiles } from "@/lib/storage";
import { getSetting } from "@/lib/settings";
import { takeRichText } from "@/lib/rich-text/sanitize";

const ID_FIELDS = [
  "requesterId", "technicianId", "groupId", "siteId", "statusId", "priorityId", "impactId", "urgencyId",
  "levelId", "modeId", "requestTypeId", "categoryId", "subCategoryId", "itemId", "slaId",
] as const;

/** Turns form values into service fields: empty strings become null, emails become a list. */
function toFields(raw: Record<string, FormDataEntryValue | FormDataEntryValue[]>) {
  const str = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  const out: Record<string, unknown> = {
    subject: str("subject"),
    description: str("description") || null,
    impactDetails: str("impactDetails") || null,
  };
  for (const k of ID_FIELDS) out[k] = str(k) || null;
  const emails = str("emailsToNotify").split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean);
  const bad = emails.filter((e) => !z.email().safeParse(e).success);
  return { fields: { ...out, emailsToNotify: emails }, badEmails: bad };
}

/** With technicians left out of the requester list (Request settings), a technician is refused there too. */
async function requesterError(requesterId: unknown, before: string | null = null): Promise<FormState | null> {
  if (typeof requesterId !== "string" || !requesterId || requesterId === before || (await getSetting("requests")).technicianRequesters) return null;
  const u = await db.user.findUnique({ where: { id: requesterId }, select: { userType: true } });
  return u?.userType === "TECHNICIAN" ? { fieldErrors: { requesterId: ["Choose a requester who is not a technician."] } } : null;
}

function errorState(err: unknown): FormState {
  if (err instanceof RequestError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

export async function createRequestAction(templateId: string | null, kind: "INCIDENT" | "SERVICE_REQUEST", _: FormState, formData: FormData): Promise<FormState> {
  // SEC-17: the console's form sets every field (requester, technician, SLA, people to notify).
  // Requesters hold "requests create" for the portal's own form, not this one.
  const user = await requireTechnician();
  if (!user.grants.some((g) => g.module === "requests" && g.action === "create")) return { error: "You cannot create requests." };
  const descriptionHtml = takeRichText(formData, "description");
  const { fields, badEmails } = toFields(formToObject(formData));
  if (badEmails.length) return { fieldErrors: { emailsToNotify: [`Not a valid address: ${badEmails.join(", ")}`] } };
  const notRequester = await requesterError((fields as Record<string, unknown>).requesterId);
  if (notRequester) return notRequester;

  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const fileError = validateFiles(files);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  const template = templateId ? await db.requestTemplate.findUnique({ where: { id: templateId } }) : null;
  const { answers, errors: answerErrors } = readAnswers(parseQuestions(template?.questions), formData);
  if (Object.keys(answerErrors).length) return { error: "Answer the required questions.", fieldErrors: answerErrors };

  const actor: Actor = { id: user.id, name: user.name, type: "user" };
  let number: number;
  try {
    const stored = files.length ? await saveFiles(files) : [];
    const customFields = readCustomInput(formToObject(formData));
    const created = await createRequest({ ...(fields as RequestFields), kind, templateId, customFields }, actor, {
      source: "console",
      files: stored,
      answers,
      html: { description: descriptionHtml },
    });
    number = created.number;
    // The asset the request was raised from and the ones picked on the form (20 at most):
    // each is linked only when the person can see it.
    // Created from an incident: linked under it (or under its parent) once it exists.
    const fromRequestId = String(formData.get("fromRequestId") ?? "");
    const fromWhere = fromRequestId ? oneRequestWhere(user, "view", fromRequestId) : null;
    if (fromWhere && (await db.request.findFirst({ where: fromWhere, select: { id: true } }))) {
      await linkChildren(fromRequestId, [created.id], "Created from this request", actor);
    }
    const fromAssetId = String(formData.get("fromAssetId") ?? "");
    const picked = formData.getAll("assetIds").map(String);
    const assetIds = [...new Set([fromAssetId, ...picked].filter(Boolean))].slice(0, 20);
    for (const assetId of assetIds) {
      const assetWhere = oneAssetWhere(user, "view", assetId);
      if (assetWhere && (await db.asset.findFirst({ where: assetWhere, select: { id: true } }))) await linkRequestAsset(created.id, assetId, actor, true);
    }
  } catch (err) {
    return errorState(err);
  }
  redirect(`/requests/${number}`);
}

/**
 * Quick incident: requester, site, subject and description, raised with the default incident
 * template like the full form, then the new incident opens.
 */
export async function quickIncidentAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN" || !user.grants.some((g) => g.module === "requests" && g.action === "create")) return { error: "You cannot create requests." };
  if (!(await getSetting("requests")).quickIncident) return { error: "Quick incident is switched off." };
  const descriptionHtml = takeRichText(formData, "description");
  const s = (k: string) => String(formData.get(k) ?? "").trim();
  if (!s("requesterId")) return { fieldErrors: { requesterId: ["Choose a requester."] } };
  const notRequester = await requesterError(s("requesterId"));
  if (notRequester) return notRequester;
  const template = await db.requestTemplate.findFirst({ where: { isActive: true, kind: "INCIDENT" }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true } });
  let number: number;
  try {
    const created = await createRequest(
      { kind: "INCIDENT", templateId: template?.id ?? null, requesterId: s("requesterId"), siteId: s("siteId") || null, subject: s("subject"), description: s("description") || null },
      { id: user.id, name: user.name, type: "user" },
      { source: "console", html: { description: descriptionHtml } },
    );
    number = created.number;
  } catch (err) {
    return errorState(err);
  }
  redirect(`/requests/${number}`);
}

export async function updateRequestAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  // SEC-17: as for creating, the console's edit form is for technicians.
  const user = await requireTechnician();
  const where = oneRequestWhere(user, "edit", id);
  if (!where || !(await db.request.findFirst({ where, select: { id: true } }))) return { error: "You cannot edit this request." };
  const descriptionHtml = takeRichText(formData, "description");
  const { fields, badEmails } = toFields(formToObject(formData));
  if (badEmails.length) return { fieldErrors: { emailsToNotify: [`Not a valid address: ${badEmails.join(", ")}`] } };
  // Only fields present in the form are changed.
  const patch: Record<string, unknown> = Object.fromEntries(Object.entries(fields).filter(([k]) => formData.has(k)));
  const stored = await db.request.findUnique({ where: { id }, select: { requesterId: true, createdAt: true, resolutionDueAt: true, responseDueAt: true } });
  // An unchanged requester stays even if they have since become a technician.
  const notRequester = await requesterError(patch.requesterId, stored?.requesterId ?? null);
  if (notRequester) return notRequester;
  // The dates on the form are read in the person's zone. One posted back as it was shown is
  // left alone (the input drops the seconds); a cleared due date is none, a cleared created date stays.
  const zone = zoneOf(user);
  const dateErrors: Record<string, string[]> = {};
  for (const k of EDITABLE_DATE_ITEMS) {
    if (!formData.has(k)) continue;
    const raw = String(formData.get(k) ?? "").trim();
    if (raw === toLocalInput(stored?.[k], zone)) continue;
    if (!raw) {
      if (k !== "createdAt") patch[k] = null;
      continue;
    }
    const d = fromLocalInput(raw, zone);
    if (Number.isNaN(d.getTime())) dateErrors[k] = ["Enter a date and time."];
    else patch[k] = d;
  }
  if (Object.keys(dateErrors).length) return { error: "Check the highlighted fields.", fieldErrors: dateErrors };
  // Disabled child selects are not posted: clearing a parent clears its children.
  if (formData.has("categoryId") && !patch.categoryId) Object.assign(patch, { subCategoryId: null, itemId: null });
  if (formData.has("categoryId") && !formData.has("subCategoryId")) Object.assign(patch, { subCategoryId: null, itemId: null });
  if (formData.has("subCategoryId") && !formData.has("itemId")) patch.itemId = null;
  // The edit form shows every custom field the request can have, so send them all.
  patch.customFields = readCustomInput(formToObject(formData));
  // Phase 334: someone who may not assign keeps a reassignment made after their page was drawn.
  await skipStaleAssignment(user, id, patch, pageMark(formData));
  const denied = await patchPermissionError(user, id, patch as { technicianId?: string | null; groupId?: string | null; statusId?: string | null });
  if (denied) return { error: denied };
  let number: number;
  try {
    // Phase 273: a page opened before someone else's change is stopped before it puts their values
    // back, unless the person chose to save anyway.
    const updated = await updateRequest(id, patch, { id: user.id, name: user.name, type: "user" }, {
      form: true,
      acknowledged: formData.get("acknowledged") === "on",
      ...(descriptionHtml !== undefined ? { html: { description: descriptionHtml } } : {}),
      ...seenOptions(formData, user),
    });
    number = updated.number;
  } catch (err) {
    return errorState(err);
  }
  redirect(`/requests/${number}`);
}
