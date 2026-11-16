// Phase 203: a release's stage and Planning file boxes, as the reference has them: files put in a
// box stay out of the release's own Attachments, with the history naming the box; only known boxes
// of releases; each box as its stage's rights allow (a role editing Testing but not Review); the
// 50-file cap over all boxes; the edit form never touching a box's files; and Copy release taking
// the ticked stages' boxes, each file keeping its box.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { copyReleaseParts, releaseCopySource, releaseOwnFiles, storeReleaseCopyFiles } from "@/lib/copy-records";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createProblem } from "@/lib/problems/service";
import { attachToRecord, checkFormFiles, countRecordFiles, recordAttachments, removeRecordAttachment } from "@/lib/record-attachments";
import { readCopyParts } from "@/lib/releases/copy-parts";
import { copyFileSelection } from "@/lib/releases/file-boxes";
import { createRelease, trashRelease } from "@/lib/releases/service";
import { removeFiles } from "@/lib/storage";

const MARK = "@p203.int.test";
const P = "INTP203 ";
const u = {} as Record<"tech" | "tester", { id: string; name: string; email: string }>;
const g = (scope: "ALL" | "OWN"): Grant[] => ["view", "edit", "create"].map((action) => ({ module: "releases", action, scope }));
const as = (n: "tech" | "tester", grants: Grant[]): CurrentUser => ({ id: u[n].id, email: u[n].email, name: u[n].name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const tech = () => as("tech", [...g("ALL"), { module: "problems", action: "edit", scope: "ALL" }, { module: "problems", action: "view", scope: "ALL" }]);
const tester = () => as("tester", g("OWN"));
const actor = () => ({ id: u.tech.id, name: u.tech.name, type: "user" as const });
const file = (name: string, text = "x") => new File([text], name, { type: "text/plain" });
let releaseId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp203" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files.filter((f) => !f.storageKey.startsWith("fake/")));
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp203" } } });
  const ids = [...releases, ...problems].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((x) => x.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  await db.stageRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((x) => x.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((x) => x.id) } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["tech", "tester"] as const) {
    const x = await db.user.create({ data: { email: `${n}${MARK}`, name: `P203 ${n}`, userType: "TECHNICIAN" } });
    u[n] = { id: x.id, name: x.name, email: x.email };
  }
  releaseId = (await createRelease({ title: `${P}Directory upgrade` }, actor())).id;
  // A role that edits Testing only (and sees Review).
  const role = await db.stageRole.create({
    data: { module: "RELEASE", key: `role_intp203_${Date.now().toString(36)}`, name: `${P}Tester`, sortOrder: 9000, permissions: { submission: { view: true }, testing: { view: true, edit: true }, review: { view: true } } },
  });
  await db.releaseRoleHolder.create({ data: { releaseId, roleId: role.id, userId: u.tester.id } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a box's files", () => {
  it("stay out of the release's own Attachments, with the history naming the box", async () => {
    expect(await attachToRecord(tech(), "release", releaseId, [file("intp203-cases.txt")], "testing.testCases")).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(tech(), "release", releaseId, [file("intp203-own.txt")])).toEqual({ ok: true, count: 1 });
    expect((await recordAttachments("release", releaseId)).map((f) => f.fileName)).toEqual(["intp203-own.txt"]);
    expect((await recordAttachments("release", releaseId, "testing.testCases")).map((f) => f.fileName)).toEqual(["intp203-cases.txt"]);
    expect(await recordAttachments("release", releaseId, "testing.issuesFound")).toEqual([]);
    expect(await countRecordFiles("release", releaseId)).toBe(2);
    const log = await db.auditLog.findMany({ where: { entityType: "Release", entityId: releaseId, action: "attachment.added" }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => (l.changes as { detail: string }).detail)).toEqual(["Testing: Test cases: intp203-cases.txt", "intp203-own.txt"]);
  });

  it("go only into a release's known boxes", async () => {
    expect(await attachToRecord(tech(), "release", releaseId, [file("intp203-x.txt")], "testing.junk")).toEqual({ error: "That box is not one of this record's." });
    expect(await attachToRecord(tech(), "release", releaseId, [file("intp203-x.txt")], "submission.attachments")).toEqual({ error: "That box is not one of this record's." });
    const problem = await createProblem({ title: `${P}Slow sign-in` }, actor());
    expect(await attachToRecord(tech(), "problem", problem.id, [file("intp203-x.txt")], "testing.testCases")).toEqual({ error: "That box is not one of this record's." });
  });

  it("are changed as the box's stage allows: a role editing Testing, but not Review", async () => {
    expect(await attachToRecord(tester(), "release", releaseId, [file("intp203-tester.txt")], "testing.issuesFound")).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(tester(), "release", releaseId, [file("intp203-tester.txt")], "review.attachments")).toEqual({ error: "You cannot attach files to this record." });
    // Their role does not edit the current stage (Submission), so not the release's own Attachments either.
    expect(await attachToRecord(tester(), "release", releaseId, [file("intp203-tester.txt")])).toEqual({ error: "You cannot attach files to this record." });
    expect(await attachToRecord(tech(), "release", releaseId, [file("intp203-review.txt")], "review.attachments")).toEqual({ ok: true, count: 1 });
    const [review] = await recordAttachments("release", releaseId, "review.attachments");
    expect(await removeRecordAttachment(tester(), review.id)).toEqual({ error: "You cannot remove this file." });
    const [mine] = await recordAttachments("release", releaseId, "testing.issuesFound");
    expect(await removeRecordAttachment(tester(), mine.id)).toEqual({ ok: true, kind: "release", id: releaseId });
    const removed = await db.auditLog.findFirst({ where: { entityId: releaseId, action: "attachment.removed" }, orderBy: { createdAt: "desc" } });
    expect((removed?.changes as { detail: string }).detail).toBe("Testing: Issues found: intp203-tester.txt");
  });

  it("are never touched by the release's edit form", async () => {
    const [cases] = await recordAttachments("release", releaseId, "testing.testCases");
    expect(await checkFormFiles(tech(), "release", releaseId, [], [cases.id])).toBe("That file is not one of this record's.");
  });
});

