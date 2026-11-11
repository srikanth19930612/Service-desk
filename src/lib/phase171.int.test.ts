// Phase 171: CMDB baselines (CMDB > Baseline configurations).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compareFields } from "@/lib/cmdb/baseline-diff";
import {
  capturedOf,
  captureBaseline,
  compareVersions,
  deleteConfiguration,
  previewFor,
  saveConfiguration,
  setBaselineCreation,
  snapshotsOf,
  visibleCounts,
} from "@/lib/cmdb/baselines";
import { createBusinessView, deleteBusinessView } from "@/lib/cmdb/business-views";
import { addRelationship, retireCi, saveCi } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";

const MARK = "@p171.int.test";
const P = "INTP171 ";

type Who = { id: string; name: string; type: "user" };
let admin: Who;
let sita: Who;
const type: Record<string, string> = {};
const site: Record<string, string> = {};
const ci: Record<string, string> = {};
let running: string;
let hosts: string;

const ALL: Grant[] = [
  { module: "assets", action: "view", scope: "ALL" },
  { module: "assets", action: "edit", scope: "ALL" },
];
/** Sita sees the CIs of site A only. */
const SITE: Grant[] = [
  { module: "assets", action: "view", scope: "SITE" },
  { module: "assets", action: "edit", scope: "SITE" },
];
const asAdmin = () => ({ id: admin.id, grants: ALL, groupIds: [], siteIds: [] });
const asSita = () => ({ id: sita.id, grants: SITE, groupIds: [], siteIds: [site.a] });

