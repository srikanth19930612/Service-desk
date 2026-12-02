// Phase 315: a change's or release's downtime keeps the CIs it covers that are no longer the record's
// (unlinked since) or are in the trash. Its form now offers them, marked, so a save posts them back;
// the old save refused them ("Pick CIs of this change.") and the old form left them out, dropping them.
// A release downtime also keeps a downtime type switched off since, as a change's has since Phase 295.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveChangeDowntime } from "@/lib/changes/downtimes";
import { createChange, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { saveReleaseDowntime } from "@/lib/releases/downtimes";
import { createRelease } from "@/lib/releases/service";

const MARK = "@p315.int.test";
const P = "INTP315 ";
let actor: ChangeActor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const ids = [...changes, ...releases, ...cis].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { contains: P } }] } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.downtimeType.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P315 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const window = { scheduledStart: new Date("2031-08-01T22:00:00Z"), scheduledEnd: new Date("2031-08-02T01:00:00Z") };
const later = new Date("2031-08-02T03:00:00Z");
const covered = async (downtimeId: string) => (await db.ciDowntimeCi.findMany({ where: { downtimeId }, select: { ciId: true } })).map((l) => l.ciId).sort();
const removedFrom = async (ciId: string) => db.auditLog.count({ where: { entityId: ciId, action: "ci.downtime_removed" } });

type Kind = "change" | "release";
/** A record (change or release) with three CIs linked, and a downtime over all three. */
async function setup(kind: Kind, name: string) {
  const type = await db.ciType.findFirstOrThrow();
  const [a, b, c] = await Promise.all(["A", "B", "C"].map((x) => db.ci.create({ data: { name: `${P}${name} ${x}`, ciTypeId: type.id } })));
  let recordId: string;
  if (kind === "change") {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    recordId = (await createChange({ title: `${P}${name}`, workflowId: standard }, actor, { canChooseWorkflow: true })).change.id;
    await db.changeCi.createMany({ data: [a, b, c].map((ci) => ({ changeId: recordId, ciId: ci.id })) });
  } else {
    recordId = (await createRelease({ title: `${P}${name}` }, actor)).id;
    await db.releaseCi.createMany({ data: [a, b, c].map((ci) => ({ releaseId: recordId, ciId: ci.id })) });
  }
  const save = (downtimeId: string | null, input: { ciIds: string[]; scheduledEnd?: Date; typeId?: string | null }) =>
    kind === "change"
      ? saveChangeDowntime(recordId, downtimeId, { description: `${P}${name}`, ...window, ...input }, actor)
      : saveReleaseDowntime(recordId, downtimeId, { description: `${P}${name}`, ...window, ...input }, actor);
  const d = await save(null, { ciIds: [a.id, b.id, c.id] });
  // B is then taken off the record, and C moved to the trash.
  if (kind === "change") await db.changeCi.deleteMany({ where: { changeId: recordId, ciId: b.id } });
  else await db.releaseCi.deleteMany({ where: { releaseId: recordId, ciId: b.id } });
  await db.ci.update({ where: { id: c.id }, data: { isDeleted: true } });
  return { recordId, d, a, b, c, save };
}

describe.each(["change", "release"] as const)("a %s downtime's CIs", (kind) => {
  it("keeps a CI no longer the record's and one in the trash when saved again", async () => {
    const { d, a, b, c, save } = await setup(kind, `${kind} kept`);
    // The form offers B and C (marked) and posts them back, chosen, with a new end.
    const saved = await save(d.id, { ciIds: [a.id, b.id, c.id], scheduledEnd: later });
    expect(saved.scheduledEnd).toEqual(later);
    expect(await covered(d.id)).toEqual([a.id, b.id, c.id].sort());
    expect(await removedFrom(b.id)).toBe(0);
    expect(await removedFrom(c.id)).toBe(0);
  });

  it("removes such a CI only when unticked, and recording it", async () => {
    const { d, a, b, c, save } = await setup(kind, `${kind} untick`);
    await save(d.id, { ciIds: [a.id, c.id] });
    expect(await covered(d.id)).toEqual([a.id, c.id].sort());
    expect(await removedFrom(b.id)).toBe(1);
    expect(await removedFrom(c.id)).toBe(0);
    // Once gone, it cannot be picked again: it is no longer the record's.
    const pick = kind === "change" ? "Pick CIs of this change." : "Pick CIs of this release.";
    await expect(save(d.id, { ciIds: [a.id, b.id, c.id] })).rejects.toMatchObject({ fieldErrors: { ciIds: [pick] } });
    // Nor can a new downtime pick a CI that is not the record's.
    await expect(save(null, { ciIds: [a.id, c.id] })).rejects.toMatchObject({ fieldErrors: { ciIds: [pick] } });
    expect(await covered(d.id)).toEqual([a.id, c.id].sort());
  });
});

describe("a release downtime's type", () => {
  it("stays when switched off since, while a new downtime cannot pick it", async () => {
    const { d, a, save } = await setup("release", "release type");
    const type = await db.downtimeType.create({ data: { name: `${P}Patching window`, isActive: true } });
    await save(d.id, { ciIds: [a.id], typeId: type.id });
    await db.downtimeType.update({ where: { id: type.id }, data: { isActive: false } });
    const saved = await save(d.id, { ciIds: [a.id], typeId: type.id, scheduledEnd: later });
    expect(saved.typeId).toBe(type.id);
    expect(saved.scheduledEnd).toEqual(later);
    await expect(save(null, { ciIds: [a.id], typeId: type.id })).rejects.toMatchObject({ fieldErrors: { typeId: ["Choose an active downtime type."] } });
  });
});