describe("the 50-file cap", () => {
  it("counts every box", async () => {
    const r = await createRelease({ title: `${P}Full release` }, actor());
    await db.attachment.createMany({
      data: Array.from({ length: 49 }, (_, i) => ({ releaseId: r.id, slot: i % 2 ? "testing.testCases" : null, fileName: `intp203-fill-${i}.txt`, mimeType: "text/plain", size: 1, storageKey: `fake/intp203-${r.id}-${i}` })),
    });
    expect(await attachToRecord(tech(), "release", r.id, [file("intp203-a.txt"), file("intp203-b.txt")], "uat.testPlans")).toEqual({ error: "A record keeps at most 50 files; this one has 49." });
  });
});

describe("a release in the trash", () => {
  it("takes no files in its boxes", async () => {
    const r = await createRelease({ title: `${P}Old release` }, actor());
    await trashRelease(r.id, actor());
    expect(await attachToRecord(tech(), "release", r.id, [file("intp203-x.txt")], "testing.testCases")).toEqual({ error: "You cannot attach files to this record." });
  });
});

describe("Copy release", () => {
  it("takes the release's own files and the ticked stages' boxes, each keeping its box", async () => {
    const source = await createRelease({ title: `${P}Mail upgrade` }, actor());
    await attachToRecord(tech(), "release", source.id, [file("intp203-src-own.txt", "Own")]);
    await attachToRecord(tech(), "release", source.id, [file("intp203-src-cases.txt", "Cases")], "testing.testCases");
    await attachToRecord(tech(), "release", source.id, [file("intp203-src-review.txt", "Review")], "review.attachments");
    const parts = readCopyParts(["attachments", "files:testing"]);
    const pick = copyFileSelection(parts);
    expect((await releaseOwnFiles(source.id, pick)).map((f) => f.fileName).sort()).toEqual(["intp203-src-cases.txt", "intp203-src-own.txt"]);
    expect(await releaseOwnFiles(source.id, { own: false, slots: [] })).toEqual([]);
    const stored = await storeReleaseCopyFiles(source.id, pick);
    const copy = await createRelease({ title: `${P}Mail upgrade (copy)` }, actor());
    await copyReleaseParts((await releaseCopySource(tech(), source.id))!, copy, parts, stored, actor());
    const rows = await db.attachment.findMany({ where: { releaseId: copy.id }, orderBy: { fileName: "asc" } });
    expect(rows.map((r) => [r.fileName, r.slot])).toEqual([
      ["intp203-src-cases.txt", "testing.testCases"],
      ["intp203-src-own.txt", null],
    ]);
  });
});
