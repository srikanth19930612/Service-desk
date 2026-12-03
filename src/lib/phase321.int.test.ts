// Phase 321: a request note's Edit also changes its visibility and its files (Phase 318 changed its
// text only): files added and the note's own files removed, each recorded; making it visible sends
// no mail.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { MAX_RECORD_FILES } from "@/lib/form-files";
import type { Grant } from "@/lib/permissions";
import { editNote, visibilityWord } from "@/lib/requests/note-edits";
import { addComment, createRequest, type Actor } from "@/lib/requests/service";
import { removeFiles, saveFiles, storagePath } from "@/lib/storage";

const MARK = "@p321.int.test";
const P = "INTP321 ";
let requesterId = "";
let author: Actor;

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
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P321 Requester" } })).id;
  const u = await db.user.create({ data: { email: `author${MARK}`, name: "P321 Author", userType: "TECHNICIAN" } });
  author = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const me = () => ({ id: author.id!, userType: "TECHNICIAN", groupIds: [], siteIds: [], grants: [{ module: "requests", action: "view", scope: "ALL" }, { module: "requests", action: "edit", scope: "ALL" }] as Grant[] });
const file = (name: string) => new File(["x"], name, { type: "text/plain" });

async function withNote(subject: string, files: string[] = []) {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, author, { source: "console" });
  const stored = files.length ? await saveFiles(files.map(file)) : [];
  const c = await addComment(r.id, { kind: "NOTE", body: "Checked the toner.", isPublic: false }, author, stored);
  return { r, note: await db.requestComment.findUniqueOrThrow({ where: { id: c.id }, include: { attachments: { orderBy: { fileName: "asc" } } } }) };
}
const entries = (requestId: string) =>
  db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId, action: { in: ["comment.note_edited", "attachment.added", "attachment.removed"] } }, orderBy: { createdAt: "asc" }, select: { action: true, changes: true } });

describe("a note's visibility and files on its Edit", () => {
  it("makes it visible to the requester, recorded, without a mail", async () => {
    const { r, note } = await withNote("Visible");
    const mails = await db.emailMessage.count({ where: { entityId: r.id } });
    expect(await editNote(me(), note.id, { body: note.body, isPublic: true })).toMatchObject({ ok: true });
    expect((await db.requestComment.findUniqueOrThrow({ where: { id: note.id } })).isPublic).toBe(true);
    expect(await entries(r.id)).toEqual([
      { action: "comment.note_edited", changes: { changes: [{ field: "noteVisibility", label: "Note visibility", from: "Internal", to: "Visible to the requester" }], commentId: note.id } },
    ]);
    expect(await db.emailMessage.count({ where: { entityId: r.id } })).toBe(mails);
    // Left out, the visibility stays as it is.
    await editNote(me(), note.id, { body: "Checked the toner again." });
    expect((await db.requestComment.findUniqueOrThrow({ where: { id: note.id } })).isPublic).toBe(true);
  });

  it("attaches new files and removes the ticked ones, recording each", async () => {
    const { r, note } = await withNote("Files", ["a.txt", "b.txt"]);
    const [a, b] = note.attachments;
    const stored = await saveFiles([file("c.txt")]);
    expect(await editNote(me(), note.id, { body: note.body, files: stored, removals: [a.id] })).toMatchObject({ ok: true });
    const now = await db.attachment.findMany({ where: { commentId: note.id }, orderBy: { fileName: "asc" } });
    expect(now.map((f) => f.fileName)).toEqual(["b.txt", "c.txt"]);
    expect(now.every((f) => f.requestId === r.id)).toBe(true);
    expect(existsSync(storagePath(a.storageKey))).toBe(false);
    expect(existsSync(storagePath(b.storageKey))).toBe(true);
    expect(await entries(r.id)).toEqual([
      { action: "attachment.added", changes: { files: ["c.txt"], commentId: note.id } },
      { action: "attachment.removed", changes: { files: ["a.txt"], commentId: note.id } },
    ]);
  });

  it("refuses a file that is not the note's, and the cap, changing nothing", async () => {
    const { r, note } = await withNote("Refused", ["a.txt"]);
    const other = await withNote("Other", ["x.txt"]);
    expect(await editNote(me(), note.id, { body: "Changed", removals: [other.note.attachments[0].id] })).toMatchObject({ fieldErrors: { files: ["That file is not one of this note's."] } });
    const many = await saveFiles(Array.from({ length: MAX_RECORD_FILES }, (_, i) => file(`f${i}.txt`)));
    expect(await editNote(me(), note.id, { body: "Changed", files: many })).toMatchObject({ fieldErrors: { files: [`A record keeps at most ${MAX_RECORD_FILES} files; this one would have ${MAX_RECORD_FILES + 1}.`] } });
    // The action removes refused files from the disk; here the test does.
    await removeFiles(many);
    expect((await db.requestComment.findUniqueOrThrow({ where: { id: note.id } })).body).toBe("Checked the toner.");
    expect(await db.attachment.count({ where: { commentId: note.id } })).toBe(1);
    expect(await entries(r.id)).toEqual([]);
  });

  it("names the visibility in words", () => {
    expect(visibilityWord(true)).toBe("Visible to the requester");
    expect(visibilityWord(false)).toBe("Internal");
  });
});
