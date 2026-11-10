// Phase 132: a release's own downtimes (Planning > Downtime), kept with the CIs' and changed only
// from the release; and the rule that tells a change's owner when the release moves on from
// Planning, approving the downtime planned in the change.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { deleteDowntime } from "@/lib/cmdb/downtimes";
import { CmdbError } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { deleteReleaseDowntime, saveReleaseDowntime } from "@/lib/releases/downtimes";
import { advanceRelease, createRelease, linkChange, ReleaseError, type ReleaseActor } from "@/lib/releases/service";

const MARK = "@p132.int.test";
const P = "INTP132 ";
const people: Record<string, { id: string; name: string }> = {};
const actorOf = (key: string): ReleaseActor => ({ id: people[key].id, name: people[key].name, type: "user" });
const mailsTo = (key: string) => db.emailMessage.findMany({ where: { toAddresses: { has: `${key}${MARK}` }, subject: { contains: "Downtime of" } }, select: { subject: true } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const ids = [...releases, ...changes, ...cis].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { contains: P } }] } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const key of ["actor", "changeowner"]) {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P132 ${key}`, userType: "TECHNICIAN" } });
    people[key] = { id: u.id, name: u.name };
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a release's downtimes", () => {
  it("cover the release's CIs, show on them, and are changed only from the release", async () => {
    const release = await createRelease({ title: `${P}Payroll 7` }, actorOf("actor"));
    const type = await db.ciType.findFirstOrThrow();
    const ci = await db.ci.create({ data: { name: `${P}Payroll server`, ciTypeId: type.id } });
    const stranger = await db.ci.create({ data: { name: `${P}Other server`, ciTypeId: type.id } });
    await db.releaseCi.create({ data: { releaseId: release.id, ciId: ci.id } });
    const window = { scheduledStart: new Date("2031-05-01T22:00:00Z"), scheduledEnd: new Date("2031-05-02T01:00:00Z") };

    await expect(saveReleaseDowntime(release.id, null, { description: `${P}Cut-over`, ...window, ciIds: [stranger.id] }, actorOf("actor"))).rejects.toMatchObject({ fieldErrors: { ciIds: ["Pick CIs of this release."] } });
    const d = await saveReleaseDowntime(release.id, null, { description: `${P}Cut-over`, ...window, ciIds: [ci.id] }, actorOf("actor"));
    expect(d.releaseId).toBe(release.id);
    expect(await db.ciDowntimeCi.count({ where: { downtimeId: d.id, ciId: ci.id } })).toBe(1);
    // None of the release's CIs is needed.
    const bare = await saveReleaseDowntime(release.id, null, { description: `${P}Freeze`, ...window }, actorOf("actor"));
    expect(await db.ciDowntimeCi.count({ where: { downtimeId: bare.id } })).toBe(0);
    // The CI's side cannot remove a release's downtime.
    await expect(deleteDowntime(ci.id, d.id, actorOf("actor"))).rejects.toBeInstanceOf(CmdbError);
    const log = (await db.auditLog.findMany({ where: { entityId: release.id }, select: { action: true } })).map((l) => l.action);
    expect(log).toContain("release.downtime_added");

    await deleteReleaseDowntime(release.id, d.id, actorOf("actor"));
    expect(await db.ciDowntime.count({ where: { id: d.id } })).toBe(0);
    await expect(deleteReleaseDowntime(release.id, d.id, actorOf("actor"))).rejects.toBeInstanceOf(ReleaseError);
  });

  it("approve the downtime planned in a change when the release moves on from Planning", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Swap the switch`, workflowId: standard, ownerId: people.changeowner.id }, { ...actorOf("actor") }, { canChooseWorkflow: true });
    await db.change.update({ where: { id: change.id }, data: { downtimeStart: new Date("2031-05-03T22:00:00Z"), downtimeEnd: new Date("2031-05-04T00:00:00Z") } });
    const release = await createRelease({ title: `${P}Network 2` }, actorOf("actor"));
    await linkChange(release.id, change.id, actorOf("actor"));
    await db.release.update({ where: { id: release.id }, data: { stage: "planning" } });

    await advanceRelease(release.id, null, actorOf("actor"));
    expect((await mailsTo("changeowner")).length).toBe(1);
    // Nobody hears of their own action, and leaving a later stage sends nothing more.
    expect(await mailsTo("actor")).toEqual([]);
    await advanceRelease(release.id, null, actorOf("actor"));
    expect((await mailsTo("changeowner")).length).toBe(1);
  });
});
