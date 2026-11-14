// Phase 174: the problem list's views and custom views, on real problems.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { customViewState } from "@/lib/custom-view-page";
import { customKindsOf } from "@/lib/custom-view-fields";
import { listCustomViews, saveCustomView } from "@/lib/custom-views";
import { db } from "@/lib/db";
import { chosenColumns } from "@/lib/list-columns";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";
import { problemViewWhere, type ProblemView } from "@/lib/problems/list";
import { createProblem, type ProblemActor } from "@/lib/problems/service";

const MARK = "@p174.int.test";
const P = "INTP174 ";
const FIELD = "intp174_area";
let me: ProblemActor;
let meId = "";
let otherId = "";
const ids: Record<string, string> = {};

async function cleanup() {
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const pids = problems.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Problem", entityId: { in: pids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pids } } });
  await db.problem.deleteMany({ where: { id: { in: pids } } });
  await db.recordField.deleteMany({ where: { key: FIELD } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  // Their saved views go with them (cascade).
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const titlesIn = async (where: Prisma.ProblemWhereInput) =>
  (await db.problem.findMany({ where: { AND: [{ title: { startsWith: P } }, { isDeleted: false }, where] }, orderBy: { title: "asc" }, select: { title: true } })).map((p) => p.title.slice(P.length));
const view = (v: ProblemView, userId = meId) => titlesIn(problemViewWhere(v, { userId }));

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `me${MARK}`, name: "P174 Me", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `other${MARK}`, name: "P174 Other", userType: "TECHNICIAN" } });
  me = { id: a.id, name: a.name, type: "user" };
  meId = a.id;
  otherId = b.id;
  await db.recordField.create({ data: { module: "PROBLEM", key: FIELD, label: "INTP174 Area", type: "TEXT" } });
  const make = async (title: string, data: Prisma.ProblemUncheckedUpdateInput) => {
    const p = await createProblem({ title: `${P}${title}` }, me);
    await db.problem.update({ where: { id: p.id }, data });
    ids[title] = p.id;
  };
  await make("Disk fills up", { status: "OPEN", technicianId: meId, customFields: { [FIELD]: "North wing" } });
  await make("VPN drops", { status: "IN_PROGRESS", technicianId: otherId });
  await make("Printer queue", { status: "PENDING", technicianId: meId, reportedById: otherId });
  await make("Old mail bug", { status: "CLOSED", technicianId: meId, knownError: true, closedAt: new Date() });
  await make("Patched kernel", { status: "RESOLVED", technicianId: null });
  await make("No owner yet", { status: "OPEN", technicianId: null, approvalStatus: "PENDING" });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("problem views on real problems", () => {
  it("split by status type: open, pending, completed, closed", async () => {
    expect(await view("open")).toEqual(["Disk fills up", "No owner yet", "VPN drops"]);
    expect(await view("pending")).toEqual(["Printer queue"]);
    expect(await view("completed")).toEqual(["Old mail bug", "Patched kernel"]);
    expect(await view("closed")).toEqual(["Old mail bug"]);
  });

  it("'my' views follow the technician", async () => {
    expect(await view("mine")).toEqual(["Disk fills up"]);
    expect(await view("myPending")).toEqual(["Printer queue"]);
    expect(await view("myCompleted")).toEqual(["Old mail bug"]);
    expect(await view("myClosed")).toEqual(["Old mail bug"]);
    expect(await view("allMine")).toEqual(["Disk fills up", "Old mail bug", "Printer queue"]);
    expect(await view("mine", otherId)).toEqual(["VPN drops"]);
  });

  it("unassigned leaves out completed problems; known errors are ours", async () => {
    expect(await view("unassigned")).toEqual(["No owner yet"]);
    expect(await view("known")).toEqual(["Old mail bug"]);
  });
});

