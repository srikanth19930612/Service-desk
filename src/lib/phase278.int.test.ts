// Phase 278: "Assets involved" and "CIs involved" on the edit pages of problems, changes and
// releases offer only what the editing person may see, and saving replaced the record's links with
// what the form chose. Links someone else made to assets or CIs outside that person's view were
// never on the form, so the person's next save unlinked them unasked. The save now unlinks only what
// the form could show; the choices also always hold the record's own links the person may see.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Grant } from "@/lib/permissions";
import { createChange, updateChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { involvedOptions, involvedWithin, type InvolvedWithin } from "@/lib/involved";
import { createProblem, updateProblem } from "@/lib/problems/service";
import { createRelease, updateRelease } from "@/lib/releases/service";

const MARK = "@p278.int.test";
const P = "INTP278 ";
type Who = { id: string; name: string; type: "user" };
let admin: Who = { id: "", name: "", type: "user" };
let limited: Who = { id: "", name: "", type: "user" };
let standard = "";
// Assets and CIs: the limited person's own ("mine") and someone else's ("theirs").
const ids = { mineAsset: "", theirAsset: "", mineCi: "", theirCi: "" };

async function cleanup() {
  const where = { title: { startsWith: P } };
  const recs = [
    ...(await db.problem.findMany({ where, select: { id: true } })),
    ...(await db.change.findMany({ where, select: { id: true } })),
    ...(await db.release.findMany({ where, select: { id: true } })),
  ].map((r) => r.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const assets = (await db.asset.findMany({ where: { tag: { startsWith: "INTP278-" } }, select: { id: true } })).map((a) => a.id);
  const cis = (await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...recs, ...assets, ...cis] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: recs } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.problem.deleteMany({ where });
  await db.change.deleteMany({ where });
  await db.release.deleteMany({ where });
  await db.asset.deleteMany({ where: { id: { in: assets } } });
  await db.ci.deleteMany({ where: { id: { in: cis } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const role = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string): Promise<Who> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: role.id } } } });
    return { id: u.id, name: u.name, type: "user" };
  };
  admin = await make("admin", "P278 Admin");
  limited = await make("limited", "P278 Limited");
  standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const product = await db.product.findFirstOrThrow();
  const state = await db.assetState.findUniqueOrThrow({ where: { systemKey: "in_store" } });
  ids.mineAsset = (await db.asset.create({ data: { name: `${P}Mine`, tag: "INTP278-1", productId: product.id, stateId: state.id, userId: limited.id } })).id;
  ids.theirAsset = (await db.asset.create({ data: { name: `${P}Theirs`, tag: "INTP278-2", productId: product.id, stateId: state.id } })).id;
  const type = await db.ciType.findFirstOrThrow({ where: { isActive: true } });
  const ciState = await db.ciState.findFirstOrThrow({ where: { type: "ACTIVE", isActive: true } });
  ids.mineCi = (await db.ci.create({ data: { name: `${P}mine`, ciTypeId: type.id, stateId: ciState.id, ownerId: limited.id } })).id;
  ids.theirCi = (await db.ci.create({ data: { name: `${P}theirs`, ciTypeId: type.id, stateId: ciState.id } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The person sees only their own assets and CIs (an OWN asset grant). */
const limitedView = { id: "", groupIds: [], siteIds: [], grants: [{ module: "assets", action: "view", scope: "OWN" }] as Grant[] };
const adminView = { id: "", groupIds: [], siteIds: [], grants: [{ module: "assets", action: "view", scope: "ALL" }] as Grant[] };
const within = (view: typeof limitedView, id: string): InvolvedWithin => involvedWithin({ ...view, id });

type Links = { assetIds: string[]; ciIds: string[] };
type Options = { involvedWithin?: InvolvedWithin };
const MODULES: Record<string, { create: (title: string, links: Links) => Promise<string>; update: (id: string, patch: Links, by: Who, options: Options) => Promise<unknown>; links: (id: string) => Promise<Links> }> = {
  problem: {
    create: async (title, links) => (await createProblem({ title, ...links }, admin)).id,
    update: (id, patch, by, options) => updateProblem(id, patch, by, options),
    links: async (id) => ({
      assetIds: (await db.problemAsset.findMany({ where: { problemId: id } })).map((l) => l.assetId).sort(),
      ciIds: (await db.problemCi.findMany({ where: { problemId: id } })).map((l) => l.ciId).sort(),
    }),
  },
  change: {
    create: async (title, links) => (await createChange({ title, workflowId: standard, ...links }, admin, { canChooseWorkflow: true })).change.id,
    update: (id, patch, by, options) => updateChange(id, patch, by, options),
    links: async (id) => ({
      assetIds: (await db.changeAsset.findMany({ where: { changeId: id } })).map((l) => l.assetId).sort(),
      ciIds: (await db.changeCi.findMany({ where: { changeId: id } })).map((l) => l.ciId).sort(),
    }),
  },
  release: {
    create: async (title, links) => (await createRelease({ title, ...links }, admin)).id,
    update: (id, patch, by, options) => updateRelease(id, patch, by, options),
    links: async (id) => ({
      assetIds: (await db.releaseAsset.findMany({ where: { releaseId: id } })).map((l) => l.assetId).sort(),
      ciIds: (await db.releaseCi.findMany({ where: { releaseId: id } })).map((l) => l.ciId).sort(),
    }),
  },
};

const both = () => ({ assetIds: [ids.mineAsset, ids.theirAsset].sort(), ciIds: [ids.mineCi, ids.theirCi].sort() });
const history = async (id: string) =>
  (await db.auditLog.findMany({ where: { entityId: id }, orderBy: { createdAt: "asc" } })).flatMap((e) => ((e.changes as { changes?: { field: string; to: string | null }[] } | null)?.changes ?? []).filter((c) => c.field === "assets" || c.field === "cis"));

describe.each(Object.keys(MODULES))("a %s's involved assets and CIs saved from the edit page", (kind) => {
  const m = MODULES[kind];
  const record = (name: string) => m.create(`${P}${kind} ${name}`, both());

  it("keep the links the person could not see when they save what they were shown", async () => {
    const id = await record("kept");
    // What the limited person's form shows and posts back: their own asset and CI.
    const options = await involvedOptions({ ...limitedView, id: limited.id }, [ids.mineCi, ids.theirCi], [ids.mineAsset, ids.theirAsset]);
    expect([options.assets.map((a) => a.value), options.cis.map((c) => c.value)]).toEqual([[ids.mineAsset], [ids.mineCi]]);
    await m.update(id, { assetIds: [ids.mineAsset], ciIds: [ids.mineCi] }, limited, { involvedWithin: within(limitedView, limited.id) });
    expect(await m.links(id)).toEqual(both());
    // Nothing changed, so nothing is recorded.
    expect(await history(id)).toEqual([]);
  });

  it("unlink what the person unticks, and only that, recording what the record keeps", async () => {
    const id = await record("unticked");
    await m.update(id, { assetIds: [], ciIds: [] }, limited, { involvedWithin: within(limitedView, limited.id) });
    expect(await m.links(id)).toEqual({ assetIds: [ids.theirAsset], ciIds: [ids.theirCi] });
    expect((await history(id)).map((c) => [c.field, c.to])).toEqual([
      ["assets", "INTP278-2"],
      ["cis", `${P}theirs`],
    ]);
  });

  it("keep every link when the person sees no assets or CIs at all", async () => {
    const id = await record("sees none");
    const none = { ...limitedView, id: limited.id, grants: [] as Grant[] };
    await m.update(id, { assetIds: [], ciIds: [] }, limited, { involvedWithin: involvedWithin(none) });
    expect(await m.links(id)).toEqual(both());
  });

  it("unlink anything unticked by someone who sees everything", async () => {
    const id = await record("sees all");
    await m.update(id, { assetIds: [ids.theirAsset], ciIds: [] }, admin, { involvedWithin: within(adminView, admin.id) });
    expect(await m.links(id)).toEqual({ assetIds: [ids.theirAsset], ciIds: [] });
  });

  it("(as before, without the limit) unlinked what the form could not show", async () => {
    const id = await record("unlimited");
    await m.update(id, { assetIds: [ids.mineAsset], ciIds: [ids.mineCi] }, limited, {});
    expect(await m.links(id)).toEqual({ assetIds: [ids.mineAsset], ciIds: [ids.mineCi] });
  });
});

describe("the choices on an edit form", () => {
  it("hold the record's own links the person may see, sorted with the rest", async () => {
    const options = await involvedOptions({ ...adminView, id: admin.id }, [ids.theirCi], [ids.theirAsset]);
    const tags = options.assets.map((a) => a.label);
    expect(tags.filter((t) => t.startsWith("INTP278-"))).toEqual(["INTP278-1 · INTP278 Mine", "INTP278-2 · INTP278 Theirs"]);
    expect([...tags].sort((a, b) => a.localeCompare(b))).toEqual(tags);
    expect(new Set(options.assets.map((a) => a.value)).size).toBe(options.assets.length);
    expect(options.cis.map((c) => c.value)).toContain(ids.theirCi);
  });
});
