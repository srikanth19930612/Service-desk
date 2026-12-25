"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { raiseCancelFlag } from "@/lib/requests/cancel-flags";
import { raiseEscalation } from "@/lib/requests/escalations";
import { answerInfo } from "@/lib/requests/need-info";
import { editorUpdate } from "@/lib/requests/editors";
import { linkRequestAsset } from "@/lib/cmdb/links";
import { db } from "@/lib/db";
import { seenOptions } from "@/lib/edit-collisions";
import { formToObject, parseForm, type FormState } from "@/lib/form";
import { editorCandidatesWhere, loadPortalProfile, mayEditOwn, peopleInScope, portalRequestWhere, requesterMaySeeSolution, visibleTemplates } from "@/lib/portal";
import { addReminder, ReminderError, reminderSchemas } from "@/lib/reminders";
import { zoneOf } from "@/lib/time";
import { readAnswers, parseQuestions, withUnaskedAnswers } from "@/lib/requests/catalog";
import { readCustomInput } from "@/lib/requests/custom-fields";
import { readRequesterFields, requesterEditable, requesterLayoutOf, requesterShown } from "@/lib/requests/form-layout";
import { takeReply, type ReplyResult } from "@/lib/requests/follow-up";
import { addComment, createRequest, RequestError, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";
import { rateSolution } from "@/lib/solutions/service";
import { removeFiles, saveFiles, checkFiles } from "@/lib/storage";
import { takeRichText } from "@/lib/rich-text/sanitize";
import { takePictures } from "@/lib/rich-text/picture-files";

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

  // Raising for someone else: only when allowed, and only within the allowed scope.
  let requesterId = user.id;
  const onBehalf = String(formData.get("onBehalfOf") ?? "");
  if (onBehalf) {
    const scope = portal.allowOnBehalf ? peopleInScope(profile, portal.onBehalfScope) : null;
    const allowed = scope ? await db.user.count({ where: { AND: [scope, { id: onBehalf }] } }) : 0;
    if (!allowed) return { fieldErrors: { onBehalfOf: ["You cannot raise requests for this person."] } };
    requesterId = onBehalf;
  }

  // The editor, when the template has the field: someone the requester may involve.
  const editorId = String(formData.get("editorId") ?? "");
  if (editorId) {
    const scope = template.editorField !== "off" ? editorCandidatesWhere(profile, portal.recipientScope) : null;
    if (!scope || !(await db.user.count({ where: { AND: [scope, { id: editorId }] } }))) return { fieldErrors: { editorId: ["Choose someone else to fill in the details."] } };
  }

  // The template's requester view: only the fields it lets the requester fill in are read.
  const layout = requesterLayoutOf(template.requesterLayout);
  const descriptionHtml = takeRichText(formData, "description");
  const { fields, badEmails } = readRequesterFields(layout, (name) => (typeof formData.get(name) === "string" ? (formData.get(name) as string) : null));
  const subject = String(formData.get("subject") ?? "").trim();
  const { answers, errors } = readAnswers(parseQuestions(template.questions), formData);
  if (!subject) errors.subject = ["Enter a subject."];
  if (badEmails.length) errors.emailsToNotify = [`Not a valid address: ${badEmails.join(", ")}`];
  const files = requesterShown(layout).includes("attachments") ? formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0) : [];
  const fileError = await checkFiles(files);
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
        ...fields,
        subject,
        requesterId,
        // The service ignores anything that is not a portal field.
        customFields: readCustomInput(formToObject(formData)),
      },
      actor,
      {
        source: "portal",
        files: stored,
        answers,
        editorId: editorId || null,
        portalFields: requesterEditable(layout),
        // Formatting only for a description the requester view lets them write.
        html: "description" in fields ? { description: descriptionHtml } : undefined,
      },
    );
    // Raised from one of the requester's own assets, or with some picked on the form (when the
    // requester view has the Assets field): each is checked to be theirs, then linked.
    const fromAssetId = String(formData.get("fromAssetId") ?? "");
    const picked = requesterEditable(layout).includes("assets") ? formData.getAll("assetIds").map(String) : [];
    for (const assetId of [...new Set([fromAssetId, ...picked].filter(Boolean))].slice(0, 20)) {
      if (await db.asset.findFirst({ where: { id: assetId, userId: user.id, isDeleted: false }, select: { id: true } })) await linkRequestAsset(created.id, assetId, actor, true);
    }
    number = created.number;
  } catch (err) {
    return fail(err);
  }
  revalidatePath("/portal");
  redirect(`/portal/requests/${number}?created=1`);
}

/** A vote's result: the answer given ("yes" or "no") and the article's new totals. */
export type RateState = { ok?: boolean; message?: string; error?: string; yes?: number; no?: number } | undefined;

