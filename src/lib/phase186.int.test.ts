// Phase 186: a project template's Members and Settings, task owners and task dependencies, as in
// the reference: a project made from the template starts with the members in their roles (the
// manager keeps the manager role, switched-off accounts are left out, a switched-off role gives
// way to the default one), the rules as they are, the owners who are members, and the waits.
// "Copy as project template" carries the same things back.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProjectAsTemplate } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { readRules } from "@/lib/projects/rules";
import { defaultMemberRoleId, managerRoleId, saveProject, type Actor } from "@/lib/projects/service";
import { bulkTemplateMembers, setTemplateMember, setTemplateRule, templateMembers } from "@/lib/projects/template-members";
import { templateTasks } from "@/lib/projects/templates";

const MARK = "@p186.int.test";
const P = "INTP186 ";
const who = {} as Record<"admin" | "ana" | "ben" | "cy" | "dee" | "eve" | "fay", Actor & { email: string }>;
let templateId = "";
let lead = "";
let doer = "";
let old = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const templates = await db.projectTemplate.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const ids = [...projects.map((p) => p.id), ...templates.map((t) => t.id)];
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.projectTemplate.deleteMany({ where: { id: { in: templates.map((t) => t.id) } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const ops = (o: Partial<Record<"view" | "add" | "edit" | "delete" | "full", boolean>>) => ({ view: false, add: false, edit: false, delete: false, full: false, ...o });
const role = (name: string) => db.projectRole.create({ data: { name: `${P}${name}`, visibility: "PROJECTS", permissions: { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({ view: true, edit: true }) } } });
const roleOf = async (projectId: string, userId: string) => (await db.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } }, select: { roleId: true } }))?.roleId ?? null;

