// Phase 282: two more forms that drew only part of a list and saved the whole of it.
// - A release downtime's "Associated changes" lists only the release's changes the person may see
//   (and not in the trash); saving replaced the associations, so the others were dropped.
// - A maintenance schedule's assets listed at most 500, the schedule's own among them only when they
//   fell within those; one past them had no choice, and the next save dropped it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadMaintenanceOptions } from "@/app/(console)/maintenance/options";
import { changeWhereFor } from "@/lib/changes/scope";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { saveReleaseDowntime } from "@/lib/releases/downtimes";
import { createRelease, linkChange, type ReleaseActor } from "@/lib/releases/service";

const MARK = "@p282.int.test";
const P = "INTP282 ";
let admin: ReleaseActor;
let limited: ReleaseActor;
const window = { scheduledStart: new Date("2031-06-01T22:00:00Z"), scheduledEnd: new Date("2031-06-02T00:00:00Z") };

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
  await db.asset.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const make = async (key: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P282 ${key}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  admin = await make("admin");
  limited = await make("limited");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const view = (id: string, scope: "ALL" | "OWN") => ({ id, groupIds: [], siteIds: [], grants: [{ module: "changes", action: "view", scope }, { module: "assets", action: "view", scope }] as Grant[] });
const associated = async (downtimeId: string) => (await db.ciDowntimeChange.findMany({ where: { downtimeId } })).map((l) => l.changeId).sort();

describe("a release downtime's associated changes", () => {
  async function setup(name: string) {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    // "mine" was raised by the limited person (theirs to see); "theirs" by someone else.
    const mine = (await createChange({ title: `${P}${name} mine`, workflowId: standard }, limited, { canChooseWorkflow: true })).change;
    const theirs = (await createChange({ title: `${P}${name} theirs`, workflowId: standard }, admin, { canChooseWorkflow: true })).change;
    const release = await createRelease({ title: `${P}${name}` }, admin);
    await linkChange(release.id, mine.id, admin);
    await linkChange(release.id, theirs.id, admin);
    const d = await saveReleaseDowntime(release.id, null, { description: `${P}${name}`, ...window, changeIds: [mine.id, theirs.id] }, admin);
    return { release, d, mine, theirs, both: [mine.id, theirs.id].sort() };
  }

  it("keep the changes the person could not see when they save the downtime", async () => {
    const { release, d, mine, theirs, both } = await setup("kept");
    // The limited person's form lists only "mine", chosen; they change the time and save.
    await saveReleaseDowntime(release.id, d.id, { description: `${P}kept`, ...window, scheduledEnd: new Date("2031-06-02T01:00:00Z"), changeIds: [mine.id] }, limited, { changesWithin: changeWhereFor(view(limited.id!, "OWN"), "view") });
    expect(await associated(d.id)).toEqual(both);
    // Unticking "mine" removes only it.
    await saveReleaseDowntime(release.id, d.id, { description: `${P}kept`, ...window, changeIds: [] }, limited, { changesWithin: changeWhereFor(view(limited.id!, "OWN"), "view") });
    expect(await associated(d.id)).toEqual([theirs.id]);
  });

  it("keep a change moved to the trash, which the form does not list", async () => {
    const { release, d, mine, theirs, both } = await setup("trashed");
    await db.change.update({ where: { id: theirs.id }, data: { isDeleted: true } });
    await saveReleaseDowntime(release.id, d.id, { description: `${P}trashed`, ...window, changeIds: [mine.id] }, admin, { changesWithin: changeWhereFor(view(admin.id!, "ALL"), "view") });
    expect(await associated(d.id)).toEqual(both);
  });

  it("let someone who sees every change remove any of them", async () => {
    const { release, d, mine } = await setup("all");
    await saveReleaseDowntime(release.id, d.id, { description: `${P}all`, ...window, changeIds: [mine.id] }, admin, { changesWithin: changeWhereFor(view(admin.id!, "ALL"), "view") });
    expect(await associated(d.id)).toEqual([mine.id]);
  });

  it("(as before, without the limit) dropped the changes the form did not list", async () => {
    const { release, d, mine } = await setup("unlimited");
    await saveReleaseDowntime(release.id, d.id, { description: `${P}unlimited`, ...window, changeIds: [mine.id] }, limited);
    expect(await associated(d.id)).toEqual([mine.id]);
  });
});

describe("a maintenance schedule's asset choices", () => {
  it("hold the schedule's own assets past the first 500", async () => {
    const product = await db.product.findFirstOrThrow();
    const state = await db.assetState.findUniqueOrThrow({ where: { systemKey: "in_store" } });
    // 500 assets whose tags sort first, then the schedule's own, whose tag sorts after them all.
    await db.asset.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ name: `${P}filler`, tag: `000-INTP282-${String(i).padStart(3, "0")}`, productId: product.id, stateId: state.id })) });
    const own = await db.asset.create({ data: { name: `${P}own`, tag: "ZZZ-INTP282-own", productId: product.id, stateId: state.id } });
    const user = view(admin.id!, "ALL");
    expect((await loadMaintenanceOptions(user)).assets.map((a) => a.value)).not.toContain(own.id);
    const options = (await loadMaintenanceOptions(user, [own.id])).assets;
    expect(options.map((a) => a.value)).toContain(own.id);
    expect(new Set(options.map((a) => a.value)).size).toBe(options.length);
  });
});
