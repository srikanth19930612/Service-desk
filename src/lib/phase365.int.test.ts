// Phase 365: project members see their projects in the portal. A requester who is an active
// member of a project that is not in the trash has a list of their projects and a read-only page
// each. Their project role decides how much shows, by the console's own rule (accessFrom): the
// project always, milestones and tasks only with view on them, narrowed to their own where the
// role's visibility says so. Everything is read by membership: no membership, a member on the
// bench, a project in the trash and someone else's project all read as none. The console stays
// closed to them: its layout turns them away and its project actions refuse them.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import ConsoleLayout from "@/app/(console)/layout";
import { deleteTaskAction, memberAction, milestoneAction, removeMemberAction, saveProjectAction, setProjectClosedAction, taskAction, trashProjectAction } from "@/app/(console)/projects/actions";
import { bulkMemberAction } from "@/app/(console)/projects/member-actions";
import { bulkMilestoneAction } from "@/app/(console)/projects/milestone-actions";
import { bulkTaskAction } from "@/app/(console)/projects/task-actions";
import PortalProjectPage from "@/app/portal/projects/[number]/page";
import PortalProjectsPage from "@/app/portal/projects/page";
import { hashToken } from "@/lib/auth/session-token";
import { loadUserContext, type CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { isProjectMember, myProject, myProjects, myProjectsWhere, showsProjectsTab } from "@/lib/portal-projects";
import { addMilestone } from "@/lib/projects/milestones";
import { accessFrom, MEMBER_VIEW_ONLY, projectAccess, projectWhereFor, saveProject, saveTask, setMember, setMemberStatus, trashProject, type Actor } from "@/lib/projects/service";
import { getSetting, SETTINGS } from "@/lib/settings";

// The pages and actions read the signed-in person from the session cookie. Here the test hands
// over the cookie of a real session row, so the real session check runs, and a redirect or a
// "not found" is thrown to be read.
const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
// The console's frame is not drawn here: the layout's own check is what is read.
vi.mock("@/components/console-shell", () => ({ ConsoleShell: () => null }));

const MARK = "@p365.int.test";
const P = "INTP365 ";
const TABS = ["requests", "projects"];
// admin: the project manager. tess: a technician member. The rest are requesters: ana a
// Stakeholder, ben with a role without tasks, cy sees his own tasks, dee her own milestones,
// eve goes on the bench, max holds the "all projects" admin role, fay is no member at all.
type Person = "admin" | "tess" | "ana" | "ben" | "cy" | "dee" | "eve" | "max" | "fay";
const tokens: Record<string, string> = {};
const ids = {} as Record<Person, string>;
const names = {} as Record<Person, string>;
let actor: Actor;
let move = { id: "", number: 0 };
let other = { id: "", number: 0 };
let missing = 0;
let prefix = "";
const m = { pack: "", unpack: "" };
const t = { label: "", van: "", lease: "" };

const signedInAs = (key: Person | "nobody") => (jar.token = key === "nobody" ? "" : tokens[key]);
const me = async (key: Person): Promise<CurrentUser> => (await loadUserContext(ids[key]))!;
const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const one of Array.isArray(v) ? v : [v]) f.append(k, one);
  return f;
};
const thrown = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return "RENDERED";
  } catch (err) {
    return (err as Error).message;
  }
};
const openPage = (who: Person | "nobody", number: number | string) => {
  signedInAs(who);
  return thrown(() => PortalProjectPage({ params: Promise.resolve({ number: String(number) }), searchParams: Promise.resolve({}) }));
};
const openList = (who: Person | "nobody") => {
  signedInAs(who);
  return thrown(() => PortalProjectsPage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }));
};
const all = { skip: 0, take: 50 };
const titles = async (who: Person) => (await myProjects(await me(who), all)).rows.map((p) => p.title);
const ops = (o: Partial<Record<"view" | "add" | "edit" | "delete" | "full", boolean>>) => ({ view: false, add: false, edit: false, delete: false, full: false, ...o });
const EVERYTHING = ops({ view: true, add: true, edit: true, delete: true, full: true });

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const pids = (await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: pids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.projectRole.deleteMany({ where: { name: { startsWith: P } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const role = async (name: string) => (await db.role.findUniqueOrThrow({ where: { name } })).id;
  const make = async (key: Person, userType: "TECHNICIAN" | "REQUESTER", roleName: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P365 ${key}`, userType, roles: { create: { roleId: await role(roleName) } } } });
    tokens[key] = `p365-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    ids[key] = u.id;
    names[key] = u.name;
  };
  await make("admin", "TECHNICIAN", "Administrator");
  await make("tess", "TECHNICIAN", "Technician");
  for (const key of ["ana", "ben", "cy", "dee", "eve", "max", "fay"] as const) await make(key, "REQUESTER", "Requester");
  actor = { id: ids.admin, name: names.admin, type: "user" };
  prefix = (await getSetting("operations")).projectPrefix;

  const p = await saveProject(
    null,
    { title: `${P}Office move`, description: "Everyone moves to the fourth floor.", code: "OM-365", ownerId: ids.admin, startDate: "2031-02-03", endDate: "2031-06-30", estimatedCost: 98765, estimatedHours: 4321 },
    actor,
  );
  move = { id: p.id, number: p.number };
  const o = await saveProject(null, { title: `${P}Other project`, ownerId: ids.admin }, actor);
  other = { id: o.id, number: o.number };
  missing = o.number + 5000;

  const builtIn = async (systemKey: string) => (await db.projectRole.findUniqueOrThrow({ where: { systemKey } })).id;
  const custom = async (name: string, visibility: "PROJECTS" | "MILESTONES" | "TASKS", permissions: object) => (await db.projectRole.create({ data: { name: `${P}${name}`, visibility, permissions } })).id;
  const noTasks = await custom("No tasks", "PROJECTS", { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({}) });
  const ownTasks = await custom("Own tasks", "TASKS", { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({ view: true, edit: true }) });
  const ownMilestones = await custom("Own milestones", "MILESTONES", { projects: ops({ view: true }), milestones: EVERYTHING, tasks: EVERYTHING });
  const viewer = await custom("Viewer", "PROJECTS", { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({ view: true }) });
  // Ana is added in a test below, through the console's own action.
  await setMember(move.id, ids.ben, noTasks, actor);
  await setMember(move.id, ids.cy, ownTasks, actor);
  await setMember(move.id, ids.dee, ownMilestones, actor);
  await setMember(move.id, ids.eve, viewer, actor);
  await setMember(move.id, ids.max, await builtIn("admin"), actor);
  await setMember(move.id, ids.tess, viewer, actor);
  await setMember(other.id, ids.ben, viewer, actor);

  m.pack = (await addMilestone(move.id, `${P}Pack`, new Date("2031-03-01T00:00:00Z"), actor, ids.dee)).id;
  m.unpack = (await addMilestone(move.id, `${P}Unpack`, new Date("2031-06-01T00:00:00Z"), actor, ids.admin)).id;
  const binned = await addMilestone(move.id, `${P}Binned milestone`, null, actor);
  t.van = (await saveTask(move.id, null, { title: `${P}Hire a van`, ownerId: ids.cy, milestoneId: m.unpack, startDate: "2031-05-02", dueDate: "2031-05-03", estimatedHours: 7 }, actor)).id;
  t.lease = (await saveTask(move.id, null, { title: `${P}Sign the lease`, ownerId: ids.admin }, actor)).id;
  const gone = await saveTask(move.id, null, { title: `${P}Binned task`, milestoneId: binned.id }, actor);
  const when = new Date();
  await db.projectMilestone.update({ where: { id: binned.id }, data: { deletedAt: when } });
  await db.projectTask.update({ where: { id: gone.id }, data: { trashedAt: when } });
  await db.projectComment.create({ data: { projectId: move.id, authorId: ids.admin, body: `${P}a comment for the team only` } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the Projects tab's setting", () => {
  it("is a key of portal.navTabs that is off until ticked", () => {
    expect(SETTINGS.portal.parse({}).navTabs).not.toContain("projects");
    expect(SETTINGS.portal.parse({ navTabs: ["requests", "changes"] }).navTabs).not.toContain("projects");
    expect(SETTINGS.portal.parse({ navTabs: ["", "projects", "requests"] }).navTabs).toEqual(["projects", "requests"]);
  });
});

describe("becoming a member", () => {
  it("is what the console's Members tab does for anyone: a requester is added with a project role", async () => {
    expect(await isProjectMember(await me("ana"))).toBe(false);
    signedInAs("admin");
    const stakeholder = await db.projectRole.findUniqueOrThrow({ where: { systemKey: "stakeholder" } });
    expect(await memberAction(move.id, undefined, form({ userId: ids.ana, roleId: stakeholder.id }))).toEqual({ ok: true, message: "Member saved." });
    expect(await db.projectMember.findUnique({ where: { projectId_userId: { projectId: move.id, userId: ids.ana } }, select: { isActive: true, roleId: true } })).toEqual({ isActive: true, roleId: stakeholder.id });
    expect((await me("ana")).userType).toBe("REQUESTER");
    // A member owns tasks like any member.
    t.label = (await saveTask(move.id, null, { title: `${P}Label the boxes`, ownerId: ids.ana, milestoneId: m.pack, dueDate: "2031-02-20" }, actor)).id;
    expect(await isProjectMember(await me("ana"))).toBe(true);
  });
});

describe("a requester with no membership", () => {
  it("has no tab and an empty list", async () => {
    const fay = await me("fay");
    expect(await showsProjectsTab(fay, TABS)).toBe(false);
    expect(await myProjects(fay, all)).toEqual({ rows: [], total: 0 });
    expect(await openList("fay")).toBe("RENDERED");
  });

  it("gets the same not found for a project that is not theirs and for one that does not exist", async () => {
    const fay = await me("fay");
    expect(await db.project.count({ where: { number: missing } })).toBe(0);
    expect(await myProject(fay, move.number)).toBeNull();
    expect(await myProject(fay, missing)).toBeNull();
    expect(await openPage("fay", move.number)).toBe("NOT_FOUND");
    expect(await openPage("fay", missing)).toBe("NOT_FOUND");
    expect(await openPage("fay", `${prefix}${move.number}`)).toBe("NOT_FOUND");
    expect(await openPage("fay", "0x10")).toBe("NOT_FOUND");
    // A member of one project is no member of another.
    expect(await myProject(await me("ana"), other.number)).toBeNull();
    expect(await openPage("ana", other.number)).toBe("NOT_FOUND");
  });
});

describe("an active member whose role views milestones and tasks", () => {
  it("has the tab once it is ticked, and their projects in the list", async () => {
    const ana = await me("ana");
    expect(await showsProjectsTab(ana, TABS)).toBe(true);
    // Ticked in Setup or not at all: without the tab's key there is no tab.
    expect(await showsProjectsTab(ana, ["requests", "changes"])).toBe(false);
    const { rows, total } = await myProjects(ana, all);
    expect(total).toBe(1);
    expect(rows).toEqual([
      {
        reference: `${prefix}${move.number}`,
        number: move.number,
        code: "OM-365",
        title: `${P}Office move`,
        status: { name: expect.any(String), color: expect.anything() },
        manager: names.admin,
        startDate: new Date("2031-02-03T00:00:00Z"),
        endDate: new Date("2031-06-30T00:00:00Z"),
        progress: 0,
      },
    ]);
    // Ben is a member of both, newest first.
    expect(await titles("ben")).toEqual([`${P}Other project`, `${P}Office move`]);
    expect(await openList("ana")).toBe("RENDERED");
  });

  it("reads the project, its milestones and its tasks, with their own task marked", async () => {
    const read = (await myProject(await me("ana"), move.number))!;
    expect(read).toMatchObject({ title: `${P}Office move`, description: "Everyone moves to the fourth floor.", code: "OM-365", manager: names.admin, role: "Stakeholder" });
    // The milestones in the trash, and the tasks that went with them, are not there.
    expect(read.milestones!.map((x) => [x.title, x.dueDate?.toISOString().slice(0, 10)])).toEqual([
      [`${P}Pack`, "2031-03-01"],
      [`${P}Unpack`, "2031-06-01"],
    ]);
    expect(read.milestones![0].status).toEqual({ name: expect.any(String), color: expect.anything() });
    expect(read.tasks!.map((x) => [x.title, x.owner, x.mine, x.milestone, x.status]).sort()).toEqual(
      [
        [`${P}Hire a van`, names.cy, false, `${P}Unpack`, "OPEN"],
        [`${P}Label the boxes`, names.ana, true, `${P}Pack`, "OPEN"],
        [`${P}Sign the lease`, names.admin, false, null, "OPEN"],
      ].sort(),
    );
    expect(read.tasks!.find((x) => x.title === `${P}Hire a van`)).toMatchObject({ startDate: new Date("2031-05-02T00:00:00Z"), dueDate: new Date("2031-05-03T00:00:00Z") });
    expect(await openPage("ana", move.number)).toBe("RENDERED");
    expect(await openPage("ana", `${prefix}${move.number}`)).toBe("RENDERED");
  });

  it("is handed none of the hidden things: costs, hours, comments, the other members, ids of people", async () => {
    const read = (await myProject(await me("ana"), move.number))!;
    expect(Object.keys(read).sort()).toEqual(["code", "description", "endDate", "manager", "milestones", "number", "progress", "reference", "role", "startDate", "status", "tasks", "title"]);
    expect(Object.keys(read.milestones![0]).sort()).toEqual(["dueDate", "id", "startDate", "status", "title"]);
    expect(Object.keys(read.tasks![0]).sort()).toEqual(["dueDate", "id", "milestone", "mine", "owner", "startDate", "status", "title"]);
    const text = JSON.stringify(read);
    // The estimated cost and hours, and the comment, are on the project.
    const stored = await db.project.findUniqueOrThrow({ where: { id: move.id }, include: { comments: true, members: true } });
    expect([Number(stored.estimatedCost), stored.estimatedHours, stored.comments.length, stored.members.length]).toEqual([98765, 4321, 1, 8]);
    for (const hidden of ["98765", "4321", "comment for the team", "estimated", "Cost", "Hours", move.id]) expect(text, hidden).not.toContain(hidden);
    // Members who own none of the tasks shown are not named, and nobody's id is there.
    for (const who of ["ben", "dee", "eve", "max", "tess", "fay"] as const) expect(text, who).not.toContain(names[who]);
    for (const id of Object.values(ids)) expect(text).not.toContain(id);
    // The list hands on the same head and no more.
    const { rows } = await myProjects(await me("ana"), all);
    expect(Object.keys(rows[0]).sort()).toEqual(["code", "endDate", "manager", "number", "progress", "reference", "startDate", "status", "title"]);
  });

  it("shows the progress the console's list shows: the manager's own figure, else the tasks'", async () => {
    await db.projectTask.update({ where: { id: t.lease }, data: { percent: 100 } });
    // Three live tasks, one with an estimate of 7 hours: (0×7 + 0×1 + 100×1) / 9.
    expect((await myProject(await me("ana"), move.number))!.progress).toBe(11);
    // A role without tasks still reads the project's own figure.
    expect((await myProject(await me("ben"), move.number))!.progress).toBe(11);
    await db.project.update({ where: { id: move.id }, data: { percentComplete: 40 } });
    expect((await myProjects(await me("ana"), all)).rows[0].progress).toBe(40);
    await db.project.update({ where: { id: move.id }, data: { percentComplete: null } });
    await db.projectTask.update({ where: { id: t.lease }, data: { percent: 0 } });
  });
});

describe("what the project role shows", () => {
  it("leaves the tasks out for a role without view on tasks", async () => {
    const read = (await myProject(await me("ben"), move.number))!;
    expect(read.role).toBe(`${P}No tasks`);
    expect(read.tasks).toBeNull();
    expect(read.milestones!.map((x) => x.title)).toEqual([`${P}Pack`, `${P}Unpack`]);
    expect(JSON.stringify(read)).not.toContain("Hire a van");
    expect(await openPage("ben", move.number)).toBe("RENDERED");
    // And the milestones for a role without view on milestones: its tasks then name no milestone.
    await db.projectRole.update({ where: { name: `${P}No tasks` }, data: { permissions: { projects: ops({ view: true }), milestones: ops({}), tasks: ops({ view: true }) } } });
    const swapped = (await myProject(await me("ben"), move.number))!;
    expect(swapped.milestones).toBeNull();
    expect(swapped.tasks!.map((x) => x.milestone)).toEqual([null, null, null]);
    expect(JSON.stringify(swapped)).not.toContain("Unpack");
    // A role with neither still shows the project itself.
    await db.projectRole.update({ where: { name: `${P}No tasks` }, data: { permissions: { projects: ops({}), milestones: ops({}), tasks: ops({}) } } });
    expect(await myProject(await me("ben"), move.number)).toMatchObject({ title: `${P}Office move`, milestones: null, tasks: null });
    await db.projectRole.update({ where: { name: `${P}No tasks` }, data: { permissions: { projects: ops({ view: true }), milestones: ops({ view: true }), tasks: ops({}) } } });
  });

  it("narrows a role that sees its own tasks to the tasks the person owns", async () => {
    const read = (await myProject(await me("cy"), move.number))!;
    expect(read.tasks!.map((x) => [x.title, x.mine])).toEqual([[`${P}Hire a van`, true]]);
    expect(read.milestones!.map((x) => x.title)).toEqual([`${P}Pack`, `${P}Unpack`]);
  });

  it("narrows a role that sees its own milestones to those, their tasks and the person's own tasks", async () => {
    const read = (await myProject(await me("dee"), move.number))!;
    expect(read.milestones!.map((x) => x.title)).toEqual([`${P}Pack`]);
    expect(read.tasks!.map((x) => [x.title, x.milestone])).toEqual([[`${P}Label the boxes`, `${P}Pack`]]);
    // Her own task in a milestone she does not see shows, without that milestone's name.
    await db.projectTask.update({ where: { id: t.van }, data: { ownerId: ids.dee } });
    const again = (await myProject(await me("dee"), move.number))!;
    expect(again.tasks!.map((x) => [x.title, x.mine, x.milestone]).sort()).toEqual(
      [
        [`${P}Hire a van`, true, null],
        [`${P}Label the boxes`, false, `${P}Pack`],
      ].sort(),
    );
    expect(JSON.stringify(again)).not.toContain("Unpack");
    await db.projectTask.update({ where: { id: t.van }, data: { ownerId: ids.cy } });
  });

  it("is the console's rule asked as a member who may change nothing", async () => {
    const role = { permissions: { projects: EVERYTHING, milestones: EVERYTHING, tasks: EVERYTHING }, visibility: "TASKS" };
    const none = { owner: false, creator: false, role: null, wide: null };
    const viewOnly = ops({ view: true });
    expect(accessFrom(MEMBER_VIEW_ONLY, { ...none, role })).toEqual({ projects: viewOnly, milestones: viewOnly, tasks: viewOnly, manageMembers: false, limit: "tasks" });
    // No membership, no standing: nothing. The manager or creator: everything to view, unnarrowed.
    expect(accessFrom(MEMBER_VIEW_ONLY, none)).toBeNull();
    expect(accessFrom(MEMBER_VIEW_ONLY, { ...none, owner: true, role })).toEqual({ projects: viewOnly, milestones: viewOnly, tasks: viewOnly, manageMembers: false, limit: null });
    // Without the module's view grant the rule gives nothing at all: the console's own answer for a requester.
    expect(accessFrom({ view: null, edit: null, delete: null }, { ...none, owner: true, role })).toBeNull();
  });

  it("takes an 'all projects' role as the role of that membership only", async () => {
    const max = await me("max");
    const read = (await myProject(max, move.number))!;
    expect(read.role).toBe("Project admin");
    expect([read.milestones!.length, read.tasks!.length]).toEqual([2, 3]);
    expect(await titles("max")).toEqual([`${P}Office move`]);
    expect(await myProject(max, other.number)).toBeNull();
    expect(await openPage("max", other.number)).toBe("NOT_FOUND");
  });
});

describe("the console stays closed to a requester member", () => {
  it("turns them away at its layout and gives them nothing to read by", async () => {
    for (const who of ["ana", "max"] as const) {
      const user = await me(who);
      signedInAs(who);
      // Every console page sits under this layout: /projects, a project's page, its tabs.
      expect(await thrown(() => ConsoleLayout({ children: null, params: Promise.resolve({}) })), who).toBe("REDIRECT:/portal");
      // What the console's project list and a project's page read by: nothing for this person.
      for (const action of ["view", "edit", "delete"]) expect(projectWhereFor(user, action), `${who} ${action}`).toBeNull();
      expect(await projectAccess(user, move.id), who).toBeNull();
      expect(user.grants.some((g) => g.module === "projects"), who).toBe(false);
    }
    signedInAs("admin");
    expect(await thrown(() => ConsoleLayout({ children: null, params: Promise.resolve({}) }))).toBe("RENDERED");
  });

  it("refuses its project, milestone, task and member actions, whatever the project role", async () => {
    const before = async () => ({
      project: await db.project.findUniqueOrThrow({ where: { id: move.id }, select: { title: true, statusId: true, isDeleted: true, ownerId: true } }),
      members: await db.projectMember.findMany({ where: { projectId: move.id }, orderBy: { userId: "asc" }, select: { userId: true, roleId: true, isActive: true } }),
      milestones: await db.projectMilestone.findMany({ where: { projectId: move.id }, orderBy: { id: "asc" }, select: { id: true, title: true, ownerId: true, done: true, deletedAt: true } }),
      tasks: await db.projectTask.findMany({ where: { projectId: move.id }, orderBy: { id: "asc" }, select: { id: true, title: true, ownerId: true, status: true, trashedAt: true } }),
      projects: await db.project.count({ where: { title: { startsWith: P } } }),
    });
    const was = await before();
    const no = { error: "You cannot change this project." };
    // Max holds the built-in role with full control of every project; Ana only follows.
    for (const who of ["max", "ana"] as const) {
      signedInAs(who);
      expect(await saveProjectAction(move.id, undefined, form({ title: `${P}renamed` })), who).toEqual({ error: "You cannot change projects." });
      expect(await saveProjectAction(null, undefined, form({ title: `${P}a new one` })), who).toEqual({ error: "You cannot change projects." });
      expect(await setProjectClosedAction(move.id, true), who).toEqual(no);
      expect(await trashProjectAction(move.id), who).toEqual({ error: "You cannot delete this project." });
      expect(await memberAction(move.id, undefined, form({ userId: ids.fay })), who).toEqual(no);
      expect(await removeMemberAction(move.id, ids.ben), who).toEqual(no);
      expect(await bulkMemberAction(move.id, undefined, form({ op: "delete", ids: [ids.ben] })), who).toEqual({ error: "You cannot change this project's members." });
      expect(await milestoneAction(move.id, undefined, form({ title: `${P}theirs`, ownerId: ids[who] })), who).toEqual(no);
      expect(await bulkMilestoneAction(move.id, undefined, form({ op: "close", ids: [m.pack] })), who).toMatchObject({ error: expect.any(String) });
      expect(await taskAction(move.id, null, undefined, form({ title: `${P}theirs`, ownerId: ids[who] })), who).toEqual(no);
      // Their own task: no edit, no closing, no delete.
      expect(await taskAction(move.id, t.label, undefined, form({ title: `${P}renamed task`, percent: "100" })), who).toEqual(no);
      expect(await deleteTaskAction(move.id, t.label), who).toEqual(no);
      expect(await bulkTaskAction(move.id, undefined, form({ op: "close", ids: [t.label] })), who).toEqual({ error: "You cannot change these tasks." });
      expect(await bulkTaskAction(move.id, undefined, form({ op: "delete", ids: [t.label] })), who).toEqual({ error: "You cannot delete these tasks." });
    }
    expect(await before()).toEqual(was);
    // The same actions do their work for the project's manager.
    signedInAs("admin");
    expect(await milestoneAction(move.id, undefined, form({ title: `${P}Check the lifts` }))).toEqual({ ok: true, message: "Milestone added." });
    await db.projectMilestone.deleteMany({ where: { projectId: move.id, title: `${P}Check the lifts` } });
  });
});

describe("who sees nothing", () => {
  it("a member on the bench: no tab, an empty list, not found; and all of it back when active again", async () => {
    const eve = await me("eve");
    expect(await showsProjectsTab(eve, TABS)).toBe(true);
    expect((await myProject(eve, move.number))!.tasks).toHaveLength(3);
    await setMemberStatus(move.id, ids.eve, false, actor);
    expect(await showsProjectsTab(eve, TABS)).toBe(false);
    expect(await myProjects(eve, all)).toEqual({ rows: [], total: 0 });
    expect(await myProject(eve, move.number)).toBeNull();
    expect(await openPage("eve", move.number)).toBe("NOT_FOUND");
    expect(await db.project.count({ where: myProjectsWhere(ids.eve) })).toBe(0);
    await setMemberStatus(move.id, ids.eve, true, actor);
    expect(await showsProjectsTab(eve, TABS)).toBe(true);
    expect(await openPage("eve", move.number)).toBe("RENDERED");
    // Taken off the project: the same as never a member.
    await setMember(move.id, ids.eve, null, actor);
    expect(await showsProjectsTab(eve, TABS)).toBe(false);
    expect(await openPage("eve", move.number)).toBe("NOT_FOUND");
  });

  it("a technician member: the portal's view is for requesters, their projects are in the console", async () => {
    const tess = await me("tess");
    expect(await db.projectMember.count({ where: { projectId: move.id, userId: ids.tess, isActive: true } })).toBe(1);
    expect(await showsProjectsTab(tess, TABS)).toBe(false);
    expect(await myProjects(tess, all)).toEqual({ rows: [], total: 0 });
    expect(await myProject(tess, move.number)).toBeNull();
    expect(await openList("tess")).toBe("REDIRECT:/projects");
    expect(await openPage("tess", move.number)).toBe("REDIRECT:/projects");
  });

  it("a signed-out caller", async () => {
    expect(await openList("nobody")).toBe("REDIRECT:/login");
    expect(await openPage("nobody", move.number)).toBe("REDIRECT:/login");
  });

  it("anyone, of a project in the trash", async () => {
    expect(await titles("ben")).toEqual([`${P}Other project`, `${P}Office move`]);
    await trashProject(move.id, actor);
    const ana = await me("ana");
    expect(await showsProjectsTab(ana, TABS)).toBe(false);
    expect(await myProjects(ana, all)).toEqual({ rows: [], total: 0 });
    expect(await myProject(ana, move.number)).toBeNull();
    expect(await openPage("ana", move.number)).toBe("NOT_FOUND");
    // Ben keeps the tab for his other project, and only that one is listed.
    expect(await showsProjectsTab(await me("ben"), TABS)).toBe(true);
    expect(await titles("ben")).toEqual([`${P}Other project`]);
    expect(await openPage("ben", move.number)).toBe("NOT_FOUND");
    await db.project.update({ where: { id: move.id }, data: { isDeleted: false, deletedAt: null } });
    expect(await openPage("ana", move.number)).toBe("RENDERED");
  });
});