describe("the problem List view's columns", () => {
  it("are kept per person, apart from the change list's", async () => {
    expect((await listColumnsFor(meId, "problems")).map((c) => c.key)).toEqual(["reportedBy", "technician", "category", "priority", "status"]);
    await saveListColumns(meId, "problems", ["status", "knownError", "due", "nope"]);
    expect((await listColumnsFor(meId, "problems")).map((c) => c.key)).toEqual(["status", "knownError", "due"]);
    expect((await listColumnsFor(meId, "changes")).map((c) => c.key)).toEqual(chosenColumns("changes", null).map((c) => c.key));
    await saveListColumns(meId, "problems", null);
    expect((await listColumnsFor(meId, "problems")).map((c) => c.key)).toHaveLength(5);
  });
});

describe("problem custom views", () => {
  it("read the problem module's own additional fields", async () => {
    expect((await customKindsOf("problems"))[FIELD]).toBe("text");
    expect((await customKindsOf("changes"))[FIELD]).toBeUndefined();
  });

  it("filter real problems by status, approval, reporter, known error and additional field", async () => {
    const state = async (criteria: unknown) => {
      const s = await customViewState("problems", otherId, { cv: JSON.stringify(criteria) });
      return titlesIn(s.where as Prisma.ProblemWhereInput);
    };
    expect(await state({ conditions: [{ field: "status", operator: "is", value: ["PENDING", "RESOLVED"] }] })).toEqual(["Patched kernel", "Printer queue"]);
    expect(await state({ conditions: [{ field: "approvalStatus", operator: "is", value: ["PENDING"] }] })).toEqual(["No owner yet"]);
    expect(await state({ conditions: [{ field: "reportedBy", operator: "contains", value: "p174 other" }] })).toEqual(["Printer queue"]);
    expect(await state({ conditions: [{ field: "knownError", operator: "is", value: "true" }] })).toEqual(["Old mail bug"]);
    // Additional fields are JSON: their text matches as stored, case included (Prisma's JSON filters take no case mode).
    expect(await state({ conditions: [{ field: `cf.${FIELD}`, operator: "contains", value: "North" }] })).toEqual(["Disk fills up"]);
    expect(await state({ conditions: [{ field: `cf.${FIELD}`, operator: "contains", value: "north" }] })).toEqual([]);
    expect(
      await state({
        match: "any",
        conditions: [
          { field: "technicianId", operator: "isEmpty" },
          { field: "status", operator: "is", value: ["PENDING"] },
        ],
      }),
    ).toEqual(["No owner yet", "Patched kernel", "Printer queue"]);
  });

  it("are saved per list: a problem view is not on the change list", async () => {
    const v = await saveCustomView({ userId: meId, module: "problems", name: "INTP174 Mine pending", criteria: { match: "all", conditions: [{ field: "status", operator: "is", value: ["PENDING"] }] }, isPublic: true });
    expect((await listCustomViews(otherId, "problems")).some((x) => x.id === v.id)).toBe(true);
    expect((await listCustomViews(otherId, "changes")).some((x) => x.id === v.id)).toBe(false);
    const open = await customViewState("problems", otherId, { saved: v.id });
    expect(open).toMatchObject({ active: true, missing: false });
    expect(await titlesIn(open.where as Prisma.ProblemWhereInput)).toEqual(["Printer queue"]);
    expect(await customViewState("changes", otherId, { saved: v.id })).toMatchObject({ active: false, missing: true });
  });

  it("offer the problem columns in the builder, not the change ones", async () => {
    const { fields } = await customViewState("problems", meId, {});
    const keys = fields.map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(["status", "approvalStatus", "knownError", "technicianId", "reportedBy", "lifeCycleId", `cf.${FIELD}`]));
    expect(keys).not.toContain("stage");
    expect(fields.find((f) => f.key === "status")?.options?.map((o) => o.label)).toEqual(["Open", "In progress", "Pending", "Resolved", "Closed", "Cancelled"]);
    expect(fields.find((f) => f.key === "technicianId")?.options?.some((o) => o.label === "P174 Me")).toBe(true);
  });
});
