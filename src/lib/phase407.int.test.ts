// Phase 407: the CMDB list. "Modify CI type" and "Modify state" change the ticked CIs a person may
// edit and count the others; "Mark as CIs" (and "Add to the CMDB" on the asset list) adds a CI for
// each ticked asset the person may edit, once; a type's tree row opens its own CIs and those of the
// types under it; the views and filters (My CIs, Not linked to an asset, an owner) stay inside what
// the person may see. Each refusal is proved here: no edit scope, another site's records, an
// inactive type or state, more than a page of ids.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { typeAndBelow } from "@/lib/cmdb/baseline-diff";
import { MAX_CI_BULK } from "@/lib/cmdb/bulk";
import { ciFilterWhere, ciOrderBy, rolledUpCounts } from "@/lib/cmdb/list-filter";
import { addAssetsToCmdb, bulkUpdateCis, ciWhereFor, CmdbError, createCiForAsset, oneCiWhere, retireCi, type CmdbActor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";

const MARK = "@p407.int.test";
const P = "INTP407 ";
const TAG = "INTP407-";
const EVENT = "ci.updated.owner";

const people: Record<string, { id: string; name: string; email: string }> = {};
const sites: Record<string, string> = {};
const types: Record<string, string> = {};
const states: Record<string, string> = {};
let productId = "";
let assetStateId = "";
let n = 0;
/** The owner mail's rule as the desk had it, put back afterwards. */
let rule: { enabled: boolean } | null = null;

const actor = (key: string): CmdbActor => ({ id: people[key].id, name: people[key].name, type: "user" });
const grants = (scope: Grant["scope"], ...actions: string[]): Grant[] => actions.map((action) => ({ module: "assets", action, scope }));
/** Everything on assets and CIs, everywhere. */
const everyone = (key = "admin"): ScopedUser => ({ id: people[key].id, grants: grants("ALL", "view", "create", "edit", "delete"), groupIds: [], siteIds: [] });
/** The same rights, but only at site A (and on what the person owns). */
const atSiteA = (key = "local"): ScopedUser => ({ id: people[key].id, grants: grants("SITE", "view", "create", "edit", "delete"), groupIds: [], siteIds: [sites.a] });

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const cis = (await db.ci.findMany({ where: { OR: [{ name: { startsWith: P } }, { ciType: { name: { startsWith: P } } }] }, select: { id: true } })).map((c) => c.id);
  const assets = (await db.asset.findMany({ where: { tag: { startsWith: TAG } }, select: { id: true } })).map((a) => a.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...cis, ...assets] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: cis } }, { toAddresses: { hasSome: Object.values(people).map((p) => p.email) } }] } });
  await db.ci.deleteMany({ where: { id: { in: cis } } });
  await db.asset.deleteMany({ where: { id: { in: assets } } });
  // Children first: a type's parent is only set to nothing when the parent goes, never the other way.
  await db.ciType.deleteMany({ where: { name: { startsWith: P }, parentId: { not: null } } });
  await db.ciType.deleteMany({ where: { name: { startsWith: P } } });
  await db.ciState.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  for (const key of ["admin", "local", "viewer", "owner", "other"]) people[key] = { id: "", name: `P407 ${key}`, email: `${key}${MARK}` };
  await cleanup();
  for (const key of Object.keys(people)) {
    const u = await db.user.create({ data: { email: people[key].email, name: people[key].name, userType: "TECHNICIAN" } });
    people[key].id = u.id;
  }
  sites.a = (await db.site.create({ data: { name: `${P}Site A` } })).id;
  sites.b = (await db.site.create({ data: { name: `${P}Site B` } })).id;
  // Infra > Server > Blade (no longer offered), and Service by itself.
  types.infra = (await db.ciType.create({ data: { name: `${P}Infra` } })).id;
  types.server = (await db.ciType.create({ data: { name: `${P}Server`, parentId: types.infra } })).id;
  types.blade = (await db.ciType.create({ data: { name: `${P}Blade`, parentId: types.server, isActive: false } })).id;
  types.service = (await db.ciType.create({ data: { name: `${P}Service` } })).id;
  states.live = (await db.ciState.create({ data: { name: `${P}Live`, type: "ACTIVE", sortOrder: 900 } })).id;
  states.parked = (await db.ciState.create({ data: { name: `${P}Parked`, type: "ACTIVE", sortOrder: 901 } })).id;
  states.off = (await db.ciState.create({ data: { name: `${P}Switched off`, type: "ACTIVE", sortOrder: 902, isActive: false } })).id;
  productId = (await db.product.findFirstOrThrow()).id;
  assetStateId = (await db.assetState.findUniqueOrThrow({ where: { systemKey: "in_store" } })).id;
  // The owner mail is a rule an administrator may have switched off; these tests need it on.
  rule = await db.notificationTemplate.findUnique({ where: { event: EVENT }, select: { enabled: true } });
  if (rule && !rule.enabled) await db.notificationTemplate.update({ where: { event: EVENT }, data: { enabled: true } });
});

