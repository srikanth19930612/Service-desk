import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bulkUpdateAssets } from "@/lib/assets/bulk";
import { addToGroup, groupsWithCounts, removeFromGroup, saveGroup } from "@/lib/assets/groups";
import { createAsset, updateAsset, type AssetActor } from "@/lib/assets/service";
import { createChange, updateChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { saveProject } from "@/lib/projects/service";
import type { ScopedUser } from "@/lib/requests/scope";

const MARK = "@p12.int.test";
const P = "INTP12 ";
let actor: AssetActor & { id: string };
let otherActor: AssetActor & { id: string };
let productId: string;

const scoped = (id: string, scope: "ALL" | "OWN"): ScopedUser => ({
  id,
  groupIds: [],
  siteIds: [],
  grants: [
    { module: "assets", action: "view", scope },
    { module: "assets", action: "edit", scope },
  ],
});

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...assets, ...changes, ...projects].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.assetGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.projectTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { key: { startsWith: "intp12" } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `a${MARK}`, name: "P12 A", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `b${MARK}`, name: "P12 B", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
  otherActor = { id: b.id, name: b.name, type: "user" };
  productId = (await db.product.findFirstOrThrow({ where: { name: "Standard business laptop 14-inch" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("additional fields on changes and assets", () => {
  it("are required on the form only, kept by section saves, and recorded in history", async () => {
    await db.recordField.create({ data: { module: "CHANGE", key: "intp12_window", label: "Agreed window", required: true } });
    await db.recordField.create({ data: { module: "CHANGE", key: "intp12_env", label: "Environment", type: "SELECT", options: [{ key: "prod", label: "Production" }, { key: "test", label: "Test" }] } });

    // Automation (maintenance, records raised from others) passes no form values: not blocked.
    const { change: auto } = await createChange({ title: `${P}from automation` }, actor, { canChooseWorkflow: false });
    expect(auto.customFields).toEqual({});

    // The form must fill the mandatory field and pick a valid option.
    await expect(createChange({ title: `${P}missing` }, actor, { custom: { intp12_env: "prod" } })).rejects.toMatchObject({ fieldErrors: { "cf.intp12_window": ["Required."] } });
    await expect(createChange({ title: `${P}bad` }, actor, { custom: { intp12_window: "Sat 02:00", intp12_env: "staging" } })).rejects.toMatchObject({
      fieldErrors: { "cf.intp12_env": ["Choose from the list."] },
    });
    const { change } = await createChange({ title: `${P}with fields` }, actor, { custom: { intp12_window: "Sat 02:00", intp12_env: "prod" } });
    expect(change.customFields).toEqual({ intp12_window: "Sat 02:00", intp12_env: "prod" });

    // A section save (plans, closure) carries no field values and keeps them.
    await updateChange(change.id, { rolloutPlan: "Step 1" }, actor);
    expect((await db.change.findUniqueOrThrow({ where: { id: change.id } })).customFields).toEqual({ intp12_window: "Sat 02:00", intp12_env: "prod" });

    await updateChange(change.id, {}, actor, { custom: { intp12_window: "Sun 03:00", intp12_env: "test" } });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: change.id, action: "change.updated" }, orderBy: { createdAt: "desc" } });
    expect((log.changes as { changes: unknown[] }).changes).toContainEqual(expect.objectContaining({ label: "Environment", from: "Production", to: "Test" }));

    await db.recordField.create({ data: { module: "ASSET", key: "intp12_cost_code", label: "Cost code" } });
    const asset = await createAsset({ name: `${P}Laptop`, productId }, actor, undefined, { custom: { intp12_cost_code: "FIN-7" } });
    expect(asset.customFields).toEqual({ intp12_cost_code: "FIN-7" });
    await bulkUpdateAssets(scoped(actor.id, "ALL"), [asset.id], { op: "return" }, actor);
    await updateAsset(asset.id, { location: "Floor 2" }, actor);
    expect((await db.asset.findUniqueOrThrow({ where: { id: asset.id } })).customFields).toEqual({ intp12_cost_code: "FIN-7" });
  });
});

describe("asset groups", () => {
  it("add only assets the person may edit and count only what they can see", async () => {
    const g = await saveGroup(null, { name: `${P}Finance laptops` }, actor);
    await expect(saveGroup(null, { name: `${P}Finance laptops` }, actor)).rejects.toThrow(/Another group/);
    const mine = await createAsset({ name: `${P}Mine`, productId }, actor);
    const theirs = await createAsset({ name: `${P}Theirs`, productId }, otherActor);

    const r = await addToGroup(scoped(actor.id, "OWN"), g.id, [mine.id, theirs.id, mine.id], actor);
    expect(r).toEqual({ added: 1, already: 0, skipped: 1 });
    expect((await addToGroup(scoped(actor.id, "OWN"), g.id, [mine.id], actor)).already).toBe(1);
    await addToGroup(scoped(otherActor.id, "OWN"), g.id, [theirs.id], otherActor);

    const count = async (u: ScopedUser) => (await groupsWithCounts(u)).find((x) => x.id === g.id)?.count;
    expect(await count(scoped(actor.id, "OWN"))).toBe(1);
    expect(await count(scoped(actor.id, "ALL"))).toBe(2);

    await expect(removeFromGroup(scoped(actor.id, "OWN"), g.id, theirs.id, actor)).rejects.toThrow(/cannot change/);
    await removeFromGroup(scoped(actor.id, "OWN"), g.id, mine.id, actor);
    expect(await count(scoped(actor.id, "ALL"))).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: mine.id, action: { in: ["asset.grouped", "asset.ungrouped"] } } })).toBe(2);
  });
});

