// Phase 420: a picture pasted into a reply or a note is a file of that comment, the text shows it
// in place, the mail carries it, and nothing but the comment's own pictures can be pointed at.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { editNote } from "@/lib/requests/note-edits";
import { addComment, createRequest, type Actor } from "@/lib/requests/service";
import { pictureCid } from "@/lib/rich-text/mail-html";
import { takePictures } from "@/lib/rich-text/picture-files";
import { picturesFieldName } from "@/lib/rich-text/pictures";
import { takeRichText } from "@/lib/rich-text/sanitize";
import { htmlFieldName } from "@/lib/rich-text/text";
import { storagePath, storedFiles } from "@/lib/storage";

const MARK = "@p420.int.test";
const P = "INTP420 ";
// A one-pixel PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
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
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P420 Requester" } })).id;
  const u = await db.user.create({ data: { email: `author${MARK}`, name: "P420 Author", userType: "TECHNICIAN" } });
  author = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const me = () => ({ id: author.id!, userType: "TECHNICIAN", groupIds: [], siteIds: [], grants: [{ module: "requests", action: "view", scope: "ALL" }, { module: "requests", action: "edit", scope: "ALL" }] as Grant[] });
const request = (subject: string) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, author, { source: "console" });
const picture = (data: Uint8Array = PNG, name = "image.png") => new File([new Uint8Array(data)], name, { type: "image/png" });

/** What the editor posts: the HTML (pictures point at the files by their place) and the files. */
function form(html: string, files: File[] = []) {
  const fd = new FormData();
  fd.set("body", "whatever the browser says");
  fd.set(htmlFieldName("body"), html);
  for (const f of files) fd.append(picturesFieldName("body"), f);
  return fd;
}
/** As the action does: clean the text, take its pictures. */
async function posted(html: string, files: File[] = []) {
  const fd = form(html, files);
  const bodyHtml = takeRichText(fd, "body", { pictures: true });
  return { body: String(fd.get("body")), bodyHtml, taken: await takePictures(fd, "body", bodyHtml), fd };
}
const comment = (id: string) => db.requestComment.findUniqueOrThrow({ where: { id }, include: { attachments: true } });

describe("a picture pasted into a reply", () => {
  it("becomes a file of the reply, shown in place and carried by the mail", async () => {
    const r = await request("Reply");
    const p = await posted(`<p>See this:</p><p><img src="blob:http://desk/1" data-inline="0" onerror="x()"></p>`, [picture()]);
    expect(p.body).toBe("See this:\n\n[picture]");
    // The form's own picture field is taken off it.
    expect(p.fd.getAll(picturesFieldName("body"))).toEqual([]);
    if ("error" in p.taken) throw new Error(p.taken.error);
    expect(p.taken.pictures).toHaveLength(1);
    const made = await addComment(r.id, { kind: "REPLY", body: p.body, bodyHtml: p.bodyHtml }, author, [], p.taken.pictures);
    const c = await comment(made.id);
    expect(c.attachments).toHaveLength(1);
    const [file] = c.attachments;
    expect(file).toMatchObject({ fileName: "pasted-picture-1.png", mimeType: "image/png", size: PNG.length, requestId: r.id });
    expect(existsSync(storagePath(file.storageKey))).toBe(true);
    expect(c.body).toBe("See this:\n\n[picture]");
    expect(c.bodyHtml).toBe(`<p>See this:</p><p><img data-attachment="${file.id}" /></p>`);

    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityId: r.id, notificationEvent: "request.reply.requester" } });
    expect(mail.htmlBody).toContain(`<img src="cid:${pictureCid(file.id)}"`);
    expect(mail.htmlBody).not.toMatch(/blob:|onerror|data-attachment|data-inline/);
    expect(mail.textBody).toContain("[picture]");
    expect(storedFiles(mail.attachments)).toEqual([{ storageKey: file.storageKey, fileName: "pasted-picture-1.png", mimeType: "image/png", size: PNG.length, cid: pictureCid(file.id) }]);
  });

  it("keeps only the pictures the text still shows", async () => {
    const r = await request("Deleted one");
    // Two were pasted, the first was deleted again: its file is posted but not kept.
    const p = await posted(`<p>Only the second <img data-inline="1"></p>`, [picture(), picture()]);
    if ("error" in p.taken) throw new Error(p.taken.error);
    expect(p.taken.pictures.map((x) => x.index)).toEqual([1]);
    const made = await addComment(r.id, { kind: "NOTE", body: p.body, bodyHtml: p.bodyHtml, isPublic: false }, author, [], p.taken.pictures);
    const c = await comment(made.id);
    expect(c.attachments.map((a) => a.fileName)).toEqual(["pasted-picture-2.png"]);
    expect(c.bodyHtml).toBe(`<p>Only the second <img data-attachment="${c.attachments[0].id}" /></p>`);
  });

  it("refuses what is not a picture, and a picture that did not arrive", async () => {
    const notOne = await posted(`<p><img data-inline="0"></p>`, [picture(new TextEncoder().encode("<svg onload='x()'></svg>"), "drawing.png")]);
    expect(notOne.taken).toEqual({ error: expect.stringContaining("not a PNG, JPEG, GIF or WebP picture") });
    const missing = await posted(`<p><img data-inline="2"></p>`, [picture()]);
    expect(missing.taken).toEqual({ error: expect.stringContaining("did not arrive") });
    const none = await posted(`<p>No picture</p>`, [picture()]);
    expect(none.taken).toEqual({ pictures: [] });
  });

  it("cannot point at a file of another comment", async () => {
    const r = await request("Not mine");
    const first = await posted(`<p><img data-inline="0"></p>`, [picture()]);
    if ("error" in first.taken) throw new Error(first.taken.error);
    const other = await comment((await addComment(r.id, { kind: "NOTE", body: first.body, bodyHtml: first.bodyHtml, isPublic: false }, author, [], first.taken.pictures)).id);
    const theirs = other.attachments[0].id;

    const p = await posted(`<p>Look <img data-attachment="${theirs}" src="/attachments/${theirs}?inline=1"></p>`);
    expect(p.body).toBe("Look [picture]");
    if ("error" in p.taken) throw new Error(p.taken.error);
    const made = await addComment(r.id, { kind: "REPLY", body: p.body, bodyHtml: p.bodyHtml }, author, [], p.taken.pictures);
    const c = await comment(made.id);
    expect(c.attachments).toEqual([]);
    expect(c.bodyHtml).toBe("<p>Look </p>");
    expect(c.body).toBe("Look");
  });
});

