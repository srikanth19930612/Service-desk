// Phase 204: a change's stage and Planning file boxes, as the reference has them: files in a box kept
// out of the change's own Attachments with the history naming the box; only the change's known
// boxes, on stages of its workflow; each box as its stage allows (a role editing UAT but not
// Review); and the change's edit form never touching a box's files.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { attachToRecord, checkFormFiles, countRecordFiles, recordAttachments, removeRecordAttachment } from "@/lib/record-attachments";
import { removeFiles } from "@/lib/storage";

const MARK = "@p204.int.test";
const P = "INTP204 ";
const u = {} as Record<"tech" | "tester", { id: string; name: string; email: string }>;
const g = (scope: "ALL" | "OWN"): Grant[] => ["view", "edit", "create"].map((action) => ({ module: "changes", action, scope }));
const as = (n: "tech" | "tester", grants: Grant[]): CurrentUser => ({ id: u[n].id, email: u[n].email, name: u[n].name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants });
const tech = () => as("tech", g("ALL"));
const tester = () => as("tester", g("OWN"));
const actor = () => ({ id: u.tech.id, name: u.tech.name, type: "user" as const });
const file = (name: string) => new File(["x"], name, { type: "text/plain" });
const ids = {} as Record<"normal" | "standard", string>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp204" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp204" } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: changes.map((c) => c.id) } }, { actorId: { in: users.map((x) => x.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.stageRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((x) => x.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((x) => x.id) } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["tech", "tester"] as const) {
    const x = await db.user.create({ data: { email: `${n}${MARK}`, name: `P204 ${n}`, userType: "TECHNICIAN" } });
    u[n] = { id: x.id, name: x.name, email: x.email };
  }
  const workflow = async (name: string) => (await db.changeWorkflow.findUniqueOrThrow({ where: { name } })).id;
  ids.normal = (await createChange({ title: `${P}Rotate keys`, workflowId: await workflow("Normal change") }, actor(), { canChooseWorkflow: true })).change.id;
  ids.standard = (await createChange({ title: `${P}Restart a service`, workflowId: await workflow("Standard change") }, actor(), { canChooseWorkflow: true })).change.id;
  // A role that edits UAT only (and sees Review).
  const role = await db.stageRole.create({
    data: { module: "CHANGE", key: `role_intp204_${Date.now().toString(36)}`, name: `${P}Tester`, sortOrder: 9000, permissions: { submission: { view: true }, uat: { view: true, edit: true }, review: { view: true } } },
  });
  await db.changeRoleHolder.create({ data: { changeId: ids.normal, roleId: role.id, userId: u.tester.id } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a change's box", () => {
  it("keeps its files out of the change's own Attachments, with the history naming the box", async () => {
    expect(await attachToRecord(tech(), "change", ids.normal, [file("intp204-plans.txt")], "uat.testPlans")).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(tech(), "change", ids.normal, [file("intp204-impact.txt")], "planning.impactDetails")).toEqual({ ok: true, count: 1 });
    expect(await recordAttachments("change", ids.normal)).toEqual([]);
    expect((await recordAttachments("change", ids.normal, "uat.testPlans")).map((f) => f.fileName)).toEqual(["intp204-plans.txt"]);
    expect(await countRecordFiles("change", ids.normal)).toBe(2);
    const log = await db.auditLog.findMany({ where: { entityType: "Change", entityId: ids.normal, action: "attachment.added" }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => (l.changes as { detail: string }).detail)).toEqual(["UAT: Test plans: intp204-plans.txt", "Planning: Impact details: intp204-impact.txt"]);
  });

  it("takes files only in the change's own boxes, on stages of its workflow", async () => {
    expect(await attachToRecord(tech(), "change", ids.normal, [file("intp204-x.txt")], "testing.testCases")).toEqual({ error: "That box is not one of this record's." });
    expect(await attachToRecord(tech(), "change", ids.normal, [file("intp204-x.txt")], "cab.attachments")).toEqual({ error: "That box is not one of this record's." });
    // A Standard change has no Planning or UAT.
    expect(await attachToRecord(tech(), "change", ids.standard, [file("intp204-x.txt")], "uat.testPlans")).toEqual({ error: "You cannot attach files to this record." });
    expect(await attachToRecord(tech(), "change", ids.standard, [file("intp204-x.txt")], "planning.checklist")).toEqual({ error: "You cannot attach files to this record." });
    expect(await attachToRecord(tech(), "change", ids.standard, [file("intp204-close.txt")], "close.attachments")).toEqual({ ok: true, count: 1 });
  });

  it("is changed as its stage allows: a role editing UAT, but not Review", async () => {
    expect(await attachToRecord(tester(), "change", ids.normal, [file("intp204-issue.txt")], "uat.issues")).toEqual({ ok: true, count: 1 });
    expect(await attachToRecord(tester(), "change", ids.normal, [file("intp204-x.txt")], "review.attachments")).toEqual({ error: "You cannot attach files to this record." });
    expect(await attachToRecord(tech(), "change", ids.normal, [file("intp204-review.txt")], "review.attachments")).toEqual({ ok: true, count: 1 });
    const [review] = await recordAttachments("change", ids.normal, "review.attachments");
    expect(await removeRecordAttachment(tester(), review.id)).toEqual({ error: "You cannot remove this file." });
    const [issue] = await recordAttachments("change", ids.normal, "uat.issues");
    expect(await removeRecordAttachment(tester(), issue.id)).toEqual({ ok: true, kind: "change", id: ids.normal });
    const removed = await db.auditLog.findFirst({ where: { entityId: ids.normal, action: "attachment.removed" }, orderBy: { createdAt: "desc" } });
    expect((removed?.changes as { detail: string }).detail).toBe("UAT: Issues: intp204-issue.txt");
  });

  it("is never touched by the change's edit form", async () => {
    const [plans] = await recordAttachments("change", ids.normal, "uat.testPlans");
    expect(await checkFormFiles(tech(), "change", ids.normal, [], [plans.id])).toBe("That file is not one of this record's.");
  });
});
