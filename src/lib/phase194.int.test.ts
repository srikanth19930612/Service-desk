// Phase 194: files on a record's new and edit forms. The form's files are checked before anything
// is saved (who may, which files may be ticked, the limits and the cap with the ticked ones gone);
// then the save writes them, attaches them once the record is in and removes the ticked ones, with
// the history, and nothing is left behind when the save fails.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createProblem, updateProblem } from "@/lib/problems/service";
import { attachToRecord, checkFormFiles, filesByRecord, recordAttachments, saveWithFormFiles } from "@/lib/record-attachments";
import { createRequest } from "@/lib/requests/service";
import { saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { removeFiles, storagePath, storageRoot } from "@/lib/storage";
import { addTask } from "@/lib/work/items";

const MARK = "@p194.int.test";
const P = "INTP194 ";
type Person = { id: string; name: string; email: string };
const people = {} as Record<"tech" | "reader" | "creator" | "requester", Person>;
const ids = {} as Record<"printers" | "network" | "full" | "request", string>;

const grants = (modules: string[], actions: string[]): Grant[] => modules.flatMap((module) => actions.map((action) => ({ module, action, scope: "ALL" as const })));
const as = (p: Person, g: Grant[], userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => ({ id: p.id, email: p.email, name: p.name, userType, siteId: null, siteIds: [], groupIds: [], grants: g });
const tech = () => as(people.tech, grants(["problems", "changes", "requests"], ["view", "edit", "create", "delete"]));
const reader = () => as(people.reader, grants(["problems", "changes"], ["view"]));
const actorOf = (p: Person): ChangeActor => ({ id: p.id, name: p.name, type: "user" });
const file = (name: string, text = "hello") => new File([text], name, { type: "text/plain" });
const names = async (kind: Parameters<typeof recordAttachments>[0], id: string) => (await recordAttachments(kind, id)).map((f) => f.fileName).sort();

/** The stored files whose content is `text`: a save that failed must leave none behind. */
function storedWith(text: string) {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && readFileSync(full).toString() === text) out.push(full);
    }
  };
  const now = new Date();
  walk(path.join(storageRoot(), String(now.getUTCFullYear()), String(now.getUTCMonth() + 1).padStart(2, "0")));
  return out;
}