describe("project templates", () => {
  it("create milestones and tasks dated from the start, undated without one", async () => {
    const t = await db.projectTemplate.create({
      data: {
        name: `${P}Office move`,
        defaults: { title: `${P}Office move (template)`, estimatedHours: 40 },
        milestones: [{ title: "Lease signed", offsetDays: 0 }, { title: "Moved in", offsetDays: 30 }],
        tasks: [{ title: "Book movers", milestone: "Moved in", startOffsetDays: 20, durationDays: 3, estimatedHours: 2 }, { title: "Tell the staff" }],
      },
    });
    const pActor = { id: actor.id, name: actor.name, type: "user" as const };
    const p = await saveProject(null, { title: "", startDate: "2026-11-02" as never }, pActor, { templateId: t.id });
    expect(p).toMatchObject({ title: `${P}Office move (template)`, estimatedHours: 40, templateId: t.id });
    const ms = await db.projectMilestone.findMany({ where: { projectId: p.id }, orderBy: { sortOrder: "asc" } });
    expect(ms.map((m) => [m.title, m.dueDate?.toISOString().slice(0, 10)])).toEqual([
      ["Lease signed", "2026-11-02"],
      ["Moved in", "2026-12-02"],
    ]);
    const tasks = await db.projectTask.findMany({ where: { projectId: p.id }, orderBy: { sortOrder: "asc" } });
    expect(tasks[0]).toMatchObject({ title: "Book movers", milestoneId: ms[1].id, estimatedHours: 2 });
    expect(tasks[0].startDate?.toISOString().slice(0, 10)).toBe("2026-11-22");
    expect(tasks[0].dueDate?.toISOString().slice(0, 10)).toBe("2026-11-25");

    const undated = await saveProject(null, { title: `${P}No start` }, pActor, { templateId: t.id });
    expect(await db.projectMilestone.count({ where: { projectId: undated.id, dueDate: { not: null } } })).toBe(0);

    await db.projectTemplate.update({ where: { id: t.id }, data: { isActive: false } });
    await expect(saveProject(null, { title: `${P}refused` }, pActor, { templateId: t.id })).rejects.toThrow(/no longer available/);
  });
});
