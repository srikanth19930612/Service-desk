"use server";

// Phase 179: attaching and removing files on problems, changes, releases and projects (Phase 181:
// and on a project's milestones and tasks). The edit rights are checked again here
// (lib/record-attachments.ts); Remove takes only the file's id and finds the record from the file itself.
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { attachToRecord, isAttachmentKind, recordPath, removeRecordAttachment } from "@/lib/record-attachments";

export async function attachFilesAction(kind: string, recordId: string, _: FormState, formData: FormData): Promise<FormState> {
  if (!isAttachmentKind(kind)) return { error: "You cannot attach files here." };
  const user = await requireUser();
  const files = formData.getAll("files").filter((f): f is File => f instanceof File);
  const result = await attachToRecord(user, kind, recordId, files);
  if ("error" in result) return { error: result.error };
  const path = await recordPath(kind, recordId);
  if (path) revalidatePath(path);
  return { ok: true, message: `${result.count} file(s) attached.` };
}

/** Phases 203 and 204: files into one of a release's or change's stage or Planning boxes (`slot`), as that stage's rights allow. */
export async function attachBoxFilesAction(kind: string, recordId: string, slot: string, _: FormState, formData: FormData): Promise<FormState> {
  if (kind !== "release" && kind !== "change") return { error: "You cannot attach files here." };
  const user = await requireUser();
  const files = formData.getAll("files").filter((f): f is File => f instanceof File);
  const result = await attachToRecord(user, kind, recordId, files, slot);
  if ("error" in result) return { error: result.error };
  const path = await recordPath(kind, recordId);
  if (path) revalidatePath(path);
  return { ok: true, message: `${result.count} file(s) attached.` };
}

export async function removeAttachmentAction(attachmentId: string): Promise<FormState> {
  const user = await requireUser();
  const result = await removeRecordAttachment(user, attachmentId);
  if ("error" in result) return { error: result.error };
  const path = await recordPath(result.kind, result.id);
  if (path) revalidatePath(path);
  return { ok: true, message: "Attachment removed." };
}
