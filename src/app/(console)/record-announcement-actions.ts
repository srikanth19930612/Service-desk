"use server";

// The Announcements tab of requests, problems, changes and releases.
import { revalidatePath } from "next/cache";
import { announcementLookups, announcementSchema, readEmailTo, readShares } from "@/lib/announcement-form";
import { zoneOf } from "@/lib/time";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import { oneChangeWhere } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { parseForm, type FormState } from "@/lib/form";
import { oneProblemWhere } from "@/lib/problems/scope";
import { addRecordAnnouncement, deleteRecordAnnouncement, type RecordKind } from "@/lib/record-announcements";
import { oneReleaseWhere } from "@/lib/releases/scope";
import { oneRequestWhere } from "@/lib/requests/scope";
import { stageRights } from "@/lib/stage-roles";
import { htmlFor, takeRichText } from "@/lib/rich-text/sanitize";

/** The record when the person may edit it (for changes and releases, its current stage too). */
async function editableRecord(user: CurrentUser, kind: RecordKind, id: string) {
  if (kind === "request") {
    if (user.userType !== "TECHNICIAN") return null;
    const w = oneRequestWhere(user, "edit", id);
    return w ? db.request.findFirst({ where: w, select: { id: true, number: true, kind: true } }) : null;
  }
  if (kind === "problem") {
    const w = oneProblemWhere(user, "edit", id);
    return w ? db.problem.findFirst({ where: w, select: { id: true, number: true } }) : null;
  }
  const stageModule = kind === "change" ? "CHANGE" : "RELEASE";
  const w = kind === "change" ? oneChangeWhere(user, "edit", id) : oneReleaseWhere(user, "edit", id);
  const row = w ? (kind === "change" ? await db.change.findFirst({ where: w as never, select: { id: true, number: true } }) : await db.release.findFirst({ where: w as never, select: { id: true, number: true } })) : null;
  if (!row) return null;
  const rights = await stageRights(user, stageModule, id);
  return rights?.canEdit(rights.stage) ? row : null;
}

export async function addRecordAnnouncementAction(kind: RecordKind, recordId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const record = await editableRecord(user, kind, recordId);
  if (!record) return { error: `You cannot add announcements to this ${kind}.` };
  const bodyHtml = takeRichText(formData, "body");
  const parsed = parseForm(announcementSchema(zoneOf(user)), formData);
  if (!parsed.ok) return parsed.state;
  const emailTo = readEmailTo(formData.get("emailTo"));
  if (emailTo.error) return { fieldErrors: { emailTo: [emailTo.error] } };
  const shared = await readShares(parsed.data.access, formData);
  if (shared.error) return { fieldErrors: { shareWith: [shared.error] } };
  await addRecordAnnouncement(kind, record, { ...parsed.data, bodyHtml: htmlFor(parsed.data.body, bodyHtml), ...(await announcementLookups(formData)) }, user, emailTo.emails, shared.shares);
  revalidatePath(`/${kind}s/${record.number}`);
  revalidatePath("/portal");
  return { ok: true, message: emailTo.emails.length ? `Announcement added and emailed to ${emailTo.emails.length}.` : "Announcement added." };
}

export async function deleteRecordAnnouncementAction(kind: RecordKind, recordId: string, announcementId: string): Promise<FormState> {
  const user = await requireUser();
  const record = await editableRecord(user, kind, recordId);
  if (!record) return { error: `You cannot remove announcements from this ${kind}.` };
  await deleteRecordAnnouncement(kind, recordId, announcementId, user);
  revalidatePath(`/${kind}s/${record.number}`);
  return { ok: true, message: "Announcement removed." };
}
