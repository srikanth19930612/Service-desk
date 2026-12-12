// Phase 369: standard dashboard layouts set for everyone, a role or a technician group. Without a
// layout of their own a person gets their group's, else their role's, else everyone's, else the
// built-in one; among several groups (or roles) the lowest rank applies, then the name. Each layout
// is per dashboard, keeps only that dashboard's widgets, and goes with its role or group.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { layoutFor, listDefaults, moveDefault, pickDefault, saveDefault, standardFor, startingLayout, targetOf, deleteDefault, parseTarget } from "@/lib/dashboard-defaults";
import { DASHBOARDS, withLayout, type LayoutItem } from "@/lib/dashboard-layout";
import { db } from "@/lib/db";

const MARK = "P369 int";
const D = "problems" as const;
let admin = { id: "" };
let both = { id: "", groupIds: [] as string[] };
let roleOnly = { id: "", groupIds: [] as string[] };
let nobody = { id: "", groupIds: [] as string[] };
let roleA = { id: "" };
let roleB = { id: "" };
let groupA = { id: "" };
let groupB = { id: "" };
let keptEveryone: { layout: unknown } | null = null;

const L = (...keys: string[]): LayoutItem[] => keys.map((key) => ({ key, size: "half" }) as LayoutItem);

async function clear() {
  await db.dashboardDefault.deleteMany({ where: { dashboard: D, OR: [{ target: "everyone" }, { role: { name: { startsWith: MARK } } }, { group: { name: { startsWith: MARK } } }] } });
}

beforeAll(async () => {
  keptEveryone = await db.dashboardDefault.findUnique({ where: { dashboard_target: { dashboard: D, target: "everyone" } }, select: { layout: true } });
  await db.user.deleteMany({ where: { email: { endsWith: "@p369.int.test" } } });
  await db.role.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: MARK } } });
  admin = await db.user.create({ data: { email: "admin@p369.int.test", name: `${MARK} admin`, userType: "TECHNICIAN" } });
  // Role B is made first, so ranks and names disagree: the rank must win.
  roleB = await db.role.create({ data: { name: `${MARK} role B` } });
  roleA = await db.role.create({ data: { name: `${MARK} role A` } });
  groupB = await db.technicianGroup.create({ data: { name: `${MARK} group B` } });
  groupA = await db.technicianGroup.create({ data: { name: `${MARK} group A` } });
  const u1 = await db.user.create({ data: { email: "both@p369.int.test", name: `${MARK} both`, userType: "TECHNICIAN" } });
  const u2 = await db.user.create({ data: { email: "role@p369.int.test", name: `${MARK} role`, userType: "TECHNICIAN" } });
  const u3 = await db.user.create({ data: { email: "nobody@p369.int.test", name: `${MARK} nobody`, userType: "TECHNICIAN" } });
  await db.userRole.createMany({ data: [{ userId: u1.id, roleId: roleA.id }, { userId: u1.id, roleId: roleB.id }, { userId: u2.id, roleId: roleA.id }] });
  await db.technicianGroupMember.createMany({ data: [{ userId: u1.id, groupId: groupA.id }, { userId: u1.id, groupId: groupB.id }] });
  both = { id: u1.id, groupIds: [groupA.id, groupB.id] };
  roleOnly = { id: u2.id, groupIds: [] };
  nobody = { id: u3.id, groupIds: [] };
});

beforeEach(clear);

afterAll(async () => {
  await clear();
  if (keptEveryone) await db.dashboardDefault.create({ data: { dashboard: D, target: "everyone", layout: keptEveryone.layout as never } });
  await db.user.deleteMany({ where: { email: { endsWith: "@p369.int.test" } } });
  await db.role.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: MARK } } });
});

const keysOf = (l: LayoutItem[]) => l.map((i) => i.key);