export async function rateArticle(solutionId: string, _: RateState, formData: FormData): Promise<RateState> {
  const user = await requireUser();
  const solution = await db.solution.findUnique({ where: { id: solutionId } });
  const visible = solution && (user.userType === "TECHNICIAN" || (await requesterMaySeeSolution(user.id, solution)));
  if (!visible) return { error: "Article not found." };
  const helpful = formData.get("helpful") === "yes";
  // The totals come back with the answer: the page is not re-rendered, which would count a view.
  const { yes, no } = await rateSolution(solutionId, user.id, helpful);
  return { ok: true, message: helpful ? "yes" : "no", yes, no };
}

/** Loads a request the requester owns, or null. */
async function ownRequest(userId: string, id: string) {
  return db.request.findFirst({ where: { AND: [portalRequestWhere(userId), { id }] }, include: { status: true, template: { select: { requesterLayout: true, questions: true } } } });
}

export async function portalReply(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const request = await ownRequest(user.id, id);
  if (!request) return { error: "Request not found." };
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const fileError = await checkFiles(files);
  if (fileError) return { fieldErrors: { files: [fileError] } };
  // People to keep informed: only within the allowed scope.
  const asked = formData.getAll("recipients").map(String).filter(Boolean);
  let added: string[] = [];
  if (asked.length) {
    const portal = await getSetting("portal");
    const scope = portal.allowRecipients ? peopleInScope(await loadPortalProfile(user.id), portal.recipientScope) : null;
    if (!scope) return { fieldErrors: { recipients: ["You cannot add people here."] } };
    added = (await db.user.findMany({ where: { AND: [scope, { id: { in: asked } }] }, select: { email: true } })).map((u) => u.email);
  }
  const bodyHtml = takeRichText(formData, "body", { pictures: true });
  // Phase 420: pictures pasted into the text.
  const taken = await takePictures(formData, "body", bodyHtml);
  if ("error" in taken) return { fieldErrors: { body: [taken.error] } };
  let landed: ReplyResult | null = null;
  try {
    const stored = files.length ? await saveFiles(files) : [];
    const actor: Actor = { id: user.id, name: user.name, type: "user" };
    // Phase 439: the reply goes where it belongs now, which may be a new request (see follow-up.ts).
    const reply = await takeReply({ requestId: id, actor, email: user.email, body: String(formData.get("body") ?? ""), bodyHtml, files: stored, pictures: taken.pictures, channel: "portal", copyTo: added });
    const people = reply.requestId === id ? request : await db.request.findUniqueOrThrow({ where: { id: reply.requestId }, select: { emailsToNotify: true } });
    if (reply.requestId !== id && (await ownRequest(user.id, reply.requestId))) landed = reply;
    const merged = [...new Set([...people.emailsToNotify, ...added])];
    if (merged.length !== people.emailsToNotify.length) await updateRequest(reply.requestId, { emailsToNotify: merged }, actor, { reason: "Requester added people to keep informed", freeMove: true });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/portal/requests/${request.number}`);
  // The message is on another request: the page of that one, which says how it came to be.
  if (landed) redirect(`/portal/requests/${landed.number}?${landed.did === "CREATED" ? "created" : "added"}=1`);
  return { ok: true, message: added.length ? `Message sent. ${added.length} more ${added.length === 1 ? "person is" : "people are"} kept informed.` : "Message sent." };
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
  } else if (portal.cancelMode === "request") {
    // Only ask: a cancel flag the technician accepts or rejects.
    try {
      await raiseCancelFlag(id, note, { ...actor, id: user.id });
    } catch (err) {
      return fail(err);
    }
    revalidatePath(`/portal/requests/${request.number}`);
    return { ok: true, message: "We have asked the technician to cancel it." };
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

/**
 * A requester edits their own open request on the template's requester view, when allowed:
 * only the fields the view lets them change are read, and their choices are checked as on a
 * new request; the rest keeps its values.
 */
export async function portalEdit(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const request = await ownRequest(user.id, id);
  if (!request) return { error: "Request not found." };
  const portal = await getSetting("portal");
  if (!mayEditOwn(portal.editOwn, request.kind) || request.status.statusType === "COMPLETED") return { error: "This request cannot be edited now." };
  const layout = requesterLayoutOf(request.template?.requesterLayout);
  const descriptionHtml = takeRichText(formData, "description");
  const { fields, badEmails } = readRequesterFields(layout, (name) => (typeof formData.get(name) === "string" ? (formData.get(name) as string) : null));
  const subject = String(formData.get("subject") ?? "").trim();
  // The service's questions are answered again on the form; files are added when the view shows Attachments.
  const questions = parseQuestions(request.template?.questions);
  const { answers: given, errors } = questions.length ? readAnswers(questions, formData) : { answers: undefined, errors: {} as Record<string, string[]> };
  // Phase 281: answers to questions no longer on the template were not on the form; they stay.
  const answers = given ? withUnaskedAnswers(request.answers, given, questions) : undefined;
  if (!subject) errors.subject = ["Enter a subject."];
  if (badEmails.length) errors.emailsToNotify = [`Not a valid address: ${badEmails.join(", ")}`];
  const files = requesterShown(layout).includes("attachments") ? formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0) : [];
  const fileError = await checkFiles(files);
  if (fileError) errors.files = [fileError];
  if (Object.keys(errors).length) return { error: "Check the highlighted fields.", fieldErrors: errors };
  const stored = files.length ? await saveFiles(files) : [];
  try {
    await updateRequest(
      id,
      { subject, ...fields, customFields: readCustomInput(formToObject(formData)) },
      { id: user.id, name: user.name, type: "user" },
      {
        reason: "Edited by the requester",
        audience: "portal",
        form: true,
        portalFields: requesterEditable(layout),
        answers,
        files: stored,
        ...("description" in fields && descriptionHtml !== undefined ? { html: { description: descriptionHtml } } : {}),
        // Phase 276: a page opened before someone else's change to a field it sends is refused
        // (fieldErrors.overwrite names the change) unless the requester ticks "Save anyway".
        ...seenOptions(formData, user),
      },
    );
  } catch (err) {
    if (stored.length) await removeFiles(stored);
    return fail(err);
  }
  revalidatePath(`/portal/requests/${request.number}`);
  redirect(`/portal/requests/${request.number}`);
}

/** A reminder on the requester's own request (when the portal allows it). */
export async function portalReminder(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const request = await ownRequest(user.id, id);
  if (!request) return { error: "Request not found." };
  if (!(await getSetting("portal")).requesterReminders) return { error: "Reminders are not available." };
  const parsed = parseForm(reminderSchemas(zoneOf(user)).ReminderSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await addReminder(user.id, parsed.data, id);
  } catch (err) {
    if (err instanceof ReminderError) return { error: err.message };
    throw err;
  }
  revalidatePath(`/portal/requests/${request.number}`);
  revalidatePath("/portal/reminders");
  return { ok: true, message: "Reminder set." };
}

/** People can change their own contact details, when allowed. */
export async function saveProfile(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await getSetting("portal")).allowProfileEdit) return { error: "Your details are kept by the service desk." };
  const clip = (k: string, n: number) => String(formData.get(k) ?? "").trim().slice(0, n) || null;
  await db.user.update({ where: { id: user.id }, data: { phone: clip("phone", 50), mobile: clip("mobile", 50), jobTitle: clip("jobTitle", 100) } });
  revalidatePath("/account");
  return { ok: true, message: "Details saved." };
}

/** Need more info: the requester answers an approver's question on their own request. */
export async function portalAnswerInfo(id: string, approvalId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const request = await ownRequest(user.id, id);
  if (!request || request.requesterId !== user.id) return { error: "Request not found." };
  try {
    await answerInfo(approvalId, String(formData.get("answer") ?? ""), { id: user.id, name: user.name, type: "user" }, request.id);
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/portal/requests/${request.number}`);
  return { ok: true, message: "Thanks, the approver has your answer." };
}

/** The request editor's one update, from the request page while it waits for them. */
export async function portalEditorUpdate(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const request = await db.request.findFirst({ where: { id, editorId: user.id, isDeleted: false }, select: { number: true } });
  if (!request) return { error: "Request not found." };
  try {
    await editorUpdate(id, { subject: String(formData.get("subject") ?? ""), description: String(formData.get("description") ?? "").trim() || null }, { id: user.id, name: user.name, type: "user" });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/portal/requests/${request.number}`);
  return { ok: true, message: "Thanks, the request goes ahead with your details." };
}

/**
 * Phase 399: the requester escalates their own open request (the Escalation tab), giving a reason.
 * Only the person it is for, or whoever raised it, as with cancelling; a colleague who may only read
 * it is refused, and so is a completed request or one already escalated.
 */
export async function portalEscalate(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const request = await ownRequest(user.id, id);
  if (!request) return { error: "Request not found." };
  try {
    await raiseEscalation(id, String(formData.get("reason") ?? ""), { id: user.id, name: user.name, type: "user" });
  } catch (err) {
    return fail(err);
  }
  revalidatePath(`/portal/requests/${request.number}`);
  return { ok: true, message: "Your request has been escalated." };
}
