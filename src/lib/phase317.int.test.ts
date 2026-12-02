// Phase 317: a solution's files on its Edit form: new files attached and the solution's own files
// ticked to remove, checked before the save and applied after it, each recorded in its history.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { MAX_RECORD_FILES } from "@/lib/form-files";
import { applySolutionFiles, checkSolutionFiles, isSolutionFile, solutionFiles } from "@/lib/solutions/files";
import { saveFiles, storagePath } from "@/lib/storage";

const MARK = "@p317.int.test";
const P = "INTP317 ";
let authorId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const sols = await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const ids = [...sols, ...reqs].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.solution.deleteMany({ where: { id: { in: sols.map((s) => s.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  authorId = (await db.user.create({ data: { email: `author${MARK}`, name: "P317 Author", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const file = (name: string, body = "hello", type = "text/plain") => new File([body], name, { type });

/** A solution with the files named, stored on disk. */
async function solutionWith(title: string, names: string[]) {
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
  const stored = names.length ? await saveFiles(names.map((n) => file(n))) : [];
  return db.solution.create({
    data: { number: Number(nextval), title: `${P}${title}`, content: "Restart the spooler.", authorId, attachments: { create: stored.map((f) => ({ ...f, uploadedById: authorId })) } },
    include: { attachments: { orderBy: { fileName: "asc" } } },
  });
}
const history = (solutionId: string) => db.auditLog.findMany({ where: { entityType: "Solution", entityId: solutionId }, orderBy: { createdAt: "asc" }, select: { action: true, changes: true } });

describe("a solution's files on its Edit form", () => {
  it("attach new files and remove the ticked ones, recording both", async () => {
    const s = await solutionWith("Printer", ["a.txt", "b.txt"]);
    const [a, b] = s.attachments;
    expect(await checkSolutionFiles(s.id, [file("c.txt")], [a.id])).toBeNull();
    const stored = await saveFiles([file("c.txt")]);
    await applySolutionFiles(authorId, s.id, stored, [a.id]);
    expect((await solutionFiles(s.id)).map((f) => f.fileName).sort()).toEqual(["b.txt", "c.txt"]);
    expect(existsSync(storagePath(a.storageKey))).toBe(false);
    expect(existsSync(storagePath(b.storageKey))).toBe(true);
    expect(await history(s.id)).toEqual([
      { action: "attachment.added", changes: { detail: "c.txt" } },
      { action: "attachment.removed", changes: { detail: "a.txt" } },
    ]);
  });

  it("refuse a ticked file that is not the solution's own, and record nothing", async () => {
    const s = await solutionWith("Mail", ["a.txt"]);
    const other = await solutionWith("Other", ["x.txt"]);
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const status = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
    const request = await db.request.create({ data: { number: Number(nextval), subject: `${P}Request`, requesterId: authorId, statusId: status.id } });
    const [rf] = await saveFiles([file("r.txt")]);
    const requestFile = await db.attachment.create({ data: { ...rf, requestId: request.id } });
    const message = "That file is not one of this solution's.";
    expect(await checkSolutionFiles(s.id, [], [other.attachments[0].id])).toBe(message);
    expect(await checkSolutionFiles(s.id, [], [requestFile.id])).toBe(message);
    expect(await checkSolutionFiles(s.id, [], ["no-such-file"])).toBe(message);
    // Applied anyway (a stale page), a stranger's file is left alone.
    await applySolutionFiles(authorId, s.id, [], [other.attachments[0].id, requestFile.id]);
    expect(await db.attachment.count({ where: { id: { in: [other.attachments[0].id, requestFile.id] } } })).toBe(2);
    expect(await history(s.id)).toEqual([]);
  });

  it("hold the usual limits and the per-record cap, counting the ticked files as gone", async () => {
    const s = await solutionWith("Cap", []);
    const many = await saveFiles(Array.from({ length: MAX_RECORD_FILES - 1 }, (_, i) => file(`f${i}.txt`)));
    await db.attachment.createMany({ data: many.map((f) => ({ ...f, solutionId: s.id })) });
    expect(await checkSolutionFiles(s.id, [file("one.txt")], [])).toBeNull();
    expect(await checkSolutionFiles(s.id, [file("one.txt"), file("two.txt")], [])).toBe(`A record keeps at most ${MAX_RECORD_FILES} files; this one would have ${MAX_RECORD_FILES + 1}.`);
    const first = (await solutionFiles(s.id))[0];
    expect(await checkSolutionFiles(s.id, [file("one.txt"), file("two.txt")], [first.id])).toBeNull();
    expect(await checkSolutionFiles(s.id, [file("setup.exe", "MZ", "application/octet-stream")], [])).not.toBeNull();
    expect(await checkSolutionFiles(s.id, [], [])).toBeNull();
  });

  it("know a solution's own file from one shared with another record", () => {
    expect(isSolutionFile({ solutionId: "s1" }, "s1")).toBe(true);
    expect(isSolutionFile({ solutionId: "s2" }, "s1")).toBe(false);
    expect(isSolutionFile({ solutionId: "s1", requestId: "r1" }, "s1")).toBe(false);
    expect(isSolutionFile({ solutionId: null }, "s1")).toBe(false);
  });
});