afterAll(async () => {
  if (rule && !rule.enabled) await db.notificationTemplate.update({ where: { event: EVENT }, data: { enabled: false } });
  await cleanup();
  await db.$disconnect();
});

type CiSeed = { type?: string; state?: string; site?: string | null; owner?: string | null; managedBy?: string | null; custom?: Record<string, string> };
async function ci(name: string, seed: CiSeed = {}) {
  const row = await db.ci.create({
    data: {
      name: `${P}${name} ${++n}`,
      ciTypeId: types[seed.type ?? "service"],
      stateId: states[seed.state ?? "live"],
      siteId: seed.site ? sites[seed.site] : null,
      ownerId: seed.owner ? people[seed.owner].id : null,
      managedById: seed.managedBy ? people[seed.managedBy].id : null,
      customFields: seed.custom ?? {},
    },
  });
  return row.id;
}
async function asset(name: string, seed: { site?: string; user?: string } = {}) {
  const row = await db.asset.create({
    data: { name: `${P}${name}`, tag: `${TAG}${++n}`, productId, stateId: assetStateId, siteId: seed.site ? sites[seed.site] : null, userId: seed.user ? people[seed.user].id : null },
  });
  return row.id;
}
const read = (id: string) => db.ci.findUniqueOrThrow({ where: { id } });
const history = async (id: string) =>
  (await db.auditLog.findMany({ where: { entityType: "Ci", entityId: id }, orderBy: { createdAt: "asc" } })).map((h) => ({
    action: h.action,
    changes: h.changes as { changes?: { field: string; label: string; from: string | null; to: string | null }[] } | null,
  }));
const mailsTo = (key: string, since: Date) => db.emailMessage.findMany({ where: { notificationEvent: EVENT, toAddresses: { has: people[key].email }, createdAt: { gte: since } }, orderBy: { createdAt: "asc" } });