async function cleanup() {
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp194" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp194" } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const recordIds = [...problems, ...changes, ...reqs].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: recordIds } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: recordIds } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["tech", "reader", "creator", "requester"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P194 ${n}`, userType: n === "requester" ? "REQUESTER" : "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, email: u.email };
  }
  const actor = actorOf(people.tech);
  ids.printers = (await createProblem({ title: `${P}Printers jam` }, actor)).id;
  ids.network = (await createProblem({ title: `${P}Network drops` }, actor)).id;
  ids.full = (await createProblem({ title: `${P}Forty-nine files` }, actor)).id;
  ids.request = (await createRequest({ kind: "INCIDENT", subject: `${P}Printer jam`, requesterId: people.requester.id }, actor, { source: "console" })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a new record's form", () => {
  it("attaches its creator's files once the record is in, with the history", async () => {
    const files = [file("intp194-plan.txt"), file("intp194-photo.txt")];
    expect(await checkFormFiles(tech(), "problem", null, files, [])).toBeNull();
    const created = await saveWithFormFiles(tech(), "problem", files, [], () => createProblem({ title: `${P}Toner smears` }, actorOf(people.tech)), (p) => p.id);
    expect(await names("problem", created.id)).toEqual(["intp194-photo.txt", "intp194-plan.txt"]);
    const rows = await db.attachment.findMany({ where: { problemId: created.id }, select: { uploadedById: true, storageKey: true } });
    expect(rows.every((r) => r.uploadedById === people.tech.id && existsSync(storagePath(r.storageKey)))).toBe(true);
    const added = await db.auditLog.findMany({ where: { entityType: "Problem", entityId: created.id, action: "attachment.added" }, select: { changes: true } });
    expect(added).toHaveLength(1);
    expect(added[0].changes).toEqual({ detail: "intp194-plan.txt, intp194-photo.txt" });
  });

  it("takes the files of someone who may create the record but not edit it (a change at its first stage)", async () => {
    const creator = as(people.creator, grants(["changes"], ["view", "create"]));
    const f = [file("intp194-rollback.txt")];
    expect(await checkFormFiles(creator, "change", null, f, [])).toBeNull();
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await saveWithFormFiles(creator, "change", f, [], () => createChange({ title: `${P}New switch`, workflowId: standard }, actorOf(people.creator), { canChooseWorkflow: true }), (r) => r.change.id);
    expect(await names("change", change.id)).toEqual(["intp194-rollback.txt"]);
    // Once it exists, its files are its editors' to change, as on its page.
    expect(await checkFormFiles(creator, "change", change.id, [file("intp194-more.txt")], [])).toBe("You cannot change the files of this record.");
  });

  it("never takes a requester's files, and nothing can be ticked on a record that does not exist yet", async () => {
    const requester = as(people.requester, grants(["problems"], ["view", "create", "edit"]), "REQUESTER");
    expect(await checkFormFiles(requester, "problem", null, [file("intp194-x.txt")], [])).toBe("You cannot change the files of this record.");
    const [any] = await db.attachment.findMany({ where: { fileName: { startsWith: "intp194" } }, take: 1, select: { id: true } });
    expect(await checkFormFiles(tech(), "problem", null, [], [any.id])).toBe("That file is not one of this record's.");
  });
});

describe("an existing record's form", () => {
  it("adds and removes files in one save, each with its history, the removed file gone from disk", async () => {
    expect(await attachToRecord(tech(), "problem", ids.printers, [file("intp194-old-log.txt")])).toEqual({ ok: true, count: 1 });
    const [old] = await recordAttachments("problem", ids.printers);
    const oldRow = await db.attachment.findUniqueOrThrow({ where: { id: old.id } });
    const adding = [file("intp194-new-log.txt")];
    expect(await checkFormFiles(tech(), "problem", ids.printers, adding, [old.id])).toBeNull();
    await saveWithFormFiles(tech(), "problem", adding, [old.id], () => updateProblem(ids.printers, { title: `${P}Printers jam daily` }, actorOf(people.tech)), (p) => p.id);
    expect(await names("problem", ids.printers)).toEqual(["intp194-new-log.txt"]);
    expect(existsSync(storagePath(oldRow.storageKey))).toBe(false);
    const history = await db.auditLog.findMany({ where: { entityType: "Problem", entityId: ids.printers, action: { in: ["attachment.added", "attachment.removed"] } }, orderBy: { createdAt: "asc" }, select: { action: true, changes: true } });
    expect(history.slice(-2)).toEqual([
      { action: "attachment.added", changes: { detail: "intp194-new-log.txt" } },
      { action: "attachment.removed", changes: { detail: "intp194-old-log.txt" } },
    ]);
  });

  it("is just the save when no file is picked or ticked: no file history", async () => {
    const before = await db.auditLog.count({ where: { entityId: ids.printers, action: { startsWith: "attachment." } } });
    expect(await checkFormFiles(reader(), "problem", ids.printers, [], [])).toBeNull();
    await saveWithFormFiles(tech(), "problem", [], [], () => updateProblem(ids.printers, { title: `${P}Printers jam weekly` }, actorOf(people.tech)), (p) => p.id);
    expect(await db.auditLog.count({ where: { entityId: ids.printers, action: { startsWith: "attachment." } } })).toBe(before);
    expect(await names("problem", ids.printers)).toEqual(["intp194-new-log.txt"]);
  });

  it("is refused before the save: no edit right, another record's file or an unknown one ticked, a refused file", async () => {
    expect(await checkFormFiles(reader(), "problem", ids.printers, [file("intp194-x.txt")], [])).toBe("You cannot change the files of this record.");
    const [mine] = await recordAttachments("problem", ids.printers);
    expect(await checkFormFiles(reader(), "problem", ids.printers, [], [mine.id])).toBe("You cannot change the files of this record.");
    expect(await attachToRecord(tech(), "problem", ids.network, [file("intp194-trace.txt")])).toEqual({ ok: true, count: 1 });
    const [theirs] = await recordAttachments("problem", ids.network);
    expect(await checkFormFiles(tech(), "problem", ids.printers, [], [theirs.id])).toBe("That file is not one of this record's.");
    expect(await checkFormFiles(tech(), "problem", ids.printers, [], [mine.id, "no-such-file"])).toBe("That file is not one of this record's.");
    expect(await checkFormFiles(tech(), "problem", ids.printers, [file("intp194-setup.exe")], [])).toBe("intp194-setup.exe: this file type is not allowed.");
    expect(await checkFormFiles(tech(), "problem", ids.printers, Array.from({ length: 11 }, (_, i) => file(`intp194-${i}.txt`)), [])).toBe("Attach at most 10 files.");
    // The other problem's file was not touched by any of it.
    expect(await names("problem", ids.network)).toEqual(["intp194-trace.txt"]);
  });

  it("keeps at most 50 files, counting those ticked to remove as gone", async () => {
    await db.attachment.createMany({
      data: Array.from({ length: 49 }, (_, i) => ({ fileName: `intp194-filler-${i}.txt`, storageKey: `intp194-none/${i}`, mimeType: "text/plain", size: 5, problemId: ids.full })),
    });
    const two = [file("intp194-a.txt"), file("intp194-b.txt")];
    expect(await checkFormFiles(tech(), "problem", ids.full, two, [])).toBe("A record keeps at most 50 files; this one would have 51.");
    const [filler] = await db.attachment.findMany({ where: { problemId: ids.full }, take: 1, select: { id: true } });
    expect(await checkFormFiles(tech(), "problem", ids.full, two, [filler.id])).toBeNull();
    expect(await checkFormFiles(tech(), "problem", ids.full, [...two, file("intp194-c.txt")], [filler.id])).toBe("A record keeps at most 50 files; this one would have 51.");
  });

  it("removes only files that are still the record's own, whatever is ticked", async () => {
    const [theirs] = await recordAttachments("problem", ids.network);
    await saveWithFormFiles(tech(), "problem", [], [theirs.id], () => updateProblem(ids.printers, { title: `${P}Printers jam monthly` }, actorOf(people.tech)), (p) => p.id);
    expect(await names("problem", ids.network)).toEqual(["intp194-trace.txt"]);
    expect(await db.auditLog.count({ where: { entityId: ids.printers, action: "attachment.removed" } })).toBe(1);
  });
});

describe("a save that fails", () => {
  it("leaves no file behind when the record is refused", async () => {
    const text = `intp194 refused ${Date.now()}`;
    await expect(saveWithFormFiles(tech(), "problem", [file("intp194-refused.txt", text)], [], async () => Promise.reject(new Error("refused")), (p: { id: string }) => p.id)).rejects.toThrow("refused");
    expect(storedWith(text)).toEqual([]);
    expect(await db.attachment.count({ where: { fileName: "intp194-refused.txt" } })).toBe(0);
  });

  it("leaves no file behind when the files cannot be attached after the save", async () => {
    const text = `intp194 orphan ${Date.now()}`;
    await expect(saveWithFormFiles(tech(), "problem", [file("intp194-orphan.txt", text)], [], async () => ({ id: "no-such-problem" }), (p) => p.id)).rejects.toThrow();
    expect(storedWith(text)).toEqual([]);
    expect(await db.attachment.count({ where: { fileName: "intp194-orphan.txt" } })).toBe(0);
  });
});

describe("task forms", () => {
  it("attach to a new request task or problem task, and a Tasks tab reads each task's files in one go", async () => {
    const actor = actorOf(people.tech);
    const toner = await saveWithFormFiles(tech(), "requestTask", [file("intp194-quote.txt")], [], () => saveRequestTask(ids.request, null, { title: `${P}Order toner` }, actor), (t) => t.id);
    const tray = await saveWithFormFiles(tech(), "requestTask", [file("intp194-tray-1.txt"), file("intp194-tray-2.txt")], [], () => saveRequestTask(ids.request, null, { title: `${P}Clear the tray` }, actor), (t) => t.id);
    const bare = await saveRequestTask(ids.request, null, { title: `${P}Call the vendor` }, actor);
    const rootCause = await saveWithFormFiles(tech(), "workTask", [file("intp194-logs.txt")], [], () => addTask({ kind: "problem", id: ids.printers }, { title: `${P}Find the root cause` }, actor), (t) => t.id);
    const byTask = await filesByRecord("requestTask", [toner.id, tray.id, bare.id]);
    expect(byTask.get(toner.id)?.map((f) => f.fileName)).toEqual(["intp194-quote.txt"]);
    expect(byTask.get(tray.id)?.map((f) => f.fileName).sort()).toEqual(["intp194-tray-1.txt", "intp194-tray-2.txt"]);
    expect(byTask.has(bare.id)).toBe(false);
    expect(await names("workTask", rootCause.id)).toEqual(["intp194-logs.txt"]);
    expect(await db.auditLog.count({ where: { entityType: "Task", entityId: toner.id, action: "attachment.added" } })).toBe(1);
    // Editing a task: its own file ticked away, another task's file left alone.
    const [quote] = await recordAttachments("requestTask", toner.id);
    const [trayFile] = await recordAttachments("requestTask", tray.id);
    expect(await checkFormFiles(tech(), "requestTask", toner.id, [], [trayFile.id])).toBe("That file is not one of this record's.");
    expect(await checkFormFiles(tech(), "requestTask", toner.id, [], [quote.id])).toBeNull();
    await saveWithFormFiles(tech(), "requestTask", [], [quote.id], () => saveRequestTask(ids.request, toner.id, { title: `${P}Order toner` }, actor), (t) => t.id);
    expect(await recordAttachments("requestTask", toner.id)).toEqual([]);
    expect(await filesByRecord("requestTask", [])).toEqual(new Map());
  });
});