beforeAll(async () => {
  await cleanup();
  for (const n of ["admin", "ana", "ben", "cy", "dee", "eve", "fay"] as const) {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P186 ${n}`, userType: "TECHNICIAN" } });
    who[n] = { id: u.id, name: u.name, type: "user", email: u.email };
  }
  lead = (await role("Lead")).id;
  doer = (await role("Doer")).id;
  old = (await role("Old")).id;
  templateId = (await db.projectTemplate.create({ data: { name: `${P}Office move`, defaults: { title: `${P}Office move` } } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a project template's members", () => {
  it("are added in a role, change role, and need an active person and role", async () => {
    await setTemplateMember(templateId, who.ana.id, doer, who.admin.id);
    await setTemplateMember(templateId, who.ana.id, lead, who.admin.id);
    expect((await templateMembers(templateId)).map((m) => [m.user.name, m.role.name])).toEqual([["P186 ana", `${P}Lead`]]);
    await db.user.update({ where: { id: who.eve.id }, data: { isActive: false } });
    await expect(setTemplateMember(templateId, who.eve.id, doer, who.admin.id)).rejects.toMatchObject({ fieldErrors: { userId: ["This account is switched off."] } });
    await db.projectRole.update({ where: { id: old }, data: { isActive: false } });
    await expect(setTemplateMember(templateId, who.ben.id, old, who.admin.id)).rejects.toMatchObject({ fieldErrors: { roleId: ["Choose an active role."] } });
    await db.projectRole.update({ where: { id: old }, data: { isActive: true } });
    expect(await db.auditLog.count({ where: { entityType: "ProjectTemplate", entityId: templateId, changes: { path: ["memberSet"], equals: `P186 ana (${P}Lead)` } } })).toBe(1);
  });

  it("removed take their template tasks' ownership with them", async () => {
    await setTemplateMember(templateId, who.eve.id, null, who.admin.id); // not a member: nothing to do
    await setTemplateMember(templateId, who.cy.id, doer, who.admin.id);
    await db.projectTemplate.update({ where: { id: templateId }, data: { tasks: [{ title: "Pack", owner: who.cy.id }, { title: "Label", owner: who.ana.id }] } });
    expect(await setTemplateMember(templateId, who.cy.id, null, who.admin.id)).toEqual({ dropped: 1 });
    const t = await db.projectTemplate.findUniqueOrThrow({ where: { id: templateId }, select: { tasks: true } });
    expect(templateTasks(t.tasks).map((x) => x.owner)).toEqual([null, who.ana.id]);
  });

  it("can be removed or given a role together; non-members are skipped", async () => {
    await setTemplateMember(templateId, who.ben.id, doer, who.admin.id);
    await setTemplateMember(templateId, who.dee.id, doer, who.admin.id);
    expect(await bulkTemplateMembers(templateId, [who.ben.id, who.dee.id, who.eve.id], "role", old, who.admin.id)).toEqual({ ok: true, message: "2 member(s) given the role. 1 could not be given it." });
    expect(await bulkTemplateMembers(templateId, [], "delete", null, who.admin.id)).toEqual({ error: "Select at least one member." });
    expect(await bulkTemplateMembers(templateId, [who.ben.id], "role", null, who.admin.id)).toEqual({ error: "Choose the project role." });
    expect(await bulkTemplateMembers(templateId, [who.dee.id], "delete", null, who.admin.id)).toMatchObject({ ok: true, message: "1 member(s) removed." });
    await setTemplateMember(templateId, who.dee.id, old, who.admin.id);
    await setTemplateMember(templateId, who.ben.id, doer, who.admin.id);
  });

  it("hold their role: the database refuses to delete it", async () => {
    await expect(db.projectRole.delete({ where: { id: old } })).rejects.toThrow();
    const r = await db.projectRole.findUniqueOrThrow({ where: { id: old }, include: { _count: { select: { members: true, templateMembers: true } } } });
    expect(r._count.templateMembers).toBe(1);
  });
});

describe("a project template's settings", () => {
  it("turn on and off, one at a time, with Auto-close and Prevent closure excluding each other", async () => {
    await setTemplateRule(templateId, "autoClose", true, who.admin.id);
    const next = await setTemplateRule(templateId, "preventOpenClosure", true, who.admin.id);
    expect([next.autoClose, next.preventOpenClosure]).toEqual([false, true]);
    await setTemplateRule(templateId, "preventOpenClosure", false, who.admin.id);
    await setTemplateRule(templateId, "strict", true, who.admin.id);
    await setTemplateRule(templateId, "aggregateEffort", true, who.admin.id);
    const t = await db.projectTemplate.findUniqueOrThrow({ where: { id: templateId }, select: { settings: true } });
    expect(Object.entries(readRules(t.settings)).flatMap(([k, v]) => (v ? [k] : []))).toEqual(["strict", "aggregateEffort"]);
    expect(await db.auditLog.count({ where: { entityId: templateId, changes: { path: ["setting"], equals: "Turned on: Prevent closure with open child entities. Turned off: Auto-close child entities" } } })).toBe(1);
  });

  it("keep both of two switches turned on at the same moment", async () => {
    await Promise.all([setTemplateRule(templateId, "restrictCompleted", true, who.admin.id), setTemplateRule(templateId, "clearActualEndOnReopen", true, who.admin.id)]);
    const t = await db.projectTemplate.findUniqueOrThrow({ where: { id: templateId }, select: { settings: true } });
    expect(readRules(t.settings)).toMatchObject({ restrictCompleted: true, clearActualEndOnReopen: true, strict: true, aggregateEffort: true });
    await Promise.all([setTemplateRule(templateId, "restrictCompleted", false, who.admin.id), setTemplateRule(templateId, "clearActualEndOnReopen", false, who.admin.id)]);
  });
});

describe("a project made from the template", () => {
  let projectId = "";
  beforeAll(async () => {
    // The manager is also a template member; cy's account is switched off; dee's role is switched off.
    await setTemplateMember(templateId, who.admin.id, doer, who.admin.id);
    await setTemplateMember(templateId, who.cy.id, doer, who.admin.id);
    await db.user.update({ where: { id: who.cy.id }, data: { isActive: false } });
    await db.projectRole.update({ where: { id: old }, data: { isActive: false } });
    await db.projectTemplate.update({
      where: { id: templateId },
      data: {
        milestones: [{ title: "Moved", offsetDays: 10 }],
        tasks: [
          { title: "Plan", owner: who.ben.id, startOffsetDays: 0, durationDays: 2, estimatedHours: 4 },
          { title: "Pack", milestone: "Moved", owner: who.cy.id, after: [0], estimatedHours: 6 },
          { title: "Unpack", milestone: "Moved", owner: "nobody", after: [1, 0] },
        ],
      },
    });
    projectId = (await saveProject(null, { title: `${P}Office move`, ownerId: who.admin.id, startDate: new Date("2026-12-01T00:00:00Z") }, who.admin, { templateId })).id;
  });

  it("starts with the members in their roles: the manager stays manager, switched-off people are left out", async () => {
    expect(await roleOf(projectId, who.admin.id)).toBe(await managerRoleId(db));
    expect(await roleOf(projectId, who.ana.id)).toBe(lead);
    expect(await roleOf(projectId, who.ben.id)).toBe(doer);
    expect(await roleOf(projectId, who.dee.id)).toBe(await defaultMemberRoleId());
    expect(await roleOf(projectId, who.cy.id)).toBeNull();
    expect(await db.auditLog.count({ where: { entityId: projectId, action: "project.member_set" } })).toBe(3);
  });

  it("tells each member added, as the Members tab does", async () => {
    const row = await db.notificationTemplate.findUnique({ where: { event: "project.member.added" }, select: { enabled: true } });
    const people = new Set([who.ana.email, who.ben.email, who.cy.email, who.dee.email]);
    const sent = await db.emailMessage.findMany({ where: { entityId: projectId }, select: { toAddresses: true } });
    const to = sent.flatMap((m) => m.toAddresses).filter((a) => people.has(a)).sort();
    expect(to).toEqual(row && !row.enabled ? [] : [who.ana.email, who.ben.email, who.dee.email].sort());
  });

  it("takes the rules as they are, Strict included, and adds up the effort", async () => {
    const p = await db.project.findUniqueOrThrow({ where: { id: projectId }, select: { settings: true, estimatedHours: true } });
    expect(readRules(p.settings)).toMatchObject({ strict: true, aggregateEffort: true, autoClose: false });
    expect(p.estimatedHours).toBe(10);
  });

  it("gives tasks the owners who are members, and the same waits", async () => {
    const tasks = await db.projectTask.findMany({ where: { projectId }, orderBy: { sortOrder: "asc" }, select: { id: true, title: true, ownerId: true, startDate: true, milestone: { select: { title: true } } } });
    expect(tasks.map((t) => [t.title, t.ownerId, t.milestone?.title ?? null])).toEqual([
      ["Plan", who.ben.id, null],
      ["Pack", null, "Moved"],
      ["Unpack", null, "Moved"],
    ]);
    expect(tasks[0].startDate?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    const links = await db.projectTaskLink.findMany({ where: { taskId: { in: tasks.map((t) => t.id) } }, select: { taskId: true, dependsOnId: true } });
    const title = new Map(tasks.map((t) => [t.id, t.title]));
    expect(links.map((l) => `${title.get(l.taskId)} <- ${title.get(l.dependsOnId)}`).sort()).toEqual(["Pack <- Plan", "Unpack <- Pack", "Unpack <- Plan"]);
  });

  it("is copied back as a template with its members, owners, waits and rules", async () => {
    // Not carried over: a member on the bench (ben), one whose account is switched off (eve) and one
    // holding a role switched off since (fay). A task owned by a member who is carried (ana) keeps her.
    await db.projectMember.update({ where: { projectId_userId: { projectId, userId: who.ben.id } }, data: { isActive: false } });
    await db.projectMember.create({ data: { projectId, userId: who.eve.id, roleId: doer } });
    await db.projectMember.create({ data: { projectId, userId: who.fay.id, roleId: old } });
    await db.projectTask.updateMany({ where: { projectId, title: "Unpack" }, data: { ownerId: who.ana.id } });
    await db.projectTask.updateMany({ where: { projectId, title: "Pack" }, data: { ownerId: who.fay.id } });
    const copy = await saveProjectAsTemplate(projectId, `${P}Copied move`, who.admin);
    const members = await templateMembers(copy.id);
    const dee = await defaultMemberRoleId();
    expect(members.map((m) => [m.user.name, m.role.id]).sort()).toEqual(
      [
        ["P186 admin", await managerRoleId(db)],
        ["P186 ana", lead],
        ["P186 dee", dee],
      ].sort(),
    );
    const t = await db.projectTemplate.findUniqueOrThrow({ where: { id: copy.id }, select: { tasks: true, settings: true } });
    // ben (Plan) and fay (Pack) are not carried, so their tasks have no owner in the copy; ana keeps Unpack.
    expect(templateTasks(t.tasks).map((x) => [x.title, x.owner, x.after])).toEqual([
      ["Plan", null, []],
      ["Pack", null, [0]],
      ["Unpack", who.ana.id, [0, 1]],
    ]);
    expect(readRules(t.settings)).toMatchObject({ strict: true, aggregateEffort: true });
  });
});
