// Phase 379: who may star or pin a dashboard. A built-in dashboard needs the view right of its
// module; a custom one must be one the person may see (their own, public, or shared with them or
// their group). Anything else is refused, so a crafted request cannot mark a dashboard someone
// else keeps private, and a requester cannot mark any.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { CurrentUser } from "@/lib/auth/session";
import { customKey } from "@/lib/dashboards/instances";
import { canMarkDashboard } from "@/lib/dashboards/marks-access";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";

const MARK = "P379 int";
const people: Record<string, CurrentUser> = {};
const dash: Record<string, string> = {};

const person = (id: string, name: string, grants: Grant[], groupIds: string[] = [], userType: CurrentUser["userType"] = "TECHNICIAN"): CurrentUser => ({
  id,
  email: `${name}@p379.int.test`,
  name,
  userType,
  siteId: null,
  grants,
  groupIds,
  siteIds: [],
});
const view = (...modules: string[]): Grant[] => modules.map((module) => ({ module, action: "view", scope: "ALL" }));

async function cleanUp() {
  await db.dashboard.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: MARK } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@p379.int.test" } } });
}

beforeAll(async () => {
  await cleanUp();
  const make = async (name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => (await db.user.create({ data: { name: `${MARK} ${name}`, email: `${name}@p379.int.test`, userType } })).id;
  const group = await db.technicianGroup.create({ data: { name: `${MARK} group` } });
  people.owner = person(await make("owner"), "owner", view("requests", "releases"));
  people.member = person(await make("member"), "member", view("requests"), [group.id]);
  people.other = person(await make("other"), "other", view("requests", "changes"));
  people.requester = person(await make("requester", "REQUESTER"), "requester", view("requests"), [], "REQUESTER");
  const create = async (name: string, visibility: "PRIVATE" | "PUBLIC" | "SHARED", share: { userId?: string; groupId?: string }[] = []) =>
    (await db.dashboard.create({ data: { name: `${MARK} ${name}`, ownerId: people.owner.id, visibility, shares: { create: share } } })).id;
  dash.private = await create("private", "PRIVATE");
  dash.public = await create("public", "PUBLIC");
  dash.byGroup = await create("by group", "SHARED", [{ groupId: group.id }]);
});

afterAll(cleanUp);

describe("Phase 379: favourite and pinned dashboards", () => {
  it("lets a person mark a built-in dashboard only with the view right of its module", async () => {
    expect(await canMarkDashboard(people.owner, "helpdesk")).toBe(true);
    expect(await canMarkDashboard(people.owner, "releases")).toBe(true);
    expect(await canMarkDashboard(people.owner, "changes")).toBe(false);
    expect(await canMarkDashboard(people.other, "changes")).toBe(true);
    expect(await canMarkDashboard(people.member, "releases")).toBe(false);
  });

  it("lets a person mark a custom dashboard only when they may see it", async () => {
    const as = (u: CurrentUser, id: string) => canMarkDashboard(u, customKey(id));
    expect(await as(people.owner, dash.private)).toBe(true);
    expect(await as(people.other, dash.private)).toBe(false);
    expect(await as(people.other, dash.public)).toBe(true);
    expect(await as(people.member, dash.byGroup)).toBe(true);
    expect(await as(people.other, dash.byGroup)).toBe(false);
    expect(await as(people.requester, dash.public)).toBe(false);
    expect(await canMarkDashboard(people.owner, customKey("cmxxxxxxxxxxxxxxxxxxxxxxx"))).toBe(false);
  });

  it("refuses anything that is not a dashboard", async () => {
    for (const v of ["", "nope", "toString", "d:", null, 7]) expect(await canMarkDashboard(people.owner, v), String(v)).toBe(false);
  });
});
