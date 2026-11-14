// Phase 175: the project list's views, trash and custom views, on real projects.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { customViewState } from "@/lib/custom-view-page";
import { customKindsOf } from "@/lib/custom-view-fields";
import { listCustomViews, saveCustomView } from "@/lib/custom-views";
import { db } from "@/lib/db";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";
import type { Grant } from "@/lib/permissions";
import { projectViewWhere, type ProjectView } from "@/lib/projects/list";
import { restoreProjects, saveProject, trashProject, type Actor } from "@/lib/projects/service";

const MARK = "@p175.int.test";
const P = "INTP175 ";
const FIELD = "intp175_area";
let admin: Actor;
let bob: Actor;
let carol: Actor;
let review = "";
const ids: Record<string, string> = {};

async function cleanup() {
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = projects.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Project", entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.project.deleteMany({ where: { id: { in: pids } } });
  await db.projectStatus.deleteMany({ where: { name: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { key: FIELD } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  // Their saved views and list columns go with them (cascade).
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const titlesIn = async (where: Prisma.ProjectWhereInput, deleted = false) =>
  (await db.project.findMany({ where: { AND: [{ title: { startsWith: P } }, { isDeleted: deleted }, where] }, orderBy: { title: "asc" }, select: { title: true } })).map((p) => p.title.slice(P.length));
const view = (v: ProjectView, userId = admin.id) => titlesIn(projectViewWhere(v, { userId }));
const scoped = (id: string, grants: Grant[]) => ({ id, grants, groupIds: [], siteIds: [] });

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P175 ${n}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" };
  };
  admin = await mk("admin");
  bob = await mk("bob");
  carol = await mk("carol");
  // A status added in Setup: no system key, still going.
  review = (await db.projectStatus.create({ data: { name: `${P}Review`, statusType: "PENDING" } })).id;
  await db.recordField.create({ data: { module: "PROJECT", key: FIELD, label: "INTP175 Area", type: "TEXT" } });
  const make = async (title: string, statusId: string, data: Prisma.ProjectUncheckedUpdateInput = {}, ownerId: string | null = null) => {
    const p = await saveProject(null, { title: `${P}${title}`, ownerId }, admin);
    // Straight to the status: the closure rules are not what is tested here.
    await db.project.update({ where: { id: p.id }, data: { statusId, ...data } });
    ids[title] = p.id;
  };
  await make("Alpha", "pstatus_open", { code: "ERP-1", customFields: { [FIELD]: "North wing" } }, admin.id);
  await make("Bravo", "pstatus_in_progress", {}, bob.id);
  await make("Charlie", "pstatus_on_hold");
  await make("Delta", "pstatus_closed");
  await make("Echo", "pstatus_canceled");
  await make("Foxtrot", review, { endDate: new Date("2026-12-01T00:00:00Z") });
  await make("Golf", "pstatus_open", { code: "WEB-7" });
  await db.projectMember.create({ data: { projectId: ids.Golf, userId: carol.id } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("project views on real projects", () => {
  it("name one built-in status each", async () => {
    expect(await view("open")).toEqual(["Alpha", "Golf"]);
    expect(await view("onHold")).toEqual(["Charlie"]);
    expect(await view("closed")).toEqual(["Delta"]);
    expect(await view("canceled")).toEqual(["Echo"]);
  });

  it("group by status type, a status added in Setup included", async () => {
    expect(await view("pending")).toEqual(["Alpha", "Bravo", "Charlie", "Foxtrot", "Golf"]);
    expect(await view("completed")).toEqual(["Delta", "Echo"]);
    expect(await view("all")).toHaveLength(7);
  });

  it("'My projects' are the ones a person manages or works in", async () => {
    expect(await view("mine", bob.id)).toEqual(["Bravo"]);
    expect(await view("mine", carol.id)).toEqual(["Golf"]);
  });
});

describe("the project trash", () => {
  it("restores only what the person may delete, and says so in the history", async () => {
    await trashProject(ids.Golf, admin);
    expect(await view("open")).toEqual(["Alpha"]);
    expect(await titlesIn({}, true)).toEqual(["Golf"]);
    // Bob may delete only his own projects: Golf is not his.
    const own = scoped(bob.id, [
      { module: "projects", action: "view", scope: "OWN" },
      { module: "projects", action: "delete", scope: "OWN" },
    ]);
    expect(await restoreProjects(own, [ids.Golf], bob)).toBe(0);
    // Someone who may delete any project can bring it back; an id that is not in the trash is ignored.
    const all = scoped(admin.id, [
      { module: "projects", action: "view", scope: "ALL" },
      { module: "projects", action: "delete", scope: "ALL" },
    ]);
    expect(await restoreProjects(all, [ids.Golf, ids.Alpha], admin)).toBe(1);
    expect(await view("open")).toEqual(["Alpha", "Golf"]);
    expect(await titlesIn({}, true)).toEqual([]);
    expect(await db.auditLog.count({ where: { entityType: "Project", entityId: ids.Golf, action: "project.restored", actorId: admin.id } })).toBe(1);
    // No delete permission at all: nothing.
    expect(await restoreProjects(scoped(carol.id, [{ module: "projects", action: "view", scope: "ALL" }]), [ids.Golf], carol)).toBe(0);
  });
});

describe("project custom views", () => {
  const state = async (criteria: unknown, userId = carol.id) => {
    const s = await customViewState("projects", userId, { cv: JSON.stringify(criteria) });
    return titlesIn(s.where as Prisma.ProjectWhereInput);
  };

  it("filter real projects by status, manager, code, schedule end and additional field", async () => {
    expect(await state({ conditions: [{ field: "statusId", operator: "is", value: [review, "pstatus_on_hold"] }] })).toEqual(["Charlie", "Foxtrot"]);
    expect(await state({ conditions: [{ field: "owner", operator: "contains", value: "p175 bob" }] })).toEqual(["Bravo"]);
    expect(await state({ conditions: [{ field: "code", operator: "startsWith", value: "erp" }] })).toEqual(["Alpha"]);
    expect(await state({ conditions: [{ field: "endDate", operator: "is", value: "2026-12-01" }] })).toEqual(["Foxtrot"]);
    expect(await state({ conditions: [{ field: `cf.${FIELD}`, operator: "contains", value: "North" }] })).toEqual(["Alpha"]);
    expect(
      await state({
        match: "any",
        conditions: [
          { field: "statusId", operator: "is", value: ["pstatus_canceled"] },
          { field: "code", operator: "contains", value: "WEB" },
        ],
      }),
    ).toEqual(["Echo", "Golf"]);
  });

  it("read the project module's own additional fields and statuses", async () => {
    expect((await customKindsOf("projects"))[FIELD]).toBe("text");
    expect((await customKindsOf("problems"))[FIELD]).toBeUndefined();
    const { fields } = await customViewState("projects", carol.id, {});
    const keys = fields.map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(["statusId", "owner", "requester", "code", "typeId", "departmentId", "createdById", `cf.${FIELD}`]));
    expect(keys).not.toContain("knownError");
    expect(fields.find((f) => f.key === "statusId")?.options?.map((o) => o.label)).toEqual(expect.arrayContaining(["Open", "In progress", "On hold", "Closed", "Canceled", `${P}Review`]));
  });

  it("are saved per list: a project view is not on the problem list", async () => {
    const v = await saveCustomView({ userId: admin.id, module: "projects", name: "INTP175 Running ERP", criteria: { match: "all", conditions: [{ field: "code", operator: "contains", value: "ERP" }] }, isPublic: true });
    expect((await listCustomViews(carol.id, "projects")).some((x) => x.id === v.id)).toBe(true);
    expect((await listCustomViews(carol.id, "problems")).some((x) => x.id === v.id)).toBe(false);
    const open = await customViewState("projects", carol.id, { saved: v.id });
    expect(open).toMatchObject({ active: true, missing: false });
    expect(await titlesIn(open.where as Prisma.ProjectWhereInput)).toEqual(["Alpha"]);
    expect(await customViewState("problems", carol.id, { saved: v.id })).toMatchObject({ active: false, missing: true });
  });
});

describe("the project List view's columns", () => {
  it("are kept per person, apart from the problem list's", async () => {
    expect((await listColumnsFor(bob.id, "projects")).map((c) => c.key)).toEqual(["status", "priority", "owner", "code"]);
    await saveListColumns(bob.id, "projects", ["code", "percent", "scheduleEnd", "knownError"]);
    expect((await listColumnsFor(bob.id, "projects")).map((c) => c.key)).toEqual(["code", "percent", "scheduleEnd"]);
    expect((await listColumnsFor(bob.id, "problems")).map((c) => c.key)).toHaveLength(5);
    await saveListColumns(bob.id, "projects", null);
    expect((await listColumnsFor(bob.id, "projects")).map((c) => c.key)).toHaveLength(4);
  });
});