describe("Modify state and Modify CI type on the ticked CIs", () => {
  it("changes the state of those that differ, counts those that already had it, and writes the history a save writes", async () => {
    const a = await ci("Relay", { custom: { rack: "A1" } });
    const b = await ci("Relay");
    const c = await ci("Relay", { state: "parked" });
    const result = await bulkUpdateCis(everyone(), [a, b, c], { op: "state", stateId: states.parked }, actor("admin"));
    expect(result).toEqual({ done: 2, unchanged: 1, skipped: 0, to: `${P}Parked` });
    for (const id of [a, b, c]) expect((await read(id)).stateId).toBe(states.parked);
    const lines = await history(a);
    expect(lines).toHaveLength(1);
    expect(lines[0].action).toBe("ci.updated");
    expect(lines[0].changes?.changes).toEqual([{ field: "stateId", label: "State", from: `${P}Live`, to: `${P}Parked` }]);
    // The CI that already had the state got no history line.
    expect(await history(c)).toEqual([]);
    // Nothing but the state moved.
    expect(await read(a)).toMatchObject({ ciTypeId: types.service, customFields: { rack: "A1" }, isDeleted: false });
  });

  it("changes the CI type and leaves the additional fields as they were", async () => {
    const a = await ci("Host", { custom: { rack: "B2", os: "Linux" } });
    const result = await bulkUpdateCis(everyone(), [a], { op: "type", ciTypeId: types.server }, actor("admin"));
    expect(result).toMatchObject({ done: 1, unchanged: 0, skipped: 0, to: `${P}Server` });
    expect(await read(a)).toMatchObject({ ciTypeId: types.server, stateId: states.live, customFields: { rack: "B2", os: "Linux" } });
    expect((await history(a))[0].changes?.changes).toEqual([{ field: "ciTypeId", label: "CI type", from: `${P}Service`, to: `${P}Server` }]);
  });

  it("takes each id once, and ignores what is no id", async () => {
    const a = await ci("Twice");
    const result = await bulkUpdateCis(everyone(), [a, a, "", "not an id!", 7, null], { op: "state", stateId: states.parked }, actor("admin"));
    expect(result).toMatchObject({ done: 1, unchanged: 0, skipped: 0 });
    expect(await history(a)).toHaveLength(1);
  });

  it("refuses a person with no right to edit CIs, and changes nothing", async () => {
    const a = await ci("Guarded");
    const viewer: ScopedUser = { id: people.viewer.id, grants: grants("ALL", "view", "create"), groupIds: [], siteIds: [] };
    await expect(bulkUpdateCis(viewer, [a], { op: "state", stateId: states.parked }, actor("viewer"))).rejects.toThrow("You cannot change CIs.");
    const nobody: ScopedUser = { id: people.viewer.id, grants: [], groupIds: [], siteIds: [] };
    await expect(bulkUpdateCis(nobody, [a], { op: "type", ciTypeId: types.server }, actor("viewer"))).rejects.toBeInstanceOf(CmdbError);
    expect(await read(a)).toMatchObject({ stateId: states.live, ciTypeId: types.service });
    expect(await history(a)).toEqual([]);
  });

  it("changes only the CIs inside the person's edit scope and counts the rest as skipped", async () => {
    const mine = await ci("At A", { site: "a" });
    const owned = await ci("Owned elsewhere", { site: "b", owner: "local" });
    const theirs = await ci("At B", { site: "b" });
    const nowhere = await ci("No site");
    const gone = await ci("Deleted", { site: "a" });
    await db.ci.update({ where: { id: gone }, data: { isDeleted: true } });
    const result = await bulkUpdateCis(atSiteA(), [mine, owned, theirs, nowhere, gone, "cmissingmissingmissing000"], { op: "state", stateId: states.parked }, actor("local"));
    expect(result).toMatchObject({ done: 2, unchanged: 0, skipped: 4 });
    expect((await read(mine)).stateId).toBe(states.parked);
    expect((await read(owned)).stateId).toBe(states.parked);
    for (const id of [theirs, nowhere, gone]) {
      expect((await read(id)).stateId).toBe(states.live);
      expect(await history(id)).toEqual([]);
    }
  });

  it("gives a person who may edit only their own CIs only those", async () => {
    const own = await ci("Own", { owner: "local", site: "b" });
    const sameSite = await ci("Same site, not own", { site: "a" });
    const onlyOwn: ScopedUser = { id: people.local.id, grants: [...grants("ALL", "view"), ...grants("OWN", "edit")], groupIds: [], siteIds: [sites.a] };
    // The person may see both, but edit one.
    expect(await db.ci.count({ where: { AND: [ciWhereFor(onlyOwn, "view")!, { id: { in: [own, sameSite] } }] } })).toBe(2);
    const result = await bulkUpdateCis(onlyOwn, [own, sameSite], { op: "type", ciTypeId: types.server }, actor("local"));
    expect(result).toMatchObject({ done: 1, skipped: 1 });
    expect((await read(own)).ciTypeId).toBe(types.server);
    expect((await read(sameSite)).ciTypeId).toBe(types.service);
  });

  it("refuses a type or a state that is switched off or unknown, nothing ticked, and more than a page", async () => {
    const a = await ci("Steady");
    const run = (ids: unknown[], input: Parameters<typeof bulkUpdateCis>[2]) => bulkUpdateCis(everyone(), ids, input, actor("admin"));
    await expect(run([a], { op: "type", ciTypeId: types.blade })).rejects.toThrow("Choose an active CI type.");
    await expect(run([a], { op: "type", ciTypeId: "cnosuchtype0000000000000" })).rejects.toThrow("Choose an active CI type.");
    await expect(run([a], { op: "state", stateId: states.off })).rejects.toThrow("Choose an active state.");
    await expect(run([a], { op: "state", stateId: "cnosuchstate000000000000" })).rejects.toThrow("Choose an active state.");
    await expect(run([], { op: "state", stateId: states.parked })).rejects.toThrow("Select at least one CI.");
    await expect(run(["", "not an id!"], { op: "state", stateId: states.parked })).rejects.toThrow("Select at least one CI.");
    const many = Array.from({ length: MAX_CI_BULK + 1 }, (_, i) => `cfake${String(i).padStart(20, "0")}`);
    // A full page is taken: the CI, and ninety-nine ids of nothing.
    await expect(run([a, ...many.slice(2)], { op: "state", stateId: states.parked })).resolves.toMatchObject({ done: 1, skipped: MAX_CI_BULK - 1 });
    await db.ci.update({ where: { id: a }, data: { stateId: states.live } });
    await expect(run([a, ...many], { op: "state", stateId: states.parked })).rejects.toThrow(`Select at most ${MAX_CI_BULK} CIs at a time.`);
    expect(await read(a)).toMatchObject({ stateId: states.live, ciTypeId: types.service });
  });

  it("tells each owner once for the whole batch, and never the person who made the change", async () => {
    const one = await ci("Owner one", { owner: "owner" });
    const two = await ci("Owner two", { owner: "owner" });
    const three = await ci("Other's", { owner: "other" });
    const own = await ci("Actor's own", { owner: "admin" });
    const same = await ci("Already parked", { owner: "owner", state: "parked" });
    const since = new Date(Date.now() - 1000);
    const result = await bulkUpdateCis(everyone(), [one, two, three, own, same], { op: "state", stateId: states.parked }, actor("admin"));
    expect(result).toMatchObject({ done: 4, unchanged: 1, skipped: 0 });
    const toOwner = await mailsTo("owner", since);
    expect(toOwner).toHaveLength(1);
    expect(toOwner[0].entityType).toBe("Ci");
    // Several CIs: the mail's link opens the list; one CI: the CI itself.
    expect(toOwner[0].textBody?.trimEnd().endsWith("/cmdb")).toBe(true);
    const toOther = await mailsTo("other", since);
    expect(toOther).toHaveLength(1);
    expect(toOther[0].textBody?.trimEnd().endsWith(`/cmdb/${three}`)).toBe(true);
    expect(toOther[0].entityId).toBe(three);
    expect(await mailsTo("admin", since)).toHaveLength(0);
    // The text is the rule's own (an administrator may have rewritten it); unchanged, it lists each CI.
    const custom = await db.notificationTemplate.findUnique({ where: { event: EVENT }, select: { id: true } });
    if (!custom) {
      const names = (await db.ci.findMany({ where: { id: { in: [one, two] } }, select: { name: true } })).map((c) => c.name);
      for (const name of names) expect(toOwner[0].textBody).toContain(`${name}: State: ${P}Live → ${P}Parked`);
      expect(toOwner[0].textBody).not.toContain("Already parked");
    }
  });

  it("sends no mail to an owner whose account is switched off", async () => {
    const a = await ci("Left the company", { owner: "other" });
    await db.user.update({ where: { id: people.other.id }, data: { isActive: false } });
    // Every mail so far, the test before this one's included: only a new one would be a fault.
    const ever = new Date(0);
    const before = (await mailsTo("other", ever)).length;
    try {
      await bulkUpdateCis(everyone(), [a], { op: "state", stateId: states.parked }, actor("admin"));
      expect(await mailsTo("other", ever)).toHaveLength(before);
      expect((await read(a)).stateId).toBe(states.parked);
    } finally {
      await db.user.update({ where: { id: people.other.id }, data: { isActive: true } });
    }
  });
});

