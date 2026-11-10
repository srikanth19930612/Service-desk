import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { createSolution, searchSolutions, sharedWith } from "@/lib/solutions/service";

const MARK = "@p27.int.test";
const P = "INTP27 ";
let author: { id: string; name: string; type: "user" };
let groupA: string;
let groupB: string;

async function cleanup() {
  await db.solution.deleteMany({ where: { title: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `author${MARK}`, name: "P27 Author", userType: "TECHNICIAN" } });
  author = { id: a.id, name: a.name, type: "user" };
  groupA = (await db.technicianGroup.create({ data: { name: `${P}Network` } })).id;
  groupB = (await db.technicianGroup.create({ data: { name: `${P}Desktop` } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("solution sharing", () => {
  it("hides articles shared with other technician groups", async () => {
    await createSolution({ title: `${P}Router reset steps`, content: "Hold the button" }, author, { submit: true, canApprove: true, sharedGroupIds: [groupA] });
    await createSolution({ title: `${P}Printer reset steps`, content: "Power cycle" }, author, { submit: true, canApprove: true });
    const titles = async (viewer: { id: string; groupIds: string[]; canApprove: boolean }) =>
      (await searchSolutions({ q: "reset steps", status: "APPROVED", viewer, limit: 50 })).hits.map((h) => h.title).filter((t) => t.startsWith(P)).sort();
    expect(await titles({ id: "x", groupIds: [groupB], canApprove: false })).toEqual([`${P}Printer reset steps`]);
    expect(await titles({ id: "x", groupIds: [groupA], canApprove: false })).toEqual([`${P}Printer reset steps`, `${P}Router reset steps`]);
    expect(await titles({ id: author.id, groupIds: [], canApprove: false })).toHaveLength(2);
    expect(await titles({ id: "x", groupIds: [], canApprove: true })).toHaveLength(2);
    expect(sharedWith({ sharedGroupIds: [groupA], authorId: "other" }, { id: "x", groupIds: [groupB], canApprove: false })).toBe(false);
  });
});

describe("request list by service category", () => {
  it("filters on the template's service category", () => {
    const p = parseListParams({ service: "cat-1" });
    expect(p.serviceCategoryId).toBe("cat-1");
    const where = buildListWhere({ id: "u", groupIds: [], siteIds: [], grants: [{ module: "requests", action: "view", scope: "ALL" }] }, p);
    expect(JSON.stringify(where)).toContain('"serviceCategoryId":"cat-1"');
  });
});
