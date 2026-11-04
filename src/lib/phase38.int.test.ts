// Phase 38: CI states, project statuses and project roles as Setup lists, and the rules on them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { linkCi, syncCis } from "@/lib/cmdb/links";
import { addRelationship, saveCi } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { LOOKUPS, PROTECTED_LOOKUPS } from "@/lib/lookups";
import { createProblem } from "@/lib/problems/service";
import { mergePermissions, normalizePermissions } from "@/lib/projects/permissions";
import { addMilestone } from "@/lib/projects/milestones";
import { projectAccess, projectWhereFor, saveProject, saveTask, seesMilestone, seesTask, setMember } from "@/lib/projects/service";
import type { Grant } from "@/lib/permissions";

const MARK = "@p38.int.test";
const P = "INTP38 ";

type Who = { id: string; name: string; type: "user" };
let admin: Who;
let bob: Who;
let carol: Who;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: problems.map((p) => p.id) } } });
  await db.problem.deleteMany({ where: { id: { in: problems.map((p) => p.id) } } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Ci", entityId: { in: cis.map((c) => c.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.ciState.deleteMany({ where: { name: { startsWith: P } } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: projects.map((p) => p.id) } } });
  await db.auditLog.deleteMany({ where: { entityType: "ProjectMilestone", entityId: { in: (await db.projectMilestone.findMany({ where: { projectId: { in: projects.map((p) => p.id) } }, select: { id: true } })).map((m) => m.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Project", entityId: { in: projects.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.projectStatus.deleteMany({ where: { name: { startsWith: P } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string) => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P38 ${n}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  admin = await mk("admin");
  bob = await mk("bob");
  carol = await mk("carol");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const scoped = (id: string, grants: Grant[], extra: object = {}) => ({ id, grants, groupIds: [], siteIds: [], ...extra });
/** A technician's usual project grants: view everything, edit their own. */
const techGrants: Grant[] = [
  { module: "projects", action: "view", scope: "OWN" },
  { module: "projects", action: "edit", scope: "OWN" },
];

describe("CI states", () => {
  it("start new CIs as Operational and refuse a state that is switched off", async () => {
    const type = await db.ciType.findFirstOrThrow({ where: { isActive: true } });
    const ci = await saveCi(null, { name: `${P}app`, ciTypeId: type.id }, admin);
    expect(ci.stateId).toBe("cistate_operational");
    const off = await db.ciState.create({ data: { name: `${P}parked`, isActive: false } });
    await expect(saveCi(ci.id, { name: `${P}app`, ciTypeId: type.id, stateId: off.id }, admin)).rejects.toThrow("Check the highlighted fields");
  });

  it("keep end-of-life CIs out of new relationships and links, but leave existing links alone", async () => {
    const type = await db.ciType.findFirstOrThrow({ where: { isActive: true } });
    const live = await saveCi(null, { name: `${P}server`, ciTypeId: type.id }, admin);
    const old = await saveCi(null, { name: `${P}old server`, ciTypeId: type.id }, admin);
    const rel = await db.relationshipType.findFirstOrThrow({ where: { isActive: true } });
    const problem = await createProblem({ title: `${P}slow app` }, admin);
    // Linked while in service...
    await db.$transaction((tx) => syncCis(tx, "problem", problem.id, [old.id]));
    await saveCi(old.id, { name: `${P}old server`, ciTypeId: type.id, stateId: "cistate_decommissioned" }, admin);
    // ...the link survives a save of the same set, but a new one is not made.
    await db.$transaction((tx) => syncCis(tx, "problem", problem.id, [old.id, live.id]));
    expect((await db.problemCi.findMany({ where: { problemId: problem.id } })).map((l) => l.ciId).sort()).toEqual([live.id, old.id].sort());
    const other = await createProblem({ title: `${P}another` }, admin);
    await db.$transaction((tx) => syncCis(tx, "problem", other.id, [old.id]));
    expect(await db.problemCi.count({ where: { problemId: other.id } })).toBe(0);
    await expect(linkCi("problem", other.id, old.id, admin, true)).rejects.toThrow("End-of-life");
    await expect(addRelationship(live.id, old.id, rel.id, admin)).rejects.toThrow("End-of-life");
  });

  it("are a protected Setup list that keeps an in-service state to start in", async () => {
    expect(PROTECTED_LOOKUPS.has("ci-states")).toBe(true);
    const validate = LOOKUPS["ci-states"].validate!;
    const others = await db.ciState.count({ where: { id: { not: "cistate_operational" }, isActive: true, type: "ACTIVE" } });
    expect(others).toBeGreaterThan(0);
    expect(await validate({ type: "ACTIVE", isActive: false }, "cistate_operational")).toBeNull();
    // Were it the only one, switching it off would be refused.
    await db.ciState.updateMany({ where: { id: { not: "cistate_operational" }, type: "ACTIVE", isActive: true }, data: { isActive: false } });
    try {
      expect(await validate({ type: "ACTIVE", isActive: false }, "cistate_operational")).toMatchObject({ type: expect.any(String) });
    } finally {
      await db.ciState.updateMany({ where: { systemKey: { in: ["non_operational", "maintenance", "planned"] } }, data: { isActive: true } });
    }
  });
});

describe("project statuses", () => {
  it("start projects Open and set the actual dates as the status moves", async () => {
    const p = await saveProject(null, { title: `${P}Rollout` }, admin);
    expect(p.statusId).toBe("pstatus_open");
    expect(p.actualStart).toBeNull();
    const started = await saveProject(p.id, { title: `${P}Rollout`, statusId: "pstatus_in_progress" }, admin);
    expect(started.actualStart).not.toBeNull();
    const closed = await saveProject(p.id, { title: `${P}Rollout`, statusId: "pstatus_closed" }, admin);
    expect(closed.actualEnd).not.toBeNull();
    // Reopened, it keeps its actual end unless its settings clear it (Phase 147).
    const back = await saveProject(p.id, { title: `${P}Rollout`, statusId: "pstatus_on_hold" }, admin);
    expect(back.actualEnd).toEqual(closed.actualEnd);
    // Canceled closes a project without an actual end, and does not start one.
    const never = await saveProject(null, { title: `${P}Never`, statusId: "pstatus_canceled" }, admin);
    expect(never).toMatchObject({ actualStart: null, actualEnd: null });
    // A custom completed status finishes the project like Closed.
    const done = await db.projectStatus.create({ data: { name: `${P}Delivered`, statusType: "COMPLETED" } });
    const delivered = await saveProject(p.id, { title: `${P}Rollout`, statusId: done.id }, admin);
    expect(delivered.actualEnd).not.toBeNull();
  });

  it("refuse a status that is switched off, and keep Open pending", async () => {
    const off = await db.projectStatus.create({ data: { name: `${P}Parked`, isActive: false } });
    await expect(saveProject(null, { title: `${P}Parked`, statusId: off.id }, admin)).rejects.toThrow("Check the highlighted fields");
    const validate = LOOKUPS["project-statuses"].validate!;
    expect(await validate({ statusType: "COMPLETED", isActive: true }, "pstatus_open")).toMatchObject({ statusType: expect.any(String) });
    expect(await validate({ statusType: "PENDING", isActive: true }, "pstatus_canceled")).toMatchObject({ statusType: expect.any(String) });
    expect(PROTECTED_LOOKUPS.has("project-statuses")).toBe(true);
  });
});

describe("project roles", () => {
  it("tidy a grid: full control means everything, any right means view", () => {
    expect(normalizePermissions({ tasks: { full: true } }).tasks).toEqual({ full: true, view: true, add: true, edit: true, delete: true });
    expect(normalizePermissions({ milestones: { edit: true } }).milestones).toMatchObject({ view: true, edit: true, full: false });
    expect(mergePermissions([{ tasks: { view: true } }, { tasks: { edit: true } }]).tasks).toMatchObject({ view: true, edit: true, add: false });
  });

  it("decide what each member may do, capped by their Setup role", async () => {
    const p = await saveProject(null, { title: `${P}Office move` }, admin);
    const asBob = scoped(bob.id, techGrants);
    // Not a member: nothing at OWN scope.
    expect(await projectAccess(asBob, p.id)).toBeNull();

    await setMember(p.id, bob.id, "prole_member", admin);
    expect(await projectAccess(asBob, p.id)).toMatchObject({ projects: { view: true, edit: false }, milestones: { add: false }, tasks: { add: true, edit: true, delete: false }, manageMembers: false, limit: null });
    expect(await db.project.count({ where: { AND: [projectWhereFor(asBob, "edit")!, { id: p.id }] } })).toBe(0);

    await setMember(p.id, bob.id, "prole_stakeholder", admin);
    expect(await projectAccess(asBob, p.id)).toMatchObject({ projects: { edit: false }, tasks: { add: false, edit: false } });

    await setMember(p.id, bob.id, "prole_manager", admin);
    expect(await projectAccess(asBob, p.id)).toMatchObject({ projects: { edit: true, delete: false }, manageMembers: true });
    expect(await db.project.count({ where: { AND: [projectWhereFor(asBob, "edit")!, { id: p.id }] } })).toBe(1);
    // Without an edit grant in Setup, even a project manager role only views.
    expect(await projectAccess(scoped(bob.id, [techGrants[0]]), p.id)).toMatchObject({ projects: { edit: false }, tasks: { edit: false }, manageMembers: false });
    // The owner keeps full control whatever role they hold.
    expect(await projectAccess(scoped(admin.id, techGrants), p.id)).toMatchObject({ projects: { edit: true }, milestones: { add: true }, manageMembers: true });
  });

  it("let a team leader see and change only the milestones they own", async () => {
    const p = await saveProject(null, { title: `${P}Network` }, admin);
    await setMember(p.id, carol.id, "prole_leader", admin);
    await addMilestone(p.id, `${P}Carol's`, null, admin, carol.id);
    await addMilestone(p.id, `${P}Someone else's`, null, admin);
    const [mine, theirs] = await Promise.all([
      db.projectMilestone.findFirstOrThrow({ where: { projectId: p.id, ownerId: carol.id } }),
      db.projectMilestone.findFirstOrThrow({ where: { projectId: p.id, ownerId: null } }),
    ]);
    await saveTask(p.id, null, { title: `${P}in mine`, milestoneId: mine.id }, admin);
    await saveTask(p.id, null, { title: `${P}in theirs`, milestoneId: theirs.id }, admin);
    const access = (await projectAccess(scoped(carol.id, techGrants), p.id))!;
    expect(access.limit).toBe("milestones");
    expect(access.milestones.edit).toBe(true);
    expect(seesMilestone(access, carol.id, mine)).toBe(true);
    expect(seesMilestone(access, carol.id, theirs)).toBe(false);
    const tasks = await db.projectTask.findMany({ where: { projectId: p.id }, include: { milestone: { select: { ownerId: true } } } });
    expect(tasks.filter((t) => seesTask(access, carol.id, t)).map((t) => t.title)).toEqual([`${P}in mine`]);
    // A milestone's owner must be a member.
    await expect(addMilestone(p.id, `${P}stranger's`, null, admin, bob.id)).rejects.toThrow("Check the highlighted fields");
  });

  it("give holders of an all-projects role every project", async () => {
    const p = await saveProject(null, { title: `${P}Data centre` }, admin);
    const q = await saveProject(null, { title: `${P}Elsewhere` }, admin);
    await setMember(p.id, bob.id, "prole_admin", admin);
    const ctx = (await loadUserContext(bob.id))!;
    expect(ctx.projectWide?.projects.edit).toBe(true);
    const asBob = { ...ctx, grants: techGrants };
    expect(await db.project.count({ where: { AND: [projectWhereFor(asBob, "view")!, { id: q.id }] } })).toBe(1);
    expect(await projectAccess(asBob, q.id)).toMatchObject({ projects: { edit: true }, limit: null });
    // Only while they hold it.
    await setMember(p.id, bob.id, "prole_member", admin);
    expect((await loadUserContext(bob.id))!.projectWide).toBeNull();
  });
});
