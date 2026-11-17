// Phase 207: a change's own downtimes (Planning > Downtime schedule): among the change's CIs,
// shown on those CIs as the change's, changed only from the change, gone with a change in the
// trash and refused on a closed one.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteChangeDowntime, saveChangeDowntime } from "@/lib/changes/downtimes";
import { ChangeError, createChange, type ChangeActor } from "@/lib/changes/service";
import { deleteDowntime, LIVE_DOWNTIME, saveDowntime } from "@/lib/cmdb/downtimes";
import { CmdbError } from "@/lib/cmdb/service";
import { db } from "@/lib/db";

const MARK = "@p207.int.test";
const P = "INTP207 ";
let actor: ChangeActor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const ids = [...changes, ...cis].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { subject: { contains: P } }] } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P207 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const window = { scheduledStart: new Date("2031-07-01T22:00:00Z"), scheduledEnd: new Date("2031-07-02T01:00:00Z") };
const newChange = async (title: string) => {
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  return (await createChange({ title: `${P}${title}`, workflowId: standard }, actor, { canChooseWorkflow: true })).change;
};
const history = async (id: string) => (await db.auditLog.findMany({ where: { entityId: id }, select: { action: true } })).map((l) => l.action);

describe("a change's own downtimes", () => {
  it("cover the change's CIs, show on them, and are changed only from the change", async () => {
    const change = await newChange("Patch the mail relay");
    const type = await db.ciType.findFirstOrThrow();
    const relay = await db.ci.create({ data: { name: `${P}Mail relay`, ciTypeId: type.id } });
    const spare = await db.ci.create({ data: { name: `${P}Spare relay`, ciTypeId: type.id } });
    const stranger = await db.ci.create({ data: { name: `${P}Other host`, ciTypeId: type.id } });
    await db.changeCi.createMany({ data: [relay, spare].map((ci) => ({ changeId: change.id, ciId: ci.id })) });

    await expect(saveChangeDowntime(change.id, null, { description: `${P}Relay down`, ...window, ciIds: [stranger.id] }, actor)).rejects.toMatchObject({ fieldErrors: { ciIds: ["Pick CIs of this change."] } });
    await expect(saveChangeDowntime(change.id, null, { description: `${P}Relay down`, scheduledStart: window.scheduledEnd, scheduledEnd: window.scheduledStart }, actor)).rejects.toMatchObject({ fieldErrors: { scheduledEnd: ["The end is before the start."] } });
    await expect(saveChangeDowntime(change.id, null, { description: " ", ...window }, actor)).rejects.toMatchObject({ fieldErrors: { description: ["Say what the downtime is for."] } });

    const d = await saveChangeDowntime(change.id, null, { description: `${P}Relay down`, ...window, ciIds: [relay.id, spare.id], servicesAffected: "Mail" }, actor);
    expect(d.changeId).toBe(change.id);
    expect(d.releaseId).toBeNull();
    expect(d.servicesAffected).toBe("Mail");
    expect((await db.ciDowntimeCi.findMany({ where: { downtimeId: d.id }, select: { ciId: true } })).map((l) => l.ciId).sort()).toEqual([relay.id, spare.id].sort());
    expect(await history(change.id)).toContain("change.downtime_added");
    expect(await history(relay.id)).toContain("ci.downtime_added");

    // None of the change's CIs is needed.
    const bare = await saveChangeDowntime(change.id, null, { description: `${P}Freeze`, ...window }, actor);
    expect(await db.ciDowntimeCi.count({ where: { downtimeId: bare.id } })).toBe(0);

    // An edit takes a CI off (its history says so) and an empty services text is none.
    await saveChangeDowntime(change.id, d.id, { description: `${P}Relay down`, ...window, ciIds: [relay.id], servicesAffected: "" }, actor);
    expect((await db.ciDowntimeCi.findMany({ where: { downtimeId: d.id }, select: { ciId: true } })).map((l) => l.ciId)).toEqual([relay.id]);
    expect((await db.ciDowntime.findUniqueOrThrow({ where: { id: d.id } })).servicesAffected).toBeNull();
    expect(await history(spare.id)).toContain("ci.downtime_removed");
    expect(await history(change.id)).toContain("change.downtime_updated");

    // The CI's side can neither change nor remove the change's downtime.
    await expect(saveDowntime(relay.id, d.id, { description: "Hijacked", ...window }, actor)).rejects.toBeInstanceOf(CmdbError);
    await expect(deleteDowntime(relay.id, d.id, actor)).rejects.toBeInstanceOf(CmdbError);
    // Nor can another change.
    const other = await newChange("Elsewhere");
    await expect(saveChangeDowntime(other.id, d.id, { description: `${P}Relay down`, ...window }, actor)).rejects.toThrow("That downtime no longer exists.");
    await expect(deleteChangeDowntime(other.id, d.id, actor)).rejects.toThrow("That downtime no longer exists.");

    await deleteChangeDowntime(change.id, d.id, actor);
    expect(await db.ciDowntime.count({ where: { id: d.id } })).toBe(0);
    expect(await history(change.id)).toContain("change.downtime_deleted");
    expect(await history(relay.id)).toContain("ci.downtime_deleted");
    await expect(deleteChangeDowntime(change.id, d.id, actor)).rejects.toBeInstanceOf(ChangeError);
  });

  it("go with a change in the trash, are refused on a closed change and go with a change deleted for good", async () => {
    const change = await newChange("Rotate the certificates");
    const d = await saveChangeDowntime(change.id, null, { description: `${P}Certificates`, ...window }, actor);
    const live = () => db.ciDowntime.count({ where: { AND: [LIVE_DOWNTIME, { id: d.id }] } });
    expect(await live()).toBe(1);

    await db.change.update({ where: { id: change.id }, data: { isDeleted: true } });
    expect(await live()).toBe(0);
    await expect(saveChangeDowntime(change.id, null, { description: `${P}More`, ...window }, actor)).rejects.toThrow("That change no longer exists.");
    await db.change.update({ where: { id: change.id }, data: { isDeleted: false } });
    expect(await live()).toBe(1);

    await db.change.update({ where: { id: change.id }, data: { completedAt: new Date() } });
    await expect(saveChangeDowntime(change.id, d.id, { description: `${P}Certificates`, ...window }, actor)).rejects.toThrow("This change is closed.");
    await expect(deleteChangeDowntime(change.id, d.id, actor)).rejects.toThrow("This change is closed.");

    await db.change.delete({ where: { id: change.id } });
    expect(await db.ciDowntime.count({ where: { id: d.id } })).toBe(0);
  });
});
