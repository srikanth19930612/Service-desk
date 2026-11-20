// Phase 254: the reference's six portal scopes on the real database: requester scopes leave
// technicians out, user scopes keep them; stored settings from before still read the same.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { editorCandidatesWhere, peopleInScope } from "@/lib/portal";
import type { PeopleScope } from "@/lib/portal-scope";
import { SETTINGS } from "@/lib/settings";

const MARK = "@p254.int.test";
const P = "INTP254 ";

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("portal scopes", () => {
  it("offer requesters only, or technicians too, by department, site or everywhere", async () => {
    const dept = await db.department.create({ data: { name: `${P}Finance` } });
    const site = await db.site.findFirstOrThrow();
    const me = await db.user.create({ data: { email: `me${MARK}`, name: "P254 Me", userType: "REQUESTER", departmentId: dept.id, siteId: site.id } });
    const colleague = await db.user.create({ data: { email: `col${MARK}`, name: "P254 Colleague", userType: "REQUESTER", departmentId: dept.id } });
    const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P254 Tech", userType: "TECHNICIAN", departmentId: dept.id, siteId: site.id } });
    const siteRequester = await db.user.create({ data: { email: `site${MARK}`, name: "P254 Site", userType: "REQUESTER", siteId: site.id } });
    await db.user.create({ data: { email: `gone${MARK}`, name: "P254 Gone", userType: "REQUESTER", departmentId: dept.id, isActive: false } });
    const ids = async (scope: PeopleScope) => {
      const where = peopleInScope(me, scope);
      return where ? (await db.user.findMany({ where: { AND: [where, { email: { endsWith: MARK } }] }, select: { id: true } })).map((u) => u.id).sort() : null;
    };
    const sorted = (...xs: string[]) => xs.sort();
    expect(await ids("requesters_department")).toEqual([colleague.id]);
    expect(await ids("department")).toEqual(sorted(colleague.id, tech.id));
    expect(await ids("requesters_site")).toEqual([siteRequester.id]);
    expect(await ids("site")).toEqual(sorted(tech.id, siteRequester.id));
    expect(await ids("requesters_all")).toEqual(sorted(colleague.id, siteRequester.id));
    expect(await ids("all")).toEqual(sorted(colleague.id, tech.id, siteRequester.id));
    // Editors are never technicians, whatever the scope.
    const editors = await db.user.findMany({ where: { AND: [editorCandidatesWhere(me, "all")!, { email: { endsWith: MARK } }] }, select: { id: true } });
    expect(editors.map((u) => u.id).sort()).toEqual(sorted(colleague.id, siteRequester.id));
  });

  it("read stored settings from before the same way, and refuse anything else", () => {
    const portal = SETTINGS.portal;
    expect(portal.parse({})).toMatchObject({ onBehalfScope: "department", recipientScope: "department" });
    expect(portal.parse({ onBehalfScope: "site", recipientScope: "all" })).toMatchObject({ onBehalfScope: "site", recipientScope: "all" });
    expect(portal.parse({ onBehalfScope: "requesters_department", recipientScope: "requesters_all" })).toMatchObject({ onBehalfScope: "requesters_department", recipientScope: "requesters_all" });
    expect(portal.safeParse({ onBehalfScope: "technicians" }).success).toBe(false);
  });
});
