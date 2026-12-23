// Phase 318: editing and deleting a request's notes, as the reference has an Edit and a Delete
// button beside each note. Notes only: replies and requester messages were sent as mail and stay.
// - Edit: the note's author, while they may edit the request; a note that came in by email cannot be
//   edited (the reference keeps those as they arrived). The text and its formatting change; the
//   people it mentions stay only while their @[Name] is still in it, and nobody new is notified
//   (mentions are made when a note is added).
// - Delete: the note's author while they may edit the request, or anyone who may delete the request.
//   Its files go with it, from the disk too.
// Both are recorded in the request's history. Server only.
import { rm } from "node:fs/promises";
import { db } from "@/lib/db";
import { recordHistory, type FieldChange } from "@/lib/requests/history";
import { oneRequestWhere, type ScopedUser } from "@/lib/requests/scope";
import { htmlFor } from "@/lib/rich-text/sanitize";
import { madePictures, pictureRows, withPictures, type PostedPicture } from "@/lib/rich-text/picture-files";
import { storagePath, type StoredFile } from "@/lib/storage";
import { fileCapProblem } from "@/lib/form-files";

type NoteUser = ScopedUser & { userType: string };
type Note = { kind: string; authorId: string | null; emailMessageId: string | null };

/** The longest note kept, as a reply or note may be. */
export const MAX_NOTE = 100_000;

/** What a person may do with a note, given their rights on its request (pure). */
export function noteRights(note: Note, userId: string, rights: { editRequest: boolean; deleteRequest: boolean }) {
  if (note.kind !== "NOTE") return { edit: false, delete: false };
  const own = note.authorId === userId && rights.editRequest;
  return { edit: own && !note.emailMessageId, delete: own || rights.deleteRequest };
}

/** The people a note still names, among those it mentioned. */
export function stillMentioned(body: string, mentioned: readonly { id: string; name: string }[]) {
  return mentioned.filter((m) => body.includes(`@[${m.name}]`)).map((m) => m.id);
}

/** A note's text as the history shows it: at most 300 characters. */
export const noteExcerpt = (text: string) => (text.length > 300 ? `${text.slice(0, 299)}…` : text);

async function allowed(user: NoteUser, requestId: string, action: "edit" | "delete") {
  const where = oneRequestWhere(user, action, requestId);
  return Boolean(where && (await db.request.count({ where })));
}

/** The note and what the person may do with it, or null when it is not a note they can reach. */
async function loadNote(user: NoteUser, commentId: string) {
  if (user.userType !== "TECHNICIAN") return null;
  const note = await db.requestComment.findUnique({ where: { id: commentId }, include: { request: { select: { number: true } } } });
  if (!note || note.kind !== "NOTE") return null;
  const [editRequest, deleteRequest] = await Promise.all([allowed(user, note.requestId, "edit"), allowed(user, note.requestId, "delete")]);
  return { note, rights: noteRights(note, user.id, { editRequest, deleteRequest }) };
}

export type NoteResult = { ok: true; number: number } | { error: string; fieldErrors?: Record<string, string[]> };

/** The words the history uses for a note's visibility (Phase 321). */
export const visibilityWord = (isPublic: boolean) => (isPublic ? "Visible to the requester" : "Internal");

/**
 * Changes a note's text (and its formatting when it matches the text). Phase 321: also its
 * visibility (`isPublic`, when given) and its files: `files` already stored, to attach, and
 * `removals`, ids of the note's own files to take off. Making a note visible sends no mail: notes'
 * mails go when they are added. The caller removes `files` from the disk if this refuses or fails.
 */