describe("Mark as CIs", () => {
  it("adds a CI of the chosen type for each ticked asset, once", async () => {
    const a = await asset("Laptop one", { site: "a", user: "owner" });
    const b = await asset("Laptop two");
    const had = await asset("Laptop three");
    const existing = await createCiForAsset(had, types.service, actor("admin"));
    const result = await addAssetsToCmdb(everyone(), [a, b, had], types.server, actor("admin"));
    expect(result).toEqual({ added: 2, already: 1, skipped: 0, failed: [] });
    const made = await db.ci.findUniqueOrThrow({ where: { assetId: a } });
    expect(made).toMatchObject({ name: `${P}Laptop one`, ciTypeId: types.server, ownerId: people.owner.id, siteId: sites.a, isDeleted: false });
    expect((await history(made.id)).map((h) => h.action)).toEqual(["ci.created"]);
    expect(await db.auditLog.count({ where: { entityType: "Asset", entityId: a, action: "asset.ci_created" } })).toBe(1);
    // The asset that had a CI keeps it as it was.
    expect((await db.ci.findUniqueOrThrow({ where: { assetId: had } })).id).toBe(existing.id);
    expect((await read(existing.id)).ciTypeId).toBe(types.service);
    // A second go adds nothing.
    expect(await addAssetsToCmdb(everyone(), [a, b, had], types.server, actor("admin"))).toEqual({ added: 0, already: 3, skipped: 0, failed: [] });
    expect(await db.ci.count({ where: { assetId: { in: [a, b, had] } } })).toBe(3);
  });

  it("takes both the right to add CIs and an edit scope on assets", async () => {
    const a = await asset("Kept out");
    const noCreate: ScopedUser = { id: people.viewer.id, grants: grants("ALL", "view", "edit"), groupIds: [], siteIds: [] };
    const noEdit: ScopedUser = { id: people.viewer.id, grants: grants("ALL", "view", "create"), groupIds: [], siteIds: [] };
    const nothing: ScopedUser = { id: people.viewer.id, grants: [], groupIds: [], siteIds: [] };
    for (const who of [noCreate, noEdit, nothing]) await expect(addAssetsToCmdb(who, [a], types.server, actor("viewer"))).rejects.toThrow("You cannot add assets to the CMDB.");
    expect(await db.ci.count({ where: { assetId: a } })).toBe(0);
  });

  it("adds only the assets inside the person's edit scope and counts the rest as skipped", async () => {
    const here = await asset("At A", { site: "a" });
    const used = await asset("Used by me elsewhere", { site: "b", user: "local" });
    const there = await asset("At B", { site: "b" });
    const binned = await asset("In the trash", { site: "a" });
    await db.asset.update({ where: { id: binned }, data: { isDeleted: true } });
    const result = await addAssetsToCmdb(atSiteA(), [here, used, there, binned, "cnosuchasset000000000000"], types.server, actor("local"));
    expect(result).toEqual({ added: 2, already: 0, skipped: 3, failed: [] });
    expect(await db.ci.count({ where: { assetId: { in: [here, used] } } })).toBe(2);
    expect(await db.ci.count({ where: { assetId: { in: [there, binned] } } })).toBe(0);
  });

  it("refuses a type that is switched off, missing or not chosen, nothing ticked, and more than a page", async () => {
    const a = await asset("Waiting");
    const run = (ids: unknown[], type: string) => addAssetsToCmdb(everyone(), ids, type, actor("admin"));
    for (const type of [types.blade, "cnosuchtype0000000000000", ""]) {
      const err = await run([a], type).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(CmdbError);
      expect((err as CmdbError).fieldErrors?.ciTypeId).toEqual(["Choose an active CI type."]);
    }
    await expect(run([], types.server)).rejects.toThrow("Select at least one asset.");
    const many = Array.from({ length: MAX_CI_BULK + 1 }, (_, i) => `cfake${String(i).padStart(20, "0")}`);
    await expect(run(many, types.server)).rejects.toThrow(`Select at most ${MAX_CI_BULK} assets at a time.`);
    expect(await db.ci.count({ where: { assetId: a } })).toBe(0);
    // "Add to CMDB" on an asset's page takes the type from a form too.
    await expect(createCiForAsset(a, types.blade, actor("admin"))).rejects.toThrow("Choose an active CI type.");
    await expect(createCiForAsset(a, "", actor("admin"))).rejects.toThrow("Choose an active CI type.");
    expect(await db.ci.count({ where: { assetId: a } })).toBe(0);
  });
});