async function cleanup() {
  // Every history row the test's people wrote, including those of records deleted during the run.
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  const configs = await db.baselineConfiguration.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "BaselineConfiguration", entityId: { in: configs.map((c) => c.id) } } });
  await db.baselineConfiguration.deleteMany({ where: { id: { in: configs.map((c) => c.id) } } });
  const views = await db.businessView.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "BusinessView", entityId: { in: views.map((v) => v.id) } } });
  await db.businessView.deleteMany({ where: { id: { in: views.map((v) => v.id) } } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: cis.map((c) => c.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.ciType.deleteMany({ where: { name: { startsWith: P }, parentId: { not: null } } });
  await db.ciType.deleteMany({ where: { name: { startsWith: P } } });
  await db.ciState.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string) => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P171 ${n}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  admin = await mk("admin");
  sita = await mk("sita");
  type.hw = (await db.ciType.create({ data: { name: `${P}Hardware` } })).id;
  type.server = (await db.ciType.create({ data: { name: `${P}Server`, parentId: type.hw } })).id;
  type.other = (await db.ciType.create({ data: { name: `${P}Document` } })).id;
  await db.recordField.create({ data: { module: "CI", ciTypeId: type.hw, key: "intp171_rack", label: "Rack", type: "TEXT" } });
  site.a = (await db.site.create({ data: { name: `${P}Site A` } })).id;
  site.b = (await db.site.create({ data: { name: `${P}Site B` } })).id;
  running = (await db.ciState.create({ data: { name: `${P}Running`, type: "ACTIVE" } })).id;
  hosts = (await db.relationshipType.findFirstOrThrow({ where: { isActive: true } })).id;
  const make = async (key: string, typeId: string, siteId: string, custom?: Record<string, unknown>) => {
    ci[key] = (await saveCi(null, { name: `${P}${key}`, ciTypeId: typeId, siteId, stateId: running }, admin, custom ? { custom, customType: typeId } : {})).id;
  };
  await make("hw1", type.hw, site.a, { intp171_rack: "R1" });
  await make("srv1", type.server, site.a, { intp171_rack: "R2" });
  await make("srv2", type.server, site.b);
  await make("doc1", type.other, site.a);
  // srv1 runs on srv2 (site B), which Sita cannot see.
  await addRelationship(ci.srv1, ci.srv2, hosts, admin);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("baseline configurations", () => {
  it("need a CI type in every block, existing choices, a view to see and a unique name", async () => {
    const a = asAdmin();
    await expect(saveConfiguration(a, null, { name: `${P}Empty`, kind: "CONFIGURATION", conditions: [] }, admin)).rejects.toMatchObject({ fieldErrors: { conditions: ["Choose a CI type in every block."] } });
    // Both problems at once, a block left without a type included.
    await expect(saveConfiguration(a, null, { name: " ", kind: "CONFIGURATION", conditions: [{ ciTypeId: type.hw }, { ciTypeId: "" }] }, admin)).rejects.toMatchObject({
      fieldErrors: { name: ["Enter a name."], conditions: ["Choose a CI type in every block."] },
    });
    await expect(saveConfiguration(a, null, { name: `${P}Gone`, kind: "CONFIGURATION", conditions: [{ ciTypeId: "no-such-type" }] }, admin)).rejects.toMatchObject({
      fieldErrors: { conditions: [expect.stringMatching(/no longer exists/)] },
    });
    await expect(saveConfiguration(a, null, { name: `${P}View`, kind: "BUSINESS_VIEW" }, admin)).rejects.toMatchObject({ fieldErrors: { businessViewId: ["Choose a business view."] } });
    const config = await saveConfiguration(a, null, { name: `${P}Hardware`, description: "Racks", kind: "CONFIGURATION", conditions: [{ ciTypeId: type.hw }] }, admin);
    expect(config).toMatchObject({ kind: "CONFIGURATION", isEnabled: true, conditions: [{ ciTypeId: type.hw }], businessViewId: null });
    await expect(saveConfiguration(a, null, { name: `${P}HARDWARE`, kind: "CONFIGURATION", conditions: [{ ciTypeId: type.hw }] }, admin)).rejects.toMatchObject({
      fieldErrors: { name: ["Another baseline configuration has this name."] },
    });
  });

  it("preview the CIs of each type, the types under it included, of those the reader can see", async () => {
    const config = await db.baselineConfiguration.findFirstOrThrow({ where: { name: `${P}Hardware` } });
    const forAdmin = await previewFor(asAdmin(), { ...config, businessView: null });
    expect(forAdmin.map((r) => [r.type, r.count])).toEqual([
      [`${P}Server`, 2],
      [`${P}Hardware`, 1],
    ]);
    const forSita = await previewFor(asSita(), { ...config, businessView: null });
    expect(forSita.map((r) => [r.type, r.count]).sort()).toEqual([
      [`${P}Hardware`, 1],
      [`${P}Server`, 1],
    ]);
    // A name limit narrows the block.
    const narrow = await previewFor(asAdmin(), { kind: "CONFIGURATION", conditions: [{ ciTypeId: type.hw, nameContains: "SRV", siteId: site.a }], businessView: null });
    expect(narrow.map((r) => r.count)).toEqual([1]);
  });
});

describe("baselines", () => {
  it("capture every matching CI with its fields and relationships, whoever takes them", async () => {
    const config = await db.baselineConfiguration.findFirstOrThrow({ where: { name: `${P}Hardware` } });
    // Taken by Sita: still all three CIs, site B's included.
    const v1 = await captureBaseline(config.id, { name: "Before the move" }, sita);
    expect(v1).toMatchObject({ version: 1, ciCount: 3 });
    const srv1 = capturedOf(await db.baselineCi.findUniqueOrThrow({ where: { baselineId_ciId: { baselineId: v1.id, ciId: ci.srv1 } } }));
    expect(srv1.fields.find((f) => f.key === "cf.intp171_rack")).toMatchObject({ section: `${P}Hardware`, raw: '"R2"', text: "R2" });
    expect(srv1.fields.find((f) => f.key === "site")).toMatchObject({ raw: site.a, text: `${P}Site A` });
    expect(srv1.relationships.map((r) => r.otherId)).toEqual([ci.srv2]);
    expect(await db.auditLog.count({ where: { entityType: "BaselineConfiguration", entityId: config.id, action: "baseline.created" } })).toBe(1);

    await setBaselineCreation(config.id, false, admin);
    await expect(captureBaseline(config.id, { name: "Off" }, admin)).rejects.toThrow(/turned off/);
    await setBaselineCreation(config.id, true, admin);
    await expect(captureBaseline(config.id, { name: " " }, admin)).rejects.toMatchObject({ fieldErrors: { name: ["Enter a name."] } });
  });

  it("compare by stored values, so renaming a state is not a change", async () => {
    await db.ciState.update({ where: { id: running }, data: { name: `${P}Running (renamed)` } });
    const v1 = await db.baseline.findFirstOrThrow({ where: { configuration: { name: `${P}Hardware` }, version: 1 } });
    const then = capturedOf(await db.baselineCi.findUniqueOrThrow({ where: { baselineId_ciId: { baselineId: v1.id, ciId: ci.hw1 } } }));
    const now = (await snapshotsOf([ci.hw1])).get(ci.hw1)!;
    const rows = compareFields(then.fields, now.fields);
    expect(rows.find((r) => r.key === "state")).toMatchObject({ before: `${P}Running`, after: `${P}Running (renamed)`, changed: false });
    expect(rows.filter((r) => r.changed)).toEqual([]);
  });

  it("show what changed between two baselines, a CI deleted since included", async () => {
    const config = await db.baselineConfiguration.findFirstOrThrow({ where: { name: `${P}Hardware` } });
    await saveCi(ci.srv1, { name: `${P}srv1`, ciTypeId: type.server, siteId: site.a, stateId: running }, admin, { custom: { intp171_rack: "R9" }, customType: type.server });
    await addRelationship(ci.srv1, ci.hw1, hosts, admin);
    await retireCi(ci.srv2, admin);
    await saveCi(null, { name: `${P}srv3`, ciTypeId: type.server, siteId: site.a, stateId: running }, admin).then((c) => (ci.srv3 = c.id));
    const v2 = await captureBaseline(config.id, { name: "After the move" }, admin);
    expect(v2).toMatchObject({ version: 2, ciCount: 3 });
    const [b1, b2] = await db.baseline.findMany({ where: { configurationId: config.id }, orderBy: { version: "asc" } });

    const all = await compareVersions(asAdmin(), b1, b2);
    expect(all.added.map((c) => c.ciId)).toEqual([ci.srv3]);
    expect(all.removed.map((c) => c.ciId)).toEqual([ci.srv2]);
    expect(all.deleted.has(ci.srv2)).toBe(true);
    const changed = new Map(all.changed.map((c) => [c.ci.ciId, c]));
    // srv1: rack changed, gained hw1 and lost srv2 (deleted CIs drop out of relationships).
    expect(changed.get(ci.srv1)).toMatchObject({ fields: 1, added: 1, removed: 1 });
    expect(changed.get(ci.hw1)).toMatchObject({ fields: 0, added: 1, removed: 0 });
    expect(all.unchanged).toBe(0);
    expect(all.hidden).toBe(0);

    // Sita sees site A only: srv2 is neither listed nor counted, nor is srv1's link to it.
    const hers = await compareVersions(asSita(), b1, b2);
    expect(hers.removed).toEqual([]);
    expect(hers.hidden).toBe(1);
    expect(new Map(hers.changed.map((c) => [c.ci.ciId, c])).get(ci.srv1)).toMatchObject({ fields: 1, added: 1, removed: 0 });
    expect(await visibleCounts(asSita(), [b1.id, b2.id])).toEqual(new Map([[b1.id, 2], [b2.id, 3]]));
  });

  it("capture a business view's CIs, and stop when the view is deleted", async () => {
    const view = await createBusinessView(asAdmin(), ci.hw1, { name: `${P}Racks` }, admin);
    const config = await saveConfiguration(asAdmin(), null, { name: `${P}Rack view`, kind: "BUSINESS_VIEW", businessViewId: view.id }, admin);
    const v1 = await captureBaseline(config.id, { name: "Racks" }, admin);
    // hw1 and srv1, which hw1 hosts.
    expect(v1.ciCount).toBe(2);
    await deleteBusinessView(view.id, admin);
    expect((await db.baselineConfiguration.findUniqueOrThrow({ where: { id: config.id } })).businessViewId).toBeNull();
    await expect(captureBaseline(config.id, { name: "Again" }, admin)).rejects.toThrow(/business view was deleted/);
  });

  it("go with their configuration", async () => {
    const config = await db.baselineConfiguration.findFirstOrThrow({ where: { name: `${P}Hardware` } });
    await deleteConfiguration(config.id, admin);
    expect(await db.baseline.count({ where: { configurationId: config.id } })).toBe(0);
    expect(await db.ci.count({ where: { id: ci.hw1 } })).toBe(1);
    await expect(deleteConfiguration(config.id, admin)).rejects.toThrow(/already gone/);
  });
});
