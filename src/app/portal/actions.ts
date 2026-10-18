"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formToObject, type FormState } from "@/lib/form";
import { loadPortalProfile, portalRequestWhere, visibleTemplates } from "@/lib/portal";
import { readAnswers, parseQuestions } from "@/lib/requests/catalog";
import { readCustomInput } from "@/lib/requests/custom-fields";
import { addComment, createRequest, RequestError, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";
import { isPortalVisible, rateSolution } from "@/lib/solutions/service";
import { saveFiles, validateFiles } from "@/lib/storage";

function fail(err: unknown): FormState {
  if (err instanceof RequestError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

export async function submitPortalRequest(templateId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const profile = await loadPortalProfile(user.id);
  const template = (await visibleTemplates(profile)).find((t) => t.id === templateId);
  if (!template) return { error: "This service is not available to you." };
  const portal = await getSetting("portal");

  // Raising for a colleague: only in the same department, and only when allowed.
  let requesterId = user.id;
  const onBehalf = String(formData.get("onBehalfOf") ?? "");
  if (onBehalf) {
    const colleague = await db.user.findUnique({ where: { id: onBehalf }, select: { departmentId: true, isActive: true } });
    if (!portal.allowOnBehalf || !profile.departmentId || colleague?.departmentId !== profile.departmentId || !colleague.isActive) {
      return { fieldErrors: { onBehalfOf: ["You cannot raise requests for this person."] } };
    }
    requesterId = onBehalf;
  }

  const subject = String(formData.get("subject") ?? "").trim();
  const { answers, errors } = readAnswers(parseQuestions(template.questions), formData);
  if (!subject) errors.subject = ["Enter a subject."];
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const fileError = validateFiles(files);
  if (fileError) errors.files = [fileError];
  if (Object.keys(errors).length) return { error: "Check the highlighted fields.", fieldErrors: errors };

  const actor: Actor = { id: user.id, name: user.name, type: "user" };
  let number: number;
  try {
    const stored = files.length ? await saveFiles(files) : [];
    const created = await createRequest(
      {
        kind: template.kind,
        templateId: template.id,
        subject,
        description: String(formData.get("description") ?? "").trim() || null,
        requesterId,
        // The service ignores anything that is not a portal field.
        customFields: readCustomInput(formToObject(formData)),
      },
      actor,
      { source: "portal", files: stored, answers },
    );
    number = created.number;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/portal");
  redirect(`/portal/requests/${number}?created=1`);
}

export async function rateArticle(solutionId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const solution = await db.solution.findUnique({ where: { id: solutionId } });
  const visible = solution && (user.userType === "TECHNICIAN" || isPortalVisible(solution));
  if (!visible) return { error: "Article not found." };
  const helpful = formData.get("helpful") === "yes";
  await rateSolution(solutionId, user.id, helpful);
  return { ok: true, message: helpful ? "yes" : "no" };
}

/** Loads a request the requester owns, or null. */
async function ownRequest(userId: string, id: string) {
  return db.request.findFirst({ where: { AND: [portalRequestWhere(userId), { id }] }, include: { status: true } });
}

export async function portalReply(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const request = await ownRequest(user.id, id);
  if (!request) return { error: "Request not found." };
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const fileError = validateFiles(files);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  try {
    const stored = files.length ? await saveFiles(files) : [];
    await addComment(id, { kind: "REQUESTER_MESSAGE", body: String(formData.get("body") ?? "") }, { id: user.id, name: user.name, type: "user" }, stored);
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/portal/requests/${request.number}`);
  return { ok: true, message: "Message sent." };
}

export async function portalCloseOrCancel(id: string, action: "close" | "cancel", _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const request = await ownRequest(user.id, id);
  if (!request) return { error: "Request not found." };
  const portal = await getSetting("portal");
  const actor: Actor = { id: user.id, name: user.name, type: "user" };
  const note = String(formData.get("note") ?? "").trim();

  if (action === "close") {
    if (!portal.allowClose || request.status.systemKey !== "resolved") return { error: "This request cannot be closed now." };
  } else if (!portal.allowCancel || request.status.statusType === "COMPLETED") {
    return { error: "This request cannot be cancelled now." };
  }
  const target = await db.status.findUniqueOrThrow({ where: { systemKey: action === "close" ? "closed" : "canceled" } });
  try {
    // A requester message on a resolved request would reopen it, so notes only go with cancellations.
    if (note && action === "cancel") await addComment(id, { kind: "REQUESTER_MESSAGE", body: note }, actor);
    await updateRequest(
      id,
      { statusId: target.id, ...(action === "cancel" ? { closureComments: note || "Cancelled by the requester." } : {}) },
      actor,
      { reason: action === "close" ? "Requester confirmed the fix" : "Requester cancelled the request", freeMove: true },
    );
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/portal/requests/${request.number}`);
  return { ok: true, message: action === "close" ? "Thanks for confirming. The request is closed." : "Your request has been cancelled." };
}