describe("the list's types, views and filters", () => {
  const ids: Record<string, string> = {};
  const inList = async (user: ScopedUser, filter: Parameters<typeof ciFilterWhere>[0]) =>
    (await db.ci.findMany({ where: { AND: [ciWhereFor(user, "view")!, { id: { in: Object.values(ids) } }, ...ciFilterWhere(filter)] }, select: { id: true } })).map((c) => c.id).sort();
  const of = (...keys: string[]) => keys.map((k) => ids[k]).sort();
  const any = { type: "", state: "", site: "" };

  beforeAll(async () => {
    ids.infraA = await ci("View infra", { type: "infra", site: "a", owner: "owner" });
    ids.serverA = await ci("View server", { type: "server", site: "a", managedBy: "owner" });
    ids.serverB = await ci("View server", { type: "server", site: "b", owner: "other" });
    ids.bladeA = await ci("View blade", { type: "blade", site: "a" });
    ids.serviceB = await ci("View service", { type: "service", site: "b" });
    const linked = await asset("View asset", { site: "a" });
    ids.linkedA = (await createCiForAsset(linked, types.service, actor("admin"))).id;
    ids.deleted = await ci("View deleted", { type: "infra", site: "a" });
    await db.ci.update({ where: { id: ids.deleted }, data: { isDeleted: true } });
  });

  it("opens a type alone, or with every type under it, also ones no longer offered", async () => {
    const all = await db.ciType.findMany({ select: { id: true, parentId: true } });
    expect(await inList(everyone(), { ...any, type: types.infra })).toEqual(of("infraA"));
    expect(await inList(everyone(), { ...any, type: types.infra, typeIds: typeAndBelow(all, types.infra) })).toEqual(of("infraA", "serverA", "serverB", "bladeA"));
    expect(await inList(everyone(), { ...any, type: types.server, typeIds: typeAndBelow(all, types.server) })).toEqual(of("serverA", "serverB", "bladeA"));
    // A person of site A gets the same types, but only that site's CIs.
    expect(await inList(atSiteA(), { ...any, type: types.infra, typeIds: typeAndBelow(all, types.infra) })).toEqual(of("infraA", "serverA", "bladeA"));
  });

  it("counts a type's tree row the same way, inside what the person may see", async () => {
    const all = await db.ciType.findMany({ select: { id: true, parentId: true } });
    const counts = async (user: ScopedUser) => {
      const rows = await db.ci.groupBy({ by: ["ciTypeId"], where: { AND: [ciWhereFor(user, "view")!, { id: { in: Object.values(ids) } }] }, _count: { _all: true } });
      return rolledUpCounts(all, new Map(rows.map((r) => [r.ciTypeId, r._count._all])));
    };
    const whole = await counts(everyone());
    expect([whole.get(types.infra), whole.get(types.server), whole.get(types.blade), whole.get(types.service)]).toEqual([4, 3, 1, 2]);
    const local = await counts(atSiteA());
    expect([local.get(types.infra), local.get(types.server), local.get(types.blade), local.get(types.service)]).toEqual([3, 2, 1, 1]);
    // Each count is the number of rows the row's link lists.
    for (const [key, id] of Object.entries(types)) {
      expect((await inList(atSiteA(), { ...any, type: id, typeIds: typeAndBelow(all, id) })).length, key).toBe(local.get(id));
    }
  });

  it("lists My CIs, CIs not linked to an asset and one owner's CIs, never past the person's view", async () => {
    expect(await inList(everyone("owner"), { ...any, mine: people.owner.id })).toEqual(of("infraA", "serverA"));
    expect(await inList(everyone(), { ...any, mine: people.admin.id })).toEqual([]);
    expect(await inList(everyone(), { ...any, unlinked: true })).toEqual(of("infraA", "serverA", "serverB", "bladeA", "serviceB"));
    expect(await inList(everyone(), { ...any, owner: people.other.id })).toEqual(of("serverB"));
    expect(await inList(everyone(), { ...any, owner: "none" })).toEqual(of("serverA", "bladeA", "serviceB", "linkedA"));
    // Site A's person asks for an owner whose CI is at site B: nothing.
    expect(await inList(atSiteA(), { ...any, owner: people.other.id })).toEqual([]);
    expect(await inList(atSiteA(), { ...any, unlinked: true })).toEqual(of("infraA", "serverA", "bladeA"));
    // The views join the other filters.
    expect(await inList(everyone(), { ...any, site: sites.b, unlinked: true, type: types.server })).toEqual(of("serverB"));
    // A person with no right to see CIs has no list at all.
    expect(ciWhereFor({ id: people.viewer.id, grants: [], groupIds: [], siteIds: [] }, "view")).toBeNull();
  });

  it("sorts by each column Table settings offers", async () => {
    const mine = { id: { in: Object.values(ids) }, isDeleted: false };
    const byType = await db.ci.findMany({ where: mine, orderBy: ciOrderBy("type", "asc"), select: { id: true, ciType: { select: { name: true } } } });
    expect(byType.map((c) => c.ciType.name)).toEqual([`${P}Blade`, `${P}Infra`, `${P}Server`, `${P}Server`, `${P}Service`, `${P}Service`]);
    const newest = await db.ci.findMany({ where: mine, orderBy: ciOrderBy("created", "desc"), select: { id: true } });
    expect(newest[0].id).toBe(ids.linkedA);
    for (const sort of ["name", "state", "owner", "site", "updated"] as const) {
      expect(await db.ci.findMany({ where: mine, orderBy: ciOrderBy(sort, "desc"), select: { id: true } })).toHaveLength(6);
    }
    // No column picked: by name, as the list always was.
    const byName = await db.ci.findMany({ where: mine, orderBy: ciOrderBy(null, "desc"), select: { name: true } });
    expect(byName[0].name).toBe(`${P}View asset`);
    expect(byName[5].name.startsWith(`${P}View service`)).toBe(true);
  });
});

describe("Delete in a row's menu", () => {
  it("is for people whose delete scope holds the CI: the check the action makes", async () => {
    const a = await ci("To delete", { site: "b" });
    const editor: ScopedUser = { id: people.viewer.id, grants: grants("ALL", "view", "create", "edit"), groupIds: [], siteIds: [] };
    expect(oneCiWhere(editor, "delete", a)).toBeNull();
    // Site A's person may delete, but not a CI of site B.
    expect(await db.ci.findFirst({ where: oneCiWhere(atSiteA(), "delete", a)!, select: { id: true } })).toBeNull();
    expect(await db.ci.findFirst({ where: oneCiWhere(everyone(), "delete", a)!, select: { id: true } })).toEqual({ id: a });
    await retireCi(a, actor("admin"));
    expect((await read(a)).isDeleted).toBe(true);
    expect((await history(a)).map((h) => h.action)).toEqual(["ci.deleted"]);
    // Gone from every scope, so a second press finds nothing to delete.
    expect(await db.ci.findFirst({ where: oneCiWhere(everyone(), "delete", a)!, select: { id: true } })).toBeNull();
  });
});
