// Phase 136: a release downtime's "Services affected" and "Associated changes" (among the
// release's own changes); an edit replaces the changes picked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { saveReleaseDowntime } from "@/lib/releases/downtimes";
import { createRelease, linkChange, type ReleaseActor } from "@/lib/releases/service";

const MARK = "@p136.int.test";
const P = "INTP136 ";
let actor: ReleaseActor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...releases, ...changes].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P136 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a release downtime's services and changes", () => {
  it("keeps the services as text and the release's changes picked", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const mine = (await createChange({ title: `${P}Patch the payroll host`, workflowId: standard }, actor, { canChooseWorkflow: true })).change;
    const other = (await createChange({ title: `${P}Elsewhere`, workflowId: standard }, actor, { canChooseWorkflow: true })).change;
    const release = await createRelease({ title: `${P}Payroll 10` }, actor);
    await linkChange(release.id, mine.id, actor);
    const window = { scheduledStart: new Date("2031-06-01T22:00:00Z"), scheduledEnd: new Date("2031-06-02T00:00:00Z") };

    await expect(saveReleaseDowntime(release.id, null, { description: `${P}Cut-over`, ...window, changeIds: [other.id] }, actor)).rejects.toMatchObject({ fieldErrors: { changeIds: ["Pick changes of this release."] } });
    const d = await saveReleaseDowntime(release.id, null, { description: `${P}Cut-over`, ...window, servicesAffected: "Payroll, HR portal", changeIds: [mine.id] }, actor);
    expect(d.servicesAffected).toBe("Payroll, HR portal");
    expect((await db.ciDowntimeChange.findMany({ where: { downtimeId: d.id } })).map((l) => l.changeId)).toEqual([mine.id]);

    // An edit without changes takes them off; an empty services text is none.
    await saveReleaseDowntime(release.id, d.id, { description: `${P}Cut-over`, ...window, servicesAffected: "" }, actor);
    expect(await db.ciDowntimeChange.count({ where: { downtimeId: d.id } })).toBe(0);
    expect((await db.ciDowntime.findUniqueOrThrow({ where: { id: d.id } })).servicesAffected).toBeNull();
  });
});
