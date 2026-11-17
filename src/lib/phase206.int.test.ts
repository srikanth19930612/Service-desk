// Phase 206: who last updated each stage of a release or change, as the reference says under each
// stage's details: the newest change to its notes, its own schedule, its boxes' files or (Review) its
// Next review on; a stage nobody touched says nothing, and other stages' or the record's own edits
// do not count.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createChange, saveStageNote, updateChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { attachToRecord } from "@/lib/record-attachments";
import { createRelease, saveReleaseStageNote, saveReleaseStageSchedule, updateRelease } from "@/lib/releases/service";
import { EMPTY_SCHEDULE } from "@/lib/releases/stage-schedule";
import { stageUpdates } from "@/lib/stage-updates";
import { removeFiles } from "@/lib/storage";

const MARK = "@p206.int.test";
const P = "INTP206 ";
const u = {} as Record<"ann" | "bob", { id: string; name: string; email: string }>;
const actor = (n: "ann" | "bob") => ({ id: u[n].id, name: u[n].name, type: "user" as const });
const tech = (n: "ann" | "bob", module: string): CurrentUser => ({
  id: u[n].id,
  email: u[n].email,
  name: u[n].name,
  userType: "TECHNICIAN",
  siteId: null,
  siteIds: [],
  groupIds: [],
  grants: ["view", "edit"].map((action) => ({ module, action, scope: "ALL" as const })),
});
const file = (name: string) => new File(["x"], name, { type: "text/plain" });
const tick = () => new Promise((r) => setTimeout(r, 15));

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const files = await db.attachment.findMany({ where: { fileName: { startsWith: "intp206" } }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
  await removeFiles(files);
  await db.attachment.deleteMany({ where: { fileName: { startsWith: "intp206" } } });
  const ids = [...releases, ...changes].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((x) => x.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((x) => x.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((x) => x.id) } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["ann", "bob"] as const) {
    const x = await db.user.create({ data: { email: `${n}${MARK}`, name: `P206 ${n}`, userType: "TECHNICIAN" } });
    u[n] = { id: x.id, name: x.name, email: x.email };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const by = (ups: Record<string, { by: string }>) => Object.fromEntries(Object.entries(ups).map(([k, v]) => [k, v.by]));

describe("a release's stages", () => {
  it("say who last changed their notes, schedule, files or Next review on, and only theirs", async () => {
    const r = await createRelease({ title: `${P}Directory upgrade` }, actor("ann"));
    const stages = ["development", "testing", "uat", "review"];
    expect(await stageUpdates("release", r.id, stages)).toEqual({});
    await saveReleaseStageNote(r.id, "testing", "Regression suite first.", actor("ann"));
    await tick();
    await saveReleaseStageSchedule(r.id, "uat", { ...EMPTY_SCHEDULE, scheduledStart: new Date("2031-09-01T03:30:00Z") }, actor("bob"));
    await tick();
    // The release's own fields, and its own Attachments, are not a stage's.
    await updateRelease(r.id, { description: "Changed." }, actor("bob"));
    await attachToRecord(tech("bob", "releases"), "release", r.id, [file("intp206-own.txt")]);
    expect(by(await stageUpdates("release", r.id, stages))).toEqual({ testing: "P206 ann", uat: "P206 bob" });
    // A later file in Testing's box, and Review's Next review on.
    await tick();
    await attachToRecord(tech("bob", "releases"), "release", r.id, [file("intp206-cases.txt")], "testing.testCases");
    await updateRelease(r.id, { nextReviewAt: new Date("2032-01-15T05:30:00Z") }, actor("ann"));
    const ups = await stageUpdates("release", r.id, stages);
    expect(by(ups)).toEqual({ testing: "P206 bob", uat: "P206 bob", review: "P206 ann" });
    expect(ups.development).toBeUndefined();
  });
});

describe("a change's stages", () => {
  it("say the same, the Release stage's box apart from the change's own files", async () => {
    const workflowId = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } })).id;
    const { change } = await createChange({ title: `${P}Rotate keys`, workflowId }, actor("ann"), { canChooseWorkflow: true });
    await saveStageNote(change.id, "uat", "Users sign off on Friday.", actor("ann"));
    await attachToRecord(tech("bob", "changes"), "change", change.id, [file("intp206-issue.txt")], "release.issues");
    await updateChange(change.id, { nextReviewAt: new Date("2031-12-01T05:30:00Z") }, actor("bob"));
    expect(by(await stageUpdates("change", change.id, ["planning", "implementation", "uat", "release", "review"]))).toEqual({ uat: "P206 ann", release: "P206 bob", review: "P206 bob" });
  });
});