describe("a note's pictures on its Edit", () => {
  async function noteWithPicture(subject: string) {
    const r = await request(subject);
    const p = await posted(`<p>Before <img data-inline="0"></p>`, [picture()]);
    if ("error" in p.taken) throw new Error(p.taken.error);
    const made = await addComment(r.id, { kind: "NOTE", body: p.body, bodyHtml: p.bodyHtml, isPublic: false }, author, [], p.taken.pictures);
    return comment(made.id);
  }

  it("keeps its own picture, and takes a new one", async () => {
    const note = await noteWithPicture("Edit keeps");
    const own = note.attachments[0].id;
    const p = await posted(`<p>After <img data-attachment="${own}" src="/attachments/${own}?inline=1"> and <img data-inline="0" src="blob:x"></p>`, [picture()]);
    if ("error" in p.taken) throw new Error(p.taken.error);
    expect(await editNote(me(), note.id, { body: p.body, bodyHtml: p.bodyHtml, pictures: p.taken.pictures })).toMatchObject({ ok: true });
    const c = await comment(note.id);
    expect(c.attachments).toHaveLength(2);
    const added = c.attachments.find((a) => a.id !== own)!;
    expect(added.id).toBe(p.taken.pictures[0].id);
    expect(c.bodyHtml).toBe(`<p>After <img data-attachment="${own}" /> and <img data-attachment="${added.id}" /></p>`);
    expect(c.body).toBe("After [picture] and [picture]");
  });

  it("drops the picture from the text when its file is taken off", async () => {
    const note = await noteWithPicture("Edit removes");
    const own = note.attachments[0];
    const p = await posted(`<p>Before <img data-attachment="${own.id}"></p>`);
    if ("error" in p.taken) throw new Error(p.taken.error);
    expect(await editNote(me(), note.id, { body: p.body, bodyHtml: p.bodyHtml, removals: [own.id], pictures: p.taken.pictures })).toMatchObject({ ok: true });
    const c = await comment(note.id);
    expect(c.attachments).toEqual([]);
    expect(c.bodyHtml).toBe("<p>Before </p>");
    expect(c.body).toBe("Before");
    expect(existsSync(storagePath(own.storageKey))).toBe(false);
  });
});