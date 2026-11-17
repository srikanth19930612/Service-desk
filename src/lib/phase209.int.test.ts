// Phase 209: the release list sorted by the reference's columns, on real releases: people by name
// with none last both ways, a pick list in its Setup order, stage in a release's life, Status by
// the database, and the Linked release column counting only releases the person may see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { orderFor } from "@/lib/list-table";
import { RELEASE_SORTS } from "@/lib/releases/list";
import { releaseWhereFor } from "@/lib/releases/scope";
import { createRelease, trashRelease } from "@/lib/releases/service";
import { linkedReleases, releaseSortIds } from "@/lib/releases/sort-ids";

const MARK = "@p209.int.test";
const P = "INTP209 ";
type Person = { id: string; name: string; email: string };
let tech: Person;
let other: Person;
const actor = (u: Person) => ({ id: u.id, name: u.name, type: "user" as const });
const ids: Record<string, string> = {};
const mine: Prisma.ReleaseWhereInput = { title: { startsWith: P }, isDeleted: false };
const named = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id));

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const rids = releases.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.release.updateMany({ where: { id: { in: rids } }, data: { parentId: null } });
  await db.release.deleteMany({ where: { id: { in: rids } } });
  await db.changeRisk.deleteMany({ where: { name: { startsWith: P } } });
  await db.releaseType.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = (key: string, name: string) => db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN" } });
  const [t, o, bob, ann] = await Promise.all([u("tech", "P209 Tech"), u("other", "P209 Other"), u("bob", "bob P209"), u("ann", "Ann P209")]);
  tech = t;
  other = o;
  // Ranked by Setup order, against their names: "Z first" comes first.
  const zFirst = await db.changeRisk.create({ data: { name: `${P}Z first`, sortOrder: -900 } });
  const aLast = await db.changeRisk.create({ data: { name: `${P}A last`, sortOrder: 900 } });
  const [major, minor] = await Promise.all([db.releaseType.create({ data: { name: `${P}major` } }), db.releaseType.create({ data: { name: `${P}Minor` } })]);
  for (const [key, data] of [
    ["one", { engineerId: bob.id, riskId: aLast.id, typeId: minor.id, stage: "training" }],
    ["two", { engineerId: null, riskId: zFirst.id, typeId: null, stage: "development" }],
    ["three", { engineerId: ann.id, riskId: null, typeId: major.id }],
  ] as const) {
    const r = await createRelease({ title: `${P}${key}` }, actor(tech));
    ids[key] = r.id;
    await db.release.update({ where: { id: r.id }, data });
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the release list's sorts worked out per release", () => {
  it("put people and types by name, case aside, with none last whichever way", async () => {
    expect(named(await releaseSortIds(mine, "engineer", "asc"))).toEqual(["three", "one", "two"]);
    expect(named(await releaseSortIds(mine, "engineer", "desc"))).toEqual(["one", "three", "two"]);
    expect(named(await releaseSortIds(mine, "type", "asc"))).toEqual(["three", "one", "two"]);
  });

  it("put a pick list in its Setup order and stages in a release's life", async () => {
    expect(named(await releaseSortIds(mine, "risk", "asc"))).toEqual(["two", "one", "three"]);
    expect(named(await releaseSortIds(mine, "risk", "desc"))).toEqual(["one", "two", "three"]);
    // "three" stays in Submission, where it was created.
    expect(named(await releaseSortIds(mine, "stage", "asc"))).toEqual(["three", "two", "one"]);
    expect(named(await releaseSortIds(mine, "stage", "desc"))).toEqual(["one", "two", "three"]);
    // The list's own filter is kept.
    expect(named(await releaseSortIds({ AND: [mine, { stage: { not: "submission" } }] }, "stage", "asc"))).toEqual(["two", "one"]);
  });

  it("put Status by name in the database", async () => {
    const order = (await db.release.findMany({ where: mine, orderBy: orderFor(RELEASE_SORTS.status, "asc") as Prisma.ReleaseOrderByWithRelationInput[], select: { id: true } })).map((r) => r.id);
    expect(order).toHaveLength(3);
  });
});

describe("the Linked release column", () => {
  it("names the parent and counts the sub releases the person may see, not the trash", async () => {
    // "one" has three sub releases: "two", one the person cannot see, and one in the trash.
    const hidden = await createRelease({ title: `${P}hidden` }, actor(other));
    const trashed = await createRelease({ title: `${P}trashed` }, actor(tech));
    await db.release.updateMany({ where: { id: { in: [ids.two, hidden.id, trashed.id] } }, data: { parentId: ids.one } });
    await trashRelease(trashed.id, actor(tech));
    const viewer = (scope: "OWN" | "ALL") => ({ ...tech, userType: "TECHNICIAN" as const, siteId: null, siteIds: [], groupIds: [], grants: [{ module: "releases", action: "view", scope }] });
    const own = releaseWhereFor(viewer("OWN"), "view")!;
    const rows = await db.release.findMany({ where: { id: { in: [ids.one, ids.two, ids.three] } }, select: { id: true, parentId: true } });
    const linked = await linkedReleases(own, rows);
    const one = await db.release.findUniqueOrThrow({ where: { id: ids.one }, select: { number: true } });
    expect(linked.get(ids.one)).toEqual({ parent: null, subs: 1 });
    expect(linked.get(ids.two)).toEqual({ parent: one.number, subs: 0 });
    expect(linked.get(ids.three)).toEqual({ parent: null, subs: 0 });
    // Someone who sees every release counts the hidden one too.
    const all = releaseWhereFor(viewer("ALL"), "view")!;
    expect((await linkedReleases(all, rows)).get(ids.one)).toEqual({ parent: null, subs: 2 });
    expect((await linkedReleases(all, [])).size).toBe(0);
  });
});
