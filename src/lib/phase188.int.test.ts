// Phase 188: files on request tasks and on problem, change and release tasks, as Phase 181 gave
// project tasks theirs: reached as the task's page is (seeing the record, editing it), never by
// requesters, each file one task's only, the history on the task's page, and the stored files going
// with a deleted task.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createProblem } from "@/lib/problems/service";
import { attachmentOwner, attachToRecord, recordAttachmentAccess, recordAttachments, recordPath, removeRecordAttachment } from "@/lib/record-attachments";
import { deleteTask as deleteRequestTask, saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";
import { removeFiles, storagePath } from "@/lib/storage";
import { deleteTaskFromPage } from "@/lib/tasks/operations";
import { addTask, deleteTask as deleteWorkTask } from "@/lib/work/items";

const MARK = "@p188.int.test";
const P = "INTP188 ";
type Person = { id: string; name: string; email: string };
const people = {} as Record<"tech" | "reader" | "outsider" | "requester", Person>;
const ids = {} as Record<"request" | "problem" | "toner" | "tray" | "rootCause" | "workaround", string>;

const grants = (modules: string[], actions: string[]): Grant[] => modules.flatMap((module) => actions.map((action) => ({ module, action, scope: "ALL" as const })));
const as = (p: Person, g: Grant[], userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN"): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType, siteId: null, siteIds: [], groupIds: [], grants: g });
const tech = () => as(people.tech, grants(["requests", "problems"], ["view", "edit", "create", "delete"]));
const reader = () => as(people.reader, grants(["requests", "problems"], ["view"]));
const outsider = () => as(people.outsider, []);
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const file = (name: string) => new File(["hello"], name, { type: "text/plain" });

async function cleanup() {
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp188" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp188" } } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const recordIds = [...reqs, ...problems].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: recordIds } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: recordIds } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["tech", "reader", "outsider", "requester"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P188 ${n}`, userType: n === "requester" ? "REQUESTER" : "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, email: u.email };
  }
  const actor = actorOf(people.tech);
  ids.request = (await createRequest({ kind: "INCIDENT", subject: `${P}Printer jam`, requesterId: people.requester.id }, actor, { source: "console" })).id;
  ids.toner = (await saveRequestTask(ids.request, null, { title: `${P}Order toner` }, actor)).id;
  ids.tray = (await saveRequestTask(ids.request, null, { title: `${P}Clear the tray` }, actor)).id;
  ids.problem = (await createProblem({ title: `${P}Printers jam weekly` }, actor)).id;
  ids.rootCause = (await addTask({ kind: "problem", id: ids.problem }, { title: `${P}Find the root cause` }, actor)).id;
  ids.workaround = (await addTask({ kind: "problem", id: ids.problem }, { title: `${P}Write a workaround` }, actor)).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("whose file it is", () => {
  const none = { requestId: null, commentId: null, solutionId: null, problemId: null, changeId: null, releaseId: null, projectId: null, milestoneId: null, projectTaskId: null, requestTaskId: null, workTaskId: null };
  it("is one request task's or one work task's, never its record's as well", () => {
    expect(attachmentOwner({ ...none, requestTaskId: "t1" })).toEqual({ kind: "requestTask", id: "t1" });
    expect(attachmentOwner({ ...none, workTaskId: "w1" })).toEqual({ kind: "workTask", id: "w1" });
    // Two owners, or a request's own file column set too: nobody's.
    expect(attachmentOwner({ ...none, requestTaskId: "t1", requestId: "r1" })).toBeNull();
    expect(attachmentOwner({ ...none, workTaskId: "w1", problemId: "p1" })).toBeNull();
    expect(attachmentOwner({ ...none, workTaskId: "w1", requestTaskId: "t1" })).toBeNull();
  });
});

describe("files on a request task and on a problem's task", () => {
  it("are attached on their own, with the history on the task's page", async () => {
    expect(await attachToRecord(tech(), "requestTask", ids.toner, [file("intp188-toner-quote.txt")])).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(tech(), "requestTask", ids.tray, [file("intp188-tray-photo.txt")])).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(tech(), "workTask", ids.rootCause, [file("intp188-logs.txt")])).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(tech(), "workTask", ids.workaround, [file("intp188-steps.txt")])).toEqual({ ok: true, count: 1 });
    expect((await recordAttachments("requestTask", ids.toner)).map((f) => f.fileName)).toEqual(["intp188-toner-quote.txt"]);
    expect((await recordAttachments("workTask", ids.rootCause)).map((f) => f.fileName)).toEqual(["intp188-logs.txt"]);
    // The record's own panels show none of them.
    expect(await db.attachment.count({ where: { requestId: ids.request } })).toBe(0);
    expect(await recordAttachments("problem", ids.problem)).toEqual([]);
    expect(await db.auditLog.count({ where: { entityType: "Task", entityId: ids.toner, action: "attachment.added" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityType: "Task", entityId: ids.rootCause, action: "attachment.added" } })).toBe(1);
    expect(await recordPath("requestTask", ids.toner)).toBe(`/tasks/request/${ids.toner}`);
    expect(await recordPath("workTask", ids.rootCause)).toBe(`/tasks/work/${ids.rootCause}`);
  });

  it("are reached as the task's page is: seeing the record to download, editing it to change files", async () => {
    expect(await recordAttachmentAccess(tech(), { kind: "requestTask", id: ids.toner })).toBe("edit");
    expect(await recordAttachmentAccess(tech(), { kind: "workTask", id: ids.rootCause })).toBe("edit");
    expect(await recordAttachmentAccess(reader(), { kind: "requestTask", id: ids.toner })).toBe("view");
    expect(await recordAttachmentAccess(reader(), { kind: "workTask", id: ids.rootCause })).toBe("view");
    expect(await attachToRecord(reader(), "requestTask", ids.toner, [file("intp188-x.txt")])).toEqual({ error: "You cannot attach files to this record." });
    expect(await attachToRecord(reader(), "workTask", ids.rootCause, [file("intp188-x.txt")])).toEqual({ error: "You cannot attach files to this record." });
    expect(await recordAttachmentAccess(outsider(), { kind: "requestTask", id: ids.toner })).toBeNull();
    expect(await recordAttachmentAccess(outsider(), { kind: "workTask", id: ids.rootCause })).toBeNull();
    // The request's own requester never gets a task's file, whatever their grants.
    expect(await recordAttachmentAccess(as(people.requester, grants(["requests"], ["view", "edit"]), "REQUESTER"), { kind: "requestTask", id: ids.toner })).toBeNull();
    // A task that is gone, or a request task taken for a work task: nothing.
    expect(await recordAttachmentAccess(tech(), { kind: "requestTask", id: "no-such-task" })).toBeNull();
    expect(await recordAttachmentAccess(tech(), { kind: "workTask", id: ids.toner })).toBeNull();
  });

  it("are removed only by people who may edit the task", async () => {
    const [quote] = await recordAttachments("requestTask", ids.toner);
    expect(await removeRecordAttachment(reader(), quote.id)).toEqual({ error: "You cannot remove this file." });
    const row = await db.attachment.findUniqueOrThrow({ where: { id: quote.id } });
    expect(await removeRecordAttachment(tech(), quote.id)).toEqual({ ok: true, kind: "requestTask", id: ids.toner });
    expect(existsSync(storagePath(row.storageKey))).toBe(false);
    expect(await db.auditLog.count({ where: { entityType: "Task", entityId: ids.toner, action: "attachment.removed", actorId: people.tech.id } })).toBe(1);
  });

  it("are still taken by a closed task (a file is not one of its fields)", async () => {
    await db.requestTask.update({ where: { id: ids.toner }, data: { status: "COMPLETED" } });
    expect(await attachToRecord(tech(), "requestTask", ids.toner, [file("intp188-delivery-note.txt")])).toEqual({ ok: true, count: 1 });
  });

  it("go with a deleted task, stored files included, by every way a task is deleted", async () => {
    const trayFile = await db.attachment.findFirstOrThrow({ where: { requestTaskId: ids.tray } });
    await deleteRequestTask(ids.request, ids.tray, actorOf(people.tech));
    expect(await db.attachment.count({ where: { id: trayFile.id } })).toBe(0);
    expect(existsSync(storagePath(trayFile.storageKey))).toBe(false);

    const stepsFile = await db.attachment.findFirstOrThrow({ where: { workTaskId: ids.workaround } });
    await deleteWorkTask({ kind: "problem", id: ids.problem }, ids.workaround, actorOf(people.tech));
    expect(await db.attachment.count({ where: { id: stepsFile.id } })).toBe(0);
    expect(existsSync(storagePath(stepsFile.storageKey))).toBe(false);

    // From the task's own page too.
    const logsFile = await db.attachment.findFirstOrThrow({ where: { workTaskId: ids.rootCause } });
    expect(await deleteTaskFromPage(tech(), "work", ids.rootCause)).toMatch(/^\/problems\/\d+/);
    expect(existsSync(storagePath(logsFile.storageKey))).toBe(false);
    // The other tasks keep theirs.
    expect((await recordAttachments("requestTask", ids.toner)).length).toBe(1);
  });
});
