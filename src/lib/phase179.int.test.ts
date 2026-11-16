// Phase 179: files on problems, changes, releases and projects: who may download, attach and
// remove them, the limits, the history, and a file never reachable through another record.
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createProblem } from "@/lib/problems/service";
import { saveProject, trashProject } from "@/lib/projects/service";
import { attachmentOwner, attachToRecord, MAX_RECORD_FILES, recordAttachmentAccess, recordAttachments, removeRecordAttachment, type AttachmentKind } from "@/lib/record-attachments";
import { createRelease } from "@/lib/releases/service";
import { removeFiles, storagePath } from "@/lib/storage";

const MARK = "@p179.int.test";
const P = "INTP179 ";
let tech: ChangeActor;
let techId = "";
let other = "";
const ids = {} as Record<AttachmentKind, string>;

async function cleanup() {
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp179" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp179" } } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.release.deleteMany({ where: { title: { startsWith: P } } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: problems.map((p) => p.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { title: { startsWith: P } } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const MODULES = ["problems", "changes", "releases", "projects"] as const;
const grants = (actions: string[], scope: "ALL" | "OWN" = "ALL"): Grant[] => MODULES.flatMap((module) => actions.map((action) => ({ module, action, scope })));
const person = (id: string, g: Grant[], userType = "TECHNICIAN") => ({ id, name: "P179", userType, grants: g, groupIds: [], siteIds: [] });
const editor = () => person(techId, grants(["view", "edit"]));
const viewer = () => person(other, grants(["view"]));
const file = (name: string, text = "hello") => new File([text], name, { type: "text/plain" });

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `tech${MARK}`, name: "P179 Tech", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `other${MARK}`, name: "P179 Other", userType: "TECHNICIAN" } });
  tech = { id: a.id, name: a.name, type: "user" };
  techId = a.id;
  other = b.id;
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  ids.problem = (await createProblem({ title: `${P}Slow disks` }, { id: techId, name: a.name, type: "user" })).id;
  ids.change = (await createChange({ title: `${P}New disks`, workflowId: standard }, tech, { canChooseWorkflow: true })).change.id;
  ids.release = (await createRelease({ title: `${P}Storage release` }, tech)).id;
  ids.project = (await saveProject(null, { title: `${P}Storage refresh` }, { id: techId, name: a.name, type: "user" })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("whose file it is", () => {
  const none = { requestId: null, commentId: null, solutionId: null, problemId: null, changeId: null, releaseId: null, projectId: null, milestoneId: null, projectTaskId: null, requestTaskId: null, workTaskId: null };
  it("is one record's, or a request's or solution's as before, or nobody's when unclear", () => {
    expect(attachmentOwner({ ...none, projectId: "p1" })).toEqual({ kind: "project", id: "p1" });
    expect(attachmentOwner({ ...none, requestId: "r1" })).toBe("other");
    expect(attachmentOwner({ ...none, solutionId: "s1" })).toBe("other");
    expect(attachmentOwner(none)).toBeNull();
    // Two owners: neither record's permission covers it.
    expect(attachmentOwner({ ...none, projectId: "p1", problemId: "x1" })).toBeNull();
    expect(attachmentOwner({ ...none, requestId: "r1", changeId: "c1" })).toBeNull();
  });
});

describe("files on the four kinds of record", () => {
  it("are attached by people who may edit the record, with the history", async () => {
    for (const kind of ["problem", "change", "release", "project"] as const) {
      expect(await attachToRecord(editor(), kind, ids[kind], [file(`intp179-${kind}.txt`)])).toEqual({ ok: true, count: 1 });
      const [f] = await recordAttachments(kind, ids[kind]);
      expect(f.fileName).toBe(`intp179-${kind}.txt`);
      expect(f.uploadedBy?.name).toBe("P179 Tech");
      expect(await db.auditLog.count({ where: { entityId: ids[kind], action: "attachment.added", actorId: techId } })).toBe(1);
    }
  });

  it("are downloaded by people who may see the record, and nobody else", async () => {
    for (const kind of ["problem", "change", "release", "project"] as const) {
      const owner = { kind, id: ids[kind] };
      expect(await recordAttachmentAccess(editor(), owner)).toBe("edit");
      expect(await recordAttachmentAccess(viewer(), owner)).toBe("view");
      // No grant on the module, or a requester even with grants: nothing.
      expect(await recordAttachmentAccess(person(other, []), owner)).toBeNull();
      expect(await recordAttachmentAccess(person(other, grants(["view", "edit"]), "REQUESTER"), owner)).toBeNull();
    }
  });

  it("keep the usual limits", async () => {
    expect(await attachToRecord(viewer(), "project", ids.project, [file("intp179-x.txt")])).toEqual({ error: "You cannot attach files to this record." });
    expect(await attachToRecord(editor(), "project", ids.project, [])).toEqual({ error: "Choose a file to attach." });
    expect(await attachToRecord(editor(), "project", ids.project, [file("intp179-run.exe")])).toEqual({ error: "intp179-run.exe: this file type is not allowed." });
    // At most MAX_RECORD_FILES on one record.
    await db.attachment.createMany({ data: Array.from({ length: MAX_RECORD_FILES - 1 }, (_, i) => ({ projectId: ids.project, fileName: `intp179-filler-${i}.txt`, mimeType: "text/plain", size: 1, storageKey: `intp179/none-${i}-${Date.now()}` })) });
    expect(await attachToRecord(editor(), "project", ids.project, [file("intp179-one-too-many.txt")])).toEqual({ error: `A record keeps at most ${MAX_RECORD_FILES} files; this one has ${MAX_RECORD_FILES}.` });
    await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp179-filler-" } } });
  });

  it("are removed by their id, only by people who may edit the record the file belongs to", async () => {
    const [f] = await recordAttachments("problem", ids.problem);
    const row = await db.attachment.findUniqueOrThrow({ where: { id: f.id } });
    expect(await removeRecordAttachment(viewer(), f.id)).toEqual({ error: "You cannot remove this file." });
    expect(await removeRecordAttachment(editor(), f.id)).toEqual({ ok: true, kind: "problem", id: ids.problem });
    expect(await db.attachment.count({ where: { id: f.id } })).toBe(0);
    expect(existsSync(storagePath(row.storageKey))).toBe(false);
    expect(await db.auditLog.count({ where: { entityId: ids.problem, action: "attachment.removed" } })).toBe(1);
    // A request's file is not removed here, whoever asks.
    const requestFile = await db.attachment.findFirst({ where: { requestId: { not: null } }, select: { id: true } });
    if (requestFile) expect(await removeRecordAttachment(editor(), requestFile.id)).toEqual({ error: "You cannot remove this file." });
    expect(await removeRecordAttachment(editor(), "no-such-file")).toEqual({ error: "You cannot remove this file." });
  });

  it("go out of reach with a trashed project", async () => {
    await trashProject(ids.project, { id: techId, name: "P179 Tech", type: "user" });
    expect(await recordAttachmentAccess(editor(), { kind: "project", id: ids.project })).toBeNull();
  });
});
