// Phase 316: a request's own files can be removed by a technician who may edit the request, as a
// problem's, change's, release's and project's can since Phase 179. The file is found by its id; a
// conversation's file, another record's, or one on a request out of the person's edit reach stays.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { removeRequestFile, requestFileOwner } from "@/lib/requests/files";
import { createRequest, type Actor } from "@/lib/requests/service";
import { saveFiles, storagePath } from "@/lib/storage";

const MARK = "@p316.int.test";
const P = "INTP316 ";
let actor: Actor;
let requesterId = "";
let techId = "";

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
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P316 Requester" } })).id;
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P316 Tech", userType: "TECHNICIAN" } });
  techId = t.id;
  actor = { id: t.id, name: t.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const person = (id: string, grants: [string, "ALL" | "OWN"][], userType = "TECHNICIAN") => ({
  id,
  userType,
  groupIds: [],
  siteIds: [],
  grants: grants.map(([action, scope]) => ({ module: "requests", action, scope })) as Grant[],
});
const editor = () => person(techId, [["view", "ALL"], ["edit", "ALL"]]);

/** A request with one of its own files, stored on disk. */
async function withFile(subject: string, data: Record<string, unknown> = {}) {
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, actor, { source: "console" });
  const [stored] = await saveFiles([new File(["hello"], "screen.txt", { type: "text/plain" })]);
  const a = await db.attachment.create({ data: { ...stored, requestId: r.id, uploadedById: techId, ...data } });
  return { r, a };
}
const history = (requestId: string) => db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId, action: "attachment.removed" }, select: { changes: true, actorId: true } });

describe("removing a request's files", () => {
  it("lets a technician who may edit the request remove its own file, recording it", async () => {
    const { r, a } = await withFile("Printer");
    expect(existsSync(storagePath(a.storageKey))).toBe(true);
    expect(await removeRequestFile(editor(), a.id)).toEqual({ ok: true, number: r.number });
    expect(await db.attachment.findUnique({ where: { id: a.id } })).toBeNull();
    expect(existsSync(storagePath(a.storageKey))).toBe(false);
    expect(await history(r.id)).toEqual([{ changes: { files: ["screen.txt"] }, actorId: techId }]);
    // A second time (another tab) finds nothing to remove.
    expect(await removeRequestFile(editor(), a.id)).toEqual({ error: "You cannot remove this file." });
    expect(await history(r.id)).toHaveLength(1);
  });

  it("refuses someone who may only view the request, a requester, and an edit scope that does not reach it", async () => {
    const { r, a } = await withFile("Laptop");
    const refused = { error: "You cannot remove this file." };
    expect(await removeRequestFile(person(techId, [["view", "ALL"]]), a.id)).toEqual(refused);
    expect(await removeRequestFile(person(requesterId, [["view", "ALL"], ["edit", "ALL"]], "REQUESTER"), a.id)).toEqual(refused);
    // Their own requests only: this one is neither theirs nor assigned to them.
    const other = await db.user.create({ data: { email: `own${MARK}`, name: "P316 Own", userType: "TECHNICIAN" } });
    expect(await removeRequestFile(person(other.id, [["view", "OWN"], ["edit", "OWN"]]), a.id)).toEqual(refused);
    // An archived request is read-only.
    await db.request.update({ where: { id: r.id }, data: { archivedAt: new Date() } });
    expect(await removeRequestFile(editor(), a.id)).toEqual(refused);
    expect(await db.attachment.findUnique({ where: { id: a.id } })).not.toBeNull();
    expect(await history(r.id)).toHaveLength(0);
  });

  it("leaves a conversation's file, a file shared with another record, and an unknown id", async () => {
    const { r } = await withFile("Mail");
    const comment = await db.requestComment.create({ data: { requestId: r.id, kind: "NOTE", body: "See the file", authorId: techId } });
    const [stored] = await saveFiles([new File(["note"], "note.txt", { type: "text/plain" })]);
    const inNote = await db.attachment.create({ data: { ...stored, requestId: r.id, commentId: comment.id, uploadedById: techId } });
    const refused = { error: "You cannot remove this file." };
    expect(await removeRequestFile(editor(), inNote.id)).toEqual(refused);
    expect(await removeRequestFile(editor(), "no-such-file")).toEqual(refused);
    expect(await db.attachment.findUnique({ where: { id: inNote.id } })).not.toBeNull();
  });
});

describe("a request file's owner", () => {
  it("is the request only for its own files", () => {
    const base = { requestId: "r1", commentId: null, solutionId: null };
    expect(requestFileOwner(base)).toBe("r1");
    expect(requestFileOwner({ ...base, commentId: "c1" })).toBeNull();
    expect(requestFileOwner({ ...base, solutionId: "s1" })).toBeNull();
    expect(requestFileOwner({ ...base, problemId: "p1" })).toBeNull();
    expect(requestFileOwner({ ...base, requestId: null, requestTaskId: "t1" })).toBeNull();
  });
});
