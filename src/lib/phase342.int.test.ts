// Phase 342: the portal's Assets tab adds the reference's department and team filters. A department
// head sees what is assigned to the departments they head, held by their people or lent to them; a
// manager allowed to see their reports' requests sees what their direct reports hold. Read only, and
// only for those who qualify.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { assetViewsFor, departmentAssets, oversight, teamAssets } from "@/lib/portal-assets";

const MARK = "@p342.int.test";
const P = "INTP342 ";
let head = "";
let member = "";
let outsider = "";
let manager = "";
let report = "";
let productId = "";
let stateId = "";
let dept = "";
let otherDept = "";

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.asset.deleteMany({ where: { name: { startsWith: P } } });
  await db.department.updateMany({ where: { name: { startsWith: P } }, data: { headId: null } });
  await db.user.updateMany({ where: { id: { in: uids } }, data: { reportingToId: null, departmentId: null } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

const person = (key: string, data: Record<string, unknown> = {}) => db.user.create({ data: { email: `${key}${MARK}`, name: `P342 ${key}`, userType: "REQUESTER", ...data } }).then((u) => u.id);

beforeAll(async () => {
  await cleanup();
  productId = (await db.product.findFirstOrThrow()).id;
  stateId = (await db.assetState.findFirstOrThrow({ where: { systemKey: "in_use" } })).id;
  head = await person("head");
  dept = (await db.department.create({ data: { name: `${P}Finance`, headId: head } })).id;
  otherDept = (await db.department.create({ data: { name: `${P}Sales` } })).id;
  member = await person("member", { departmentId: dept });
  outsider = await person("outsider", { departmentId: otherDept });
  manager = await person("manager", { seesReporteeRequests: true });
  report = await person("report", { reportingToId: manager });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tag = () => `P342-${Math.random().toString(36).slice(2, 10)}`;
const asset = (name: string, data: { userId?: string | null; departmentId?: string | null; isDeleted?: boolean } = {}) =>
  db.asset.create({ data: { name: `${P}${name}`, tag: tag(), productId, stateId, ...data } });
const ours = <T extends { name: string }>(rows: T[]) => rows.filter((r) => r.name.startsWith(P)).map((r) => r.name);

describe("who gets the department and team views", () => {
  it("gives the department view only to the department's head", async () => {
    const o = await oversight(head);
    expect(o.departments).toEqual([{ id: dept, name: `${P}Finance` }]);
    expect(assetViewsFor(o)).toEqual(["assets", "loans", "consumables", "licences", "department"]);
    // A member, and the head of nothing, get their own four views only.
    for (const id of [member, outsider]) {
      const mine = await oversight(id);
      expect(mine.departments).toEqual([]);
      expect(assetViewsFor(mine)).toEqual(["assets", "loans", "consumables", "licences"]);
    }
  });

  it("gives the team view only to a manager allowed to see their reports' things", async () => {
    const o = await oversight(manager);
    expect(o.reports).toEqual([report]);
    expect(assetViewsFor(o)).toContain("team");
    // The same manager without the permission gets no team view.
    await db.user.update({ where: { id: manager }, data: { seesReporteeRequests: false } });
    try {
      const off = await oversight(manager);
      expect(off.reports).toEqual([]);
      expect(assetViewsFor(off)).not.toContain("team");
    } finally {
      await db.user.update({ where: { id: manager }, data: { seesReporteeRequests: true } });
    }
  });
});

describe("the department's assets", () => {
  it("lists what is assigned to it, held by its people or lent to it, and nothing else", async () => {
    await asset("Printer", { departmentId: dept });
    await asset("Member laptop", { userId: member });
    const projector = await asset("Projector", { userId: outsider });
    await db.assetLoan.create({ data: { assetId: projector.id, departmentId: dept, dueAt: new Date(Date.now() + 5 * 864e5) } });
    // Not the department's: someone else's, a loan already returned, and a deleted asset.
    await asset("Outsider phone", { userId: outsider });
    const back = await asset("Returned screen", { userId: outsider });
    await db.assetLoan.create({ data: { assetId: back.id, departmentId: dept, dueAt: new Date(), returnedAt: new Date() } });
    await asset("Scrapped laptop", { userId: member, isDeleted: true });

    const rows = await departmentAssets([dept]);
    expect(ours(rows)).toEqual([`${P}Member laptop`, `${P}Printer`, `${P}Projector`]);
    // The department has the lent projector, even though the outsider is still its holder on record.
    const lent = rows.find((r) => r.name === `${P}Projector`)!;
    expect(lent.heldBy).toBe(`${P}Finance (department)`);
    expect(lent.dueAt).not.toBeNull();
    expect(rows.find((r) => r.name === `${P}Member laptop`)!.heldBy).toBe("P342 member");
    expect(await departmentAssets([])).toEqual([]);
  });

  it("shows only the current holder's receipt, never a former holder's", async () => {
    const dock = await asset("Dock", { userId: member });
    await db.assetAcknowledgement.create({ data: { assetId: dock.id, userId: outsider, status: "ACCEPTED" } });
    expect((await departmentAssets([dept])).find((r) => r.id === dock.id)!.receipt).toBeNull();
    await db.assetAcknowledgement.create({ data: { assetId: dock.id, userId: member, status: "REJECTED", requestedAt: new Date(Date.now() + 1000) } });
    expect((await departmentAssets([dept])).find((r) => r.id === dock.id)!.receipt).toBe("REJECTED");
  });
});

describe("the team's assets", () => {
  it("lists what the direct reports hold and nothing of the manager's own", async () => {
    await asset("Report tablet", { userId: report });
    await asset("Manager phone", { userId: manager });
    const o = await oversight(manager);
    expect(ours(await teamAssets(o.reports))).toEqual([`${P}Report tablet`]);
    expect(await teamAssets([])).toEqual([]);
  });
});