describe("which standard layout applies", () => {
  it("the built-in one when none is set, everyone's once set, and one's own above all", async () => {
    expect(await standardFor(nobody, D)).toEqual({ layout: DASHBOARDS[D].standard, source: { kind: "builtin" } });
    await saveDefault(admin, D, { kind: "everyone" }, L("prb-by-priority", "prb-overview"));
    expect(await standardFor(nobody, D)).toEqual({ layout: L("prb-by-priority", "prb-overview"), source: { kind: "everyone" } });
    // Another dashboard is not touched.
    expect((await standardFor(nobody, "changes")).source).toEqual({ kind: "builtin" });
    const own = withLayout(null, D, L("prb-no-update"));
    expect(await layoutFor(nobody, own, D)).toEqual({ layout: L("prb-no-update"), source: { kind: "own" } });
    // Their own layout of another dashboard does not hide the standard one here.
    expect((await layoutFor(nobody, withLayout(null, "changes", L("chg-overview")), D)).source).toEqual({ kind: "everyone" });
  });

  it("a role's above everyone's; a group's above a role's", async () => {
    await saveDefault(admin, D, { kind: "everyone" }, L("prb-overview"));
    await saveDefault(admin, D, { kind: "role", id: roleA.id }, L("prb-by-category"));
    expect((await standardFor(roleOnly, D)).source).toEqual({ kind: "role", name: `${MARK} role A` });
    expect(keysOf((await standardFor(roleOnly, D)).layout)).toEqual(["prb-by-category"]);
    expect((await standardFor(nobody, D)).source).toEqual({ kind: "everyone" });
    await saveDefault(admin, D, { kind: "group", id: groupB.id }, L("prb-by-impact"));
    expect((await standardFor(both, D)).source).toEqual({ kind: "group", name: `${MARK} group B` });
    expect((await standardFor(roleOnly, D)).source).toEqual({ kind: "role", name: `${MARK} role A` });
  });

  it("among several roles the lowest rank applies, then the name; the order can be changed", async () => {
    await saveDefault(admin, D, { kind: "role", id: roleB.id }, L("prb-by-urgency"));
    await saveDefault(admin, D, { kind: "role", id: roleA.id }, L("prb-by-category"));
    // B was set first, so it has the lower rank and applies, though A comes first by name.
    expect((await standardFor(both, D)).source).toEqual({ kind: "role", name: `${MARK} role B` });
    const a = (await listDefaults(D)).find((r) => r.target === targetOf({ kind: "role", id: roleA.id }))!;
    await moveDefault(admin, a.id, "up");
    expect((await standardFor(both, D)).source).toEqual({ kind: "role", name: `${MARK} role A` });
    expect((await listDefaults(D)).filter((r) => r.kind === "role").map((r) => r.name)).toEqual([`${MARK} role A`, `${MARK} role B`]);
    // Moving the first one up changes nothing.
    await moveDefault(admin, a.id, "up");
    expect((await standardFor(both, D)).source).toEqual({ kind: "role", name: `${MARK} role A` });
    // The same rank: the name decides.
    await db.dashboardDefault.updateMany({ where: { dashboard: D, roleId: { in: [roleA.id, roleB.id] } }, data: { rank: 5 } });
    expect((await standardFor(both, D)).source).toEqual({ kind: "role", name: `${MARK} role A` });
  });

  it("among several groups the same, and saving again keeps the place", async () => {
    await saveDefault(admin, D, { kind: "group", id: groupB.id }, L("prb-by-impact"));
    await saveDefault(admin, D, { kind: "group", id: groupA.id }, L("prb-by-priority"));
    expect((await standardFor(both, D)).source).toEqual({ kind: "group", name: `${MARK} group B` });
    await saveDefault(admin, D, { kind: "group", id: groupB.id }, L("prb-by-closure"));
    expect(await standardFor(both, D)).toEqual({ layout: L("prb-by-closure"), source: { kind: "group", name: `${MARK} group B` } });
  });

  it("a stored layout left with none of the dashboard's widgets is passed over", () => {
    const row = (target: string, layout: unknown, rank = 0) => ({ target, layout, rank, role: target.startsWith("role:") ? { name: target } : null, group: target.startsWith("group:") ? { name: target } : null });
    expect(pickDefault([row("group:x", [{ key: "overdue" }]), row("role:y", [{ key: "prb-overview", size: "full" }]), row("everyone", [])], D)).toEqual({
      layout: [{ key: "prb-overview", size: "full" }],
      source: { kind: "role", name: "role:y" },
    });
    expect(pickDefault([row("everyone", "nonsense")], D)).toBeNull();
  });
});

describe("setting them", () => {
  it("is refused for a role that is gone or with no widget, and is recorded", async () => {
    expect(await saveDefault(admin, D, { kind: "role", id: "nope" }, L("prb-overview"))).toEqual({ error: "That role or group no longer exists." });
    expect(await saveDefault(admin, D, { kind: "everyone" }, [])).toEqual({ error: "Keep at least one widget on the dashboard." });
    expect(await db.dashboardDefault.count({ where: { dashboard: D, target: "everyone" } })).toBe(0);
    const since = new Date();
    await saveDefault(admin, D, { kind: "role", id: roleA.id }, L("prb-overview"));
    const row = (await listDefaults(D)).find((r) => r.roleId === roleA.id)!;
    expect(row.updatedById).toBe(admin.id);
    const logged = await db.auditLog.findFirst({ where: { entityType: "DashboardDefault", entityId: row.id, createdAt: { gte: since } } });
    expect(logged?.action).toBe("create");
    await deleteDefault(admin, row.id);
    expect(await db.auditLog.count({ where: { entityType: "DashboardDefault", entityId: row.id, action: "delete" } })).toBe(1);
    expect((await standardFor(roleOnly, D)).source).toEqual({ kind: "builtin" });
  });

  it("goes when its role or group is deleted", async () => {
    const role = await db.role.create({ data: { name: `${MARK} role gone` } });
    await saveDefault(admin, D, { kind: "role", id: role.id }, L("prb-overview"));
    await db.role.delete({ where: { id: role.id } });
    expect(await db.dashboardDefault.count({ where: { target: `role:${role.id}` } })).toBe(0);
  });

  it("the editor starts from the audience's layout, else everyone's, else the built-in one", async () => {
    expect(await startingLayout(D, { kind: "group", id: groupA.id })).toEqual(DASHBOARDS[D].standard);
    await saveDefault(admin, D, { kind: "everyone" }, L("prb-by-closure"));
    expect(await startingLayout(D, { kind: "group", id: groupA.id })).toEqual(L("prb-by-closure"));
    await saveDefault(admin, D, { kind: "group", id: groupA.id }, L("prb-by-impact"));
    expect(await startingLayout(D, { kind: "group", id: groupA.id })).toEqual(L("prb-by-impact"));
  });

  it("reads only well-formed audiences", () => {
    expect(parseTarget("everyone")).toEqual({ kind: "everyone" });
    expect(parseTarget("group:abc_1")).toEqual({ kind: "group", id: "abc_1" });
    for (const bad of ["", "all", "role:", "group:a b", "user:x", "role:" + "x".repeat(41), 7]) expect(parseTarget(bad)).toBeNull();
  });
});
