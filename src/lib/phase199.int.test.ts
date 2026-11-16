// Phase 199: Copy release, as in the reference: the source (one the person may see, not in the
// trash), and the ticked parts copied onto the new release in one go: its template while active,
// the plans, the chosen stages' notes and tasks, its downtimes with their CIs, its own files stored
// again, and both histories; nothing else comes along.
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { copyReleaseParts, releaseCopySource, releaseOwnFiles, storeReleaseCopyFiles } from "@/lib/copy-records";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { attachToRecord } from "@/lib/record-attachments";
import { readCopyParts, RELEASE_COPY_KEYS } from "@/lib/releases/copy-parts";
import { createRelease, saveReleaseStageNote, trashRelease } from "@/lib/releases/service";
import { readStoredFile, removeFiles, storagePath } from "@/lib/storage";
import { addTask } from "@/lib/work/items";

const MARK = "@p199.int.test";
const P = "INTP199 ";
type Person = { id: string; name: string; email: string };
const people = {} as Record<"tech" | "owner" | "outsider", Person>;
const ids = {} as Record<"source" | "template" | "taskTemplate" | "ci" | "ciType", string>;
const g = (actions: string[]): Grant[] => actions.map((action) => ({ module: "releases", action, scope: "ALL" as const }));
const as = (p: Person, grants: Grant[]): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const tech = () => as(people.tech, g(["view", "edit", "create", "delete"]));
const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const file = (name: string, text: string) => new File([text], name, { type: "text/plain" });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp199" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp199" } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: releases.map((r) => r.id) } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: releases.map((r) => r.id) } } });
  await db.ciDowntime.deleteMany({ where: { description: { startsWith: P } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.releaseTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.ci.deleteMany({ where: { name: { startsWith: P } } });
  await db.ciType.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

/** A new release as the second step makes it (no template: the copy sets the source's). */
const newRelease = (title: string) => createRelease({ title: `${P}${title}` }, actorOf(people.tech));

beforeAll(async () => {
  await cleanup();
  for (const n of ["tech", "owner", "outsider"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P199 ${n}`, userType: "TECHNICIAN" } });
    people[n] = { id: u.id, name: u.name, email: u.email };
  }
  const actor = actorOf(people.tech);
  ids.template = (await db.releaseTemplate.create({ data: { name: `${P}Quarterly` } })).id;
  ids.taskTemplate = (await db.taskTemplate.create({ data: { name: `${P}Smoke test`, title: "Smoke test" } })).id;
  ids.ciType = (await db.ciType.create({ data: { name: `${P}Server` } })).id;
  ids.ci = (await db.ci.create({ data: { name: `${P}DB01`, ciTypeId: ids.ciType } })).id;
  const source = await createRelease({ title: `${P}Directory upgrade`, rolloutPlan: "Roll out in two waves.", backoutPlan: "Restore the snapshot." }, actor, { templateId: ids.template });
  ids.source = source.id;
  await saveReleaseStageNote(source.id, "development", "Build on the new image.", actor);
  await saveReleaseStageNote(source.id, "review", "Check the logs a week later.", actor);
  const owner = { kind: "release" as const, id: source.id };
  const later = new Date(Date.now() + 7 * 86_400_000);
  // A task of no stage (the submission's), a planning task with an owner, template and estimate, and a testing task, done.
  await addTask(owner, { title: `${P}Write the notes` }, actor);
  await addTask(owner, { title: `${P}Book the window`, stage: "planning", ownerId: people.owner.id, estimatedMinutes: 90, scheduledStart: later, scheduledEnd: later }, actor, { templateId: ids.taskTemplate });
  const done = await addTask(owner, { title: `${P}Run the tests`, stage: "testing" }, actor);
  await db.workTask.update({ where: { id: done.id }, data: { status: "COMPLETED", percentComplete: 100, completedAt: new Date() } });
  await db.ciDowntime.create({
    data: { description: `${P}Database maintenance`, scheduledStart: later, scheduledEnd: new Date(later.getTime() + 3_600_000), actualStart: later, startNoticeFor: later, releaseId: source.id, cis: { create: [{ ciId: ids.ci }] } },
  });
  expect(await attachToRecord(tech(), "release", source.id, [file("intp199-plan.txt", "The plan")])).toEqual({ ok: true, count: 1 });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the release a copy starts from", () => {
  it("is one the person may see, never one in the trash", async () => {
    expect((await releaseCopySource(tech(), ids.source))?.id).toBe(ids.source);
    expect(await releaseCopySource(as(people.outsider, []), ids.source)).toBeNull();
    expect(await releaseCopySource(tech(), "no-such-release")).toBeNull();
    const old = await newRelease("Old release");
    await trashRelease(old.id, actorOf(people.tech));
    expect(await releaseCopySource(tech(), old.id)).toBeNull();
  });
});

describe("copying every part", () => {
  it("brings the template, plans, stage notes, tasks, downtimes and files, with both histories", async () => {
    const source = (await releaseCopySource(tech(), ids.source))!;
    const files = await storeReleaseCopyFiles(source.id);
    const copy = await newRelease("Directory upgrade (copy)");
    await copyReleaseParts(source, copy, new Set(RELEASE_COPY_KEYS), files, actorOf(people.tech));
    const r = await db.release.findUniqueOrThrow({ where: { id: copy.id } });
    expect(r.templateId).toBe(ids.template);
    expect([r.rolloutPlan, r.backoutPlan]).toEqual(["Roll out in two waves.", "Restore the snapshot."]);
    expect(r.stageNotes).toEqual({ development: "Build on the new image.", review: "Check the logs a week later." });
    // Tasks: open, without dates, keeping their stage, owner, estimate and template.
    const tasks = await db.workTask.findMany({ where: { releaseId: copy.id }, orderBy: { sortOrder: "asc" } });
    expect(tasks.map((t) => [t.title.slice(P.length), t.stage, t.status])).toEqual([
      ["Write the notes", null, "OPEN"],
      ["Book the window", "planning", "OPEN"],
      ["Run the tests", "testing", "OPEN"],
    ]);
    expect(tasks[1].ownerId).toBe(people.owner.id);
    expect(tasks[1].estimatedMinutes).toBe(90);
    expect(tasks[1].templateId).toBe(ids.taskTemplate);
    expect(tasks.every((t) => !t.scheduledStart && !t.scheduledEnd && !t.completedAt && t.percentComplete === null)).toBe(true);
    // Downtimes: the scheduled times and CIs, not the actual time or the notices sent.
    const [downtime] = await db.ciDowntime.findMany({ where: { releaseId: copy.id }, include: { cis: true } });
    expect(downtime.description).toBe(`${P}Database maintenance`);
    expect(downtime.cis.map((c) => c.ciId)).toEqual([ids.ci]);
    expect(downtime.actualStart).toBeNull();
    expect(downtime.startNoticeFor).toBeNull();
    // Files: stored again, the same content under a new key.
    const [copied] = await db.attachment.findMany({ where: { releaseId: copy.id } });
    const [original] = await releaseOwnFiles(source.id);
    expect(copied.fileName).toBe("intp199-plan.txt");
    expect(copied.storageKey).not.toBe(original.storageKey);
    expect((await readStoredFile(copied.storageKey)).toString()).toBe("The plan");
    expect(await db.auditLog.count({ where: { entityType: "Release", entityId: copy.id, action: "release.copied_from" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityType: "Release", entityId: source.id, action: "release.copied" } })).toBe(1);
    // The source is untouched.
    expect(await db.workTask.count({ where: { releaseId: source.id } })).toBe(3);
  });
});

describe("copying some parts", () => {
  it("brings only what was ticked", async () => {
    const source = (await releaseCopySource(tech(), ids.source))!;
    const copy = await newRelease("Directory upgrade (testing only)");
    await copyReleaseParts(source, copy, readCopyParts(["tasks:testing", "notes:review", "junk"]), [], actorOf(people.tech));
    const r = await db.release.findUniqueOrThrow({ where: { id: copy.id } });
    expect([r.rolloutPlan, r.backoutPlan]).toEqual([null, null]);
    expect(r.stageNotes).toEqual({ review: "Check the logs a week later." });
    expect((await db.workTask.findMany({ where: { releaseId: copy.id } })).map((t) => t.title.slice(P.length))).toEqual(["Run the tests"]);
    expect(await db.ciDowntime.count({ where: { releaseId: copy.id } })).toBe(0);
    expect(await db.attachment.count({ where: { releaseId: copy.id } })).toBe(0);
  });

  it("leaves out a template switched off since, and a task template deleted since", async () => {
    await db.releaseTemplate.update({ where: { id: ids.template }, data: { isActive: false } });
    await db.taskTemplate.delete({ where: { id: ids.taskTemplate } });
    const source = (await releaseCopySource(tech(), ids.source))!;
    const copy = await newRelease("Directory upgrade (later)");
    await copyReleaseParts(source, copy, readCopyParts(["tasks:planning"]), [], actorOf(people.tech));
    expect((await db.release.findUniqueOrThrow({ where: { id: copy.id } })).templateId).toBeNull();
    expect((await db.workTask.findMany({ where: { releaseId: copy.id } })).map((t) => [t.title.slice(P.length), t.templateId])).toEqual([["Book the window", null]]);
  });
});

describe("a file missing from storage", () => {
  it("refuses the copy, naming it, and leaves no stored file behind", async () => {
    const extra = await attachToRecord(tech(), "release", ids.source, [file("intp199-gone.txt", "Gone soon")]);
    expect(extra).toEqual({ ok: true, count: 1 });
    const gone = await db.attachment.findFirstOrThrow({ where: { releaseId: ids.source, fileName: "intp199-gone.txt" } });
    await rm(storagePath(gone.storageKey), { force: true });
    const before = await db.attachment.count({ where: { fileName: { startsWith: "intp199" } } });
    await expect(storeReleaseCopyFiles(ids.source)).rejects.toThrow("The file intp199-gone.txt of the release being copied is missing from storage. Untick Attachments to copy the rest.");
    expect(await db.attachment.count({ where: { fileName: { startsWith: "intp199" } } })).toBe(before);
    // The other file's stored copy made before the missing one went again.
    const plan = (await releaseOwnFiles(ids.source)).find((f) => f.fileName === "intp199-plan.txt")!;
    expect(existsSync(storagePath(plan.storageKey))).toBe(true);
  });
});
