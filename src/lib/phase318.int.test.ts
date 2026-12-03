// Phase 318: a request's notes can be edited by their author and deleted by their author or by
// someone who may delete the request, as the reference's Edit and Delete beside each note.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { deleteNote, editNote, noteExcerpt, noteRights, stillMentioned } from "@/lib/requests/note-edits";
import { addComment, createRequest, type Actor } from "@/lib/requests/service";
import { saveFiles, storagePath } from "@/lib/storage";

const MARK = "@p318.int.test";
const P = "INTP318 ";
let requesterId = "";
let author: Actor;
let other: Actor;
let mentioned: { id: string; name: string };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P318 Requester" } })).id;
  const tech = async (key: string, name: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  author = await tech("author", "P318 Author");
  other = await tech("other", "P318 Other");
  const m = await tech("mentioned", "P318 Mentioned");
  mentioned = { id: m.id!, name: m.name };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const person = (id: string, actions: string[], userType = "TECHNICIAN") => ({
  id,
  userType,
  groupIds: [],
  siteIds: [],
  grants: ["view", ...actions].map((action) => ({ module: "requests", action, scope: "ALL" })) as Grant[],
});
const history = (requestId: string, action: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId, action }, select: { changes: true, actorId: true } });

async function withNote(subject: string, body = "Checked the toner.", files: string[] = []) {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, author, { source: "console" });
  const stored = files.length ? await saveFiles(files.map((f) => new File(["x"], f, { type: "text/plain" }))) : [];
  const c = await addComment(r.id, { kind: "NOTE", body, isPublic: false }, author, stored);
  return { r, note: await db.requestComment.findUniqueOrThrow({ where: { id: c.id }, include: { attachments: true } }) };
}

describe("editing a note", () => {
  it("lets its author change the text, recorded with before and after", async () => {
    const { r, note } = await withNote("Toner");
    expect(await editNote(person(author.id!, ["edit"]), note.id, { body: "  Replaced the toner.  " })).toEqual({ ok: true, number: r.number });
    expect((await db.requestComment.findUniqueOrThrow({ where: { id: note.id } })).body).toBe("Replaced the toner.");
    expect(await history(r.id, "comment.note_edited")).toEqual([
      { actorId: author.id, changes: { changes: [{ field: "note", label: "Note", from: "Checked the toner.", to: "Replaced the toner." }], commentId: note.id } },
    ]);
    // Saving the same text records nothing more.
    await editNote(person(author.id!, ["edit"]), note.id, { body: "Replaced the toner." });
    expect(await history(r.id, "comment.note_edited")).toHaveLength(1);
  });

  it("refuses someone else, an author who may no longer edit the request, an empty note and a reply", async () => {
    const { r, note } = await withNote("Paper");
    expect(await editNote(person(other.id!, ["edit", "delete"]), note.id, { body: "Mine now" })).toEqual({ error: "You cannot edit this note." });
    expect(await editNote(person(author.id!, []), note.id, { body: "Mine now" })).toEqual({ error: "You cannot edit this note." });
    expect(await editNote(person(author.id!, ["edit"], "REQUESTER"), note.id, { body: "Mine now" })).toEqual({ error: "You cannot edit this note." });
    expect(await editNote(person(author.id!, ["edit"]), note.id, { body: "   " })).toMatchObject({ fieldErrors: { body: ["Write the note."] } });
    const reply = await addComment(r.id, { kind: "REPLY", body: "We are on it." }, author);
    expect(await editNote(person(author.id!, ["edit"]), reply.id, { body: "Changed" })).toEqual({ error: "You cannot edit this note." });
    // A note that came in by email stays as it arrived.
    await db.requestComment.update({ where: { id: note.id }, data: { emailMessageId: "<p318@mail>" } });
    expect(await editNote(person(author.id!, ["edit"]), note.id, { body: "Changed" })).toEqual({ error: "You cannot edit this note." });
    expect((await db.requestComment.findUniqueOrThrow({ where: { id: note.id } })).body).toBe("Checked the toner.");
  });

  it("keeps a mention only while its name is still in the text", async () => {
    const { note } = await withNote("Mention", `Ask @[${mentioned.name}] about it.`);
    await db.requestComment.update({ where: { id: note.id }, data: { mentionIds: [mentioned.id] } });
    await editNote(person(author.id!, ["edit"]), note.id, { body: `Ask @[${mentioned.name}] first.` });
    expect((await db.requestComment.findUniqueOrThrow({ where: { id: note.id } })).mentionIds).toEqual([mentioned.id]);
    await editNote(person(author.id!, ["edit"]), note.id, { body: "Asked already." });
    expect((await db.requestComment.findUniqueOrThrow({ where: { id: note.id } })).mentionIds).toEqual([]);
  });
});

describe("deleting a note", () => {
  it("lets its author delete it with its files, recorded", async () => {
    const { r, note } = await withNote("Delete", "Old note", ["photo.txt"]);
    const key = note.attachments[0].storageKey;
    expect(existsSync(storagePath(key))).toBe(true);
    expect(await deleteNote(person(author.id!, ["edit"]), note.id)).toEqual({ ok: true, number: r.number });
    expect(await db.requestComment.findUnique({ where: { id: note.id } })).toBeNull();
    expect(await db.attachment.count({ where: { commentId: note.id } })).toBe(0);
    expect(existsSync(storagePath(key))).toBe(false);
    expect(await history(r.id, "comment.note_deleted")).toEqual([{ actorId: author.id, changes: { title: "Old note", files: ["photo.txt"] } }]);
  });

  it("lets someone who may delete the request delete another's note, but not someone who may only edit it", async () => {
    const { note } = await withNote("Others");
    expect(await deleteNote(person(other.id!, ["edit"]), note.id)).toEqual({ error: "You cannot delete this note." });
    expect(await db.requestComment.findUnique({ where: { id: note.id } })).not.toBeNull();
    expect(await deleteNote(person(other.id!, ["edit", "delete"]), note.id)).toMatchObject({ ok: true });
    expect(await db.requestComment.findUnique({ where: { id: note.id } })).toBeNull();
  });
});

describe("note rights and wording", () => {
  it("follow the note's kind, author and the person's rights on the request", () => {
    const note = { kind: "NOTE", authorId: "a", emailMessageId: null };
    expect(noteRights(note, "a", { editRequest: true, deleteRequest: false })).toEqual({ edit: true, delete: true });
    expect(noteRights(note, "a", { editRequest: false, deleteRequest: false })).toEqual({ edit: false, delete: false });
    expect(noteRights(note, "b", { editRequest: true, deleteRequest: false })).toEqual({ edit: false, delete: false });
    expect(noteRights(note, "b", { editRequest: true, deleteRequest: true })).toEqual({ edit: false, delete: true });
    expect(noteRights({ ...note, emailMessageId: "m" }, "a", { editRequest: true, deleteRequest: false })).toEqual({ edit: false, delete: true });
    expect(noteRights({ ...note, kind: "REPLY" }, "a", { editRequest: true, deleteRequest: true })).toEqual({ edit: false, delete: false });
  });

  it("cut a long note for the history and keep the named mentions", () => {
    expect(noteExcerpt("x".repeat(400))).toHaveLength(300);
    expect(noteExcerpt("short")).toBe("short");
    expect(stillMentioned("Hi @[Ann]", [{ id: "1", name: "Ann" }, { id: "2", name: "Ben" }])).toEqual(["1"]);
  });
});
