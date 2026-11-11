// Phase 170: business views (CMDB > Business views), saved diagrams around a base CI.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ciDistribution, createBusinessView, deleteBusinessView, saveBusinessViewLayout, updateBusinessView, viewAssociations, viewGraphFor } from "@/lib/cmdb/business-views";
import { addRelationship, addRelationships, CmdbError, retireCi, saveCi } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createProblem } from "@/lib/problems/service";

const MARK = "@p170.int.test";
const P = "INTP170 ";

type Who = { id: string; name: string; type: "user" };
let admin: Who;
let olive: Who;
let ciType: string;
let hosts: string;
const ci: Record<string, string> = {};

const ALL: Grant[] = [
  { module: "assets", action: "view", scope: "ALL" },
  { module: "assets", action: "edit", scope: "ALL" },
  { module: "problems", action: "view", scope: "ALL" },
];
/** Olive sees and changes only the CIs she owns, and has no problem access. */
const OWN: Grant[] = [
  { module: "assets", action: "view", scope: "OWN" },
  { module: "assets", action: "edit", scope: "OWN" },
];
const scoped = (who: Who, grants: Grant[]) => ({ id: who.id, grants, groupIds: [], siteIds: [] });

async function cleanup() {
  const views = await db.businessView.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "BusinessView", entityId: { in: views.map((v) => v.id) } } });
  await db.businessView.deleteMany({ where: { id: { in: views.map((v) => v.id) } } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: problems.map((p) => p.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true, businessViews: { select: { id: true } } } });
  await db.auditLog.deleteMany({ where: { entityId: { in: [...cis.map((c) => c.id), ...cis.flatMap((c) => c.businessViews.map((v) => v.id))] } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.auditLog.deleteMany({ where: { entityType: "BusinessView", changes: { path: ["detail"], string_contains: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string) => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P170 ${n}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  admin = await mk("admin");
  olive = await mk("olive");
  ciType = (await db.ciType.findFirstOrThrow({ where: { isActive: true } })).id;
  hosts = (await db.relationshipType.findFirstOrThrow({ where: { isActive: true } })).id;
  // base -> near (both Olive's); base -> hidden (not hers) -> far (hers again).
  for (const [key, owner] of [
    ["base", olive.id],
    ["near", olive.id],
    ["hidden", null],
    ["far", olive.id],
    ["spare", olive.id],
  ] as const) {
    ci[key] = (await saveCi(null, { name: `${P}${key}`, ciTypeId: ciType, ownerId: owner }, admin)).id;
  }
  await addRelationship(ci.base, ci.near, hosts, admin);
  await addRelationship(ci.base, ci.hidden, hosts, admin);
  await addRelationship(ci.hidden, ci.far, hosts, admin);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("business views", () => {
  it("start on a base CI the maker can see, with a unique name", async () => {
    await expect(createBusinessView(scoped(admin, ALL), ci.base, { name: " " }, admin)).rejects.toMatchObject({ fieldErrors: { name: ["Enter a name."] } });
    await expect(createBusinessView(scoped(olive, OWN), ci.hidden, { name: `${P}not hers` }, olive)).rejects.toMatchObject({ fieldErrors: { baseCiId: ["Choose a CI you can see."] } });
    const view = await createBusinessView(scoped(admin, ALL), ci.base, { name: `${P}Orders`, description: "The order path" }, admin);
    expect(view).toMatchObject({ baseCiId: ci.base, expanded: [ci.base], layout: "FREE", createdById: admin.id });
    await expect(createBusinessView(scoped(admin, ALL), ci.near, { name: `${P}ORDERS` }, admin)).rejects.toMatchObject({ fieldErrors: { name: ["Another business view has this name."] } });
    expect(await db.auditLog.count({ where: { entityType: "BusinessView", entityId: view.id, action: "businessView.created" } })).toBe(1);

    await updateBusinessView(view.id, { name: `${P}Order path`, description: "" }, admin);
    expect(await db.businessView.findUniqueOrThrow({ where: { id: view.id } })).toMatchObject({ name: `${P}Order path`, description: null });
  });

  it("draw only CIs the viewer can see, reached only through CIs they can see", async () => {
    const view = await db.businessView.findFirstOrThrow({ where: { name: `${P}Order path` } });
    await db.businessView.update({ where: { id: view.id }, data: { expanded: [ci.base, ci.hidden] } });
    const all = await viewGraphFor(scoped(admin, ALL), { baseCiId: ci.base, expanded: [ci.base, ci.hidden] });
    expect(new Set(all.graph.nodes)).toEqual(new Set([ci.base, ci.near, ci.hidden, ci.far]));
    expect(all.cis.find((c) => c.id === ci.base)?.relationships).toBe(2);

    // Far is Olive's, but the only way to it is through a CI she cannot see.
    const hers = await viewGraphFor(scoped(olive, OWN), { baseCiId: ci.base, expanded: [ci.base, ci.hidden] });
    expect(hers.graph.nodes).toEqual([ci.base, ci.near]);
    expect(hers.cis.find((c) => c.id === ci.base)?.relationships).toBe(1);
    expect(ciDistribution(hers.cis)).toEqual([{ type: hers.cis[0].type, count: 2 }]);
  });

  it("keep what a saver could not see when they save", async () => {
    const view = await db.businessView.findFirstOrThrow({ where: { name: `${P}Order path` } });
    await saveBusinessViewLayout(scoped(admin, ALL), view.id, { layout: "FREE", expanded: [ci.base, ci.hidden], positions: { [ci.hidden]: { x: 400, y: 10 } }, shown: [ci.base, ci.near, ci.hidden, ci.far] }, admin);
    // Olive saw base and near: her save changes those, and leaves hidden as it was.
    await saveBusinessViewLayout(scoped(olive, OWN), view.id, { layout: "TOP_DOWN", expanded: [ci.near], positions: { [ci.near]: { x: 12.4, y: -7 } }, shown: [ci.base, ci.near] }, olive);
    const saved = await db.businessView.findUniqueOrThrow({ where: { id: view.id } });
    expect(saved.layout).toBe("TOP_DOWN");
    // The base CI always stays expanded.
    expect(new Set(saved.expanded)).toEqual(new Set([ci.base, ci.near, ci.hidden]));
    expect(saved.positions).toEqual({ [ci.hidden]: { x: 400, y: 10 }, [ci.near]: { x: 12, y: -7 } });
    expect(saved.updatedById).toBe(olive.id);
    // A forged request claiming she was shown the hidden CI changes nothing for it.
    await saveBusinessViewLayout(scoped(olive, OWN), view.id, { layout: "TOP_DOWN", expanded: [ci.near], positions: { [ci.near]: { x: 12, y: -7 } }, shown: [ci.base, ci.near, ci.hidden] }, olive);
    const after = await db.businessView.findUniqueOrThrow({ where: { id: view.id } });
    expect(after.expanded).toContain(ci.hidden);
    expect(after.positions).toMatchObject({ [ci.hidden]: { x: 400, y: 10 } });
    await expect(saveBusinessViewLayout(scoped(olive, OWN), view.id, { layout: "SIDEWAYS" as "FREE", expanded: [], positions: {}, shown: [] }, olive)).rejects.toBeInstanceOf(CmdbError);
  });

  it("count linked records once each, open of all, and only in modules the viewer can see", async () => {
    const open = await createProblem({ title: `${P}slow orders`, ciIds: [ci.base, ci.near] }, admin);
    const closed = await createProblem({ title: `${P}old outage`, ciIds: [ci.near] }, admin);
    await db.problem.update({ where: { id: closed.id }, data: { status: "CLOSED" } });
    const counts = await viewAssociations(scoped(admin, ALL), [ci.base, ci.near]);
    expect(counts.problems).toEqual({ open: 1, total: 2 });
    expect(counts.changes).toBeNull();
    expect((await viewAssociations(scoped(admin, ALL), [ci.far])).problems).toEqual({ open: 0, total: 0 });
    expect((await viewAssociations(scoped(olive, OWN), [ci.base, ci.near])).problems).toBeNull();
    expect(open.id).toBeTruthy();
  });

  it("add one relationship to several CIs at once, skipping those already there", async () => {
    const first = await addRelationships(ci.base, [ci.spare, ci.near], hosts, "out", admin);
    expect(first).toEqual({ added: [`${P}spare`], skipped: [`${P}near`] });
    const back = await addRelationships(ci.far, [ci.spare], hosts, "in", admin);
    expect(back.added).toEqual([`${P}spare`]);
    expect(await db.ciRelationship.count({ where: { fromId: ci.spare, toId: ci.far, typeId: hosts } })).toBe(1);
    await expect(addRelationships(ci.base, [ci.base], hosts, "out", admin)).rejects.toThrow(/itself/);
    await expect(addRelationships(ci.base, [], hosts, "out", admin)).rejects.toMatchObject({ fieldErrors: { otherIds: ["Pick at least one CI."] } });
    const eol = await db.ciState.findFirstOrThrow({ where: { type: "END_OF_LIFE" } });
    const retired = await saveCi(null, { name: `${P}retired`, ciTypeId: ciType, stateId: eol.id }, admin);
    await expect(addRelationships(ci.base, [retired.id], hosts, "out", admin)).rejects.toThrow(/End-of-life/);
  });

  it("go when deleted, and with their base CI", async () => {
    const view = await createBusinessView(scoped(admin, ALL), ci.spare, { name: `${P}Spare` }, admin);
    await deleteBusinessView(view.id, admin);
    expect(await db.businessView.count({ where: { id: view.id } })).toBe(0);
    await expect(deleteBusinessView(view.id, admin)).rejects.toThrow(/already gone/);

    const onFar = await createBusinessView(scoped(admin, ALL), ci.far, { name: `${P}Far` }, admin);
    await retireCi(ci.far, admin);
    expect(await db.businessView.count({ where: { id: onFar.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityType: "BusinessView", entityId: onFar.id, action: "businessView.deleted" } })).toBe(1);
  });
});