export async function editNote(
  user: NoteUser,
  commentId: string,
  /** Phase 420: `pictures` are pictures pasted into the text, already stored; the caller removes them too if this refuses or fails. */
  input: { body: string; bodyHtml?: string | null; isPublic?: boolean; files?: StoredFile[]; removals?: string[]; pictures?: PostedPicture[] },
): Promise<NoteResult> {
  const found = await loadNote(user, commentId);
  if (!found?.rights.edit) return { error: "You cannot edit this note." };
  const { note } = found;
  const written = input.body.trim();
  if (!written) return { error: "Check the highlighted fields.", fieldErrors: { body: ["Write the note."] } };
  if (written.length > MAX_NOTE) return { error: "Check the highlighted fields.", fieldErrors: { body: [`At most ${MAX_NOTE.toLocaleString("en")} characters.`] } };
  const files = input.files ?? [];
  const removals = [...new Set(input.removals ?? [])];
  if (removals.length) {
    const own = await db.attachment.count({ where: { id: { in: removals }, commentId: note.id } });
    if (own !== removals.length) return { error: "Check the highlighted fields.", fieldErrors: { files: ["That file is not one of this note's."] } };
  }
  const capProblem = files.length ? fileCapProblem((await db.attachment.count({ where: { commentId: note.id } })) - removals.length, files.length) : null;
  if (capProblem) return { error: "Check the highlighted fields.", fieldErrors: { files: [capProblem] } };
  // Phase 420: a picture stays while it is one of this note's own files that is not being taken off,
  // or came with the form; the text follows what stays.
  const pictures = input.pictures ?? [];
  const kept = (await db.attachment.findMany({ where: { commentId: note.id }, select: { id: true } })).map((a) => a.id).filter((id) => !removals.includes(id));
  const { body, bodyHtml } = withPictures(written, htmlFor(written, input.bodyHtml, { pictures: true }), madePictures(pictures), kept);
  if (!body) return { error: "Check the highlighted fields.", fieldErrors: { body: ["Write the note."] } };
  const isPublic = input.isPublic ?? note.isPublic;
  const textChanged = body !== note.body || bodyHtml !== note.bodyHtml;
  if (!textChanged && isPublic === note.isPublic && !files.length && !removals.length) return { ok: true, number: note.request.number };
  const mentioned = note.mentionIds.length ? await db.user.findMany({ where: { id: { in: note.mentionIds } }, select: { id: true, name: true } }) : [];
  const changes: FieldChange[] = [
    ...(textChanged && body !== note.body ? [{ field: "note", label: "Note", from: noteExcerpt(note.body), to: noteExcerpt(body) }] : []),
    ...(isPublic !== note.isPublic ? [{ field: "noteVisibility", label: "Note visibility", from: visibilityWord(note.isPublic), to: visibilityWord(isPublic) }] : []),
  ];
  const actor = { id: user.id, type: "user" as const };
  const gone = await db.$transaction(async (tx) => {
    await tx.requestComment.update({ where: { id: note.id }, data: { body, bodyHtml, isPublic, mentionIds: stillMentioned(body, mentioned) } });
    if (changes.length || textChanged) await recordHistory(tx, note.requestId, actor, "comment.note_edited", { changes, commentId: note.id });
    const added = [...files, ...pictureRows(pictures)];
    if (added.length) {
      await tx.attachment.createMany({ data: added.map((f) => ({ ...f, requestId: note.requestId, commentId: note.id, uploadedById: user.id })) });
      await recordHistory(tx, note.requestId, actor, "attachment.added", { files: added.map((f) => f.fileName), commentId: note.id });
    }
    const rows = removals.length ? await tx.attachment.findMany({ where: { id: { in: removals }, commentId: note.id }, select: { id: true, fileName: true, storageKey: true } }) : [];
    if (rows.length) {
      await tx.attachment.deleteMany({ where: { id: { in: rows.map((a) => a.id) } } });
      await recordHistory(tx, note.requestId, actor, "attachment.removed", { files: rows.map((a) => a.fileName), commentId: note.id });
    }
    return rows;
  });
  await Promise.all(gone.map((a) => rm(storagePath(a.storageKey), { force: true }).catch(() => undefined)));
  return { ok: true, number: note.request.number };
}

/** Deletes a note and its files. */
export async function deleteNote(user: NoteUser, commentId: string): Promise<NoteResult> {
  const found = await loadNote(user, commentId);
  if (!found?.rights.delete) return { error: "You cannot delete this note." };
  const { note } = found;
  const files = await db.$transaction(async (tx) => {
    const attached = await tx.attachment.findMany({ where: { commentId: note.id }, select: { storageKey: true, fileName: true } });
    // The files' rows go with the note (they belong to it).
    await tx.requestComment.delete({ where: { id: note.id } });
    await recordHistory(tx, note.requestId, { id: user.id, type: "user" }, "comment.note_deleted", { title: noteExcerpt(note.body), ...(attached.length ? { files: attached.map((a) => a.fileName) } : {}) });
    return attached;
  });
  await Promise.all(files.map((a) => rm(storagePath(a.storageKey), { force: true }).catch(() => undefined)));
  return { ok: true, number: note.request.number };
}
