// Phase 357: which requests besides their own a requester may read in the portal, set per person
// (User.requestViewScope). Not set, the portal setting decides as before; set, it takes that
// switch's place. Everything a requester reads goes through portalVisibleWhere, so the list's
// colleague view, custom views, search and the request page are checked through it here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { colleagueRequests, portalRequestWhere, portalVisibleWhere, readReason } from "@/lib/portal";
import { portalRequestRows } from "@/lib/portal-request-list-store";
import { REQUEST_VIEW_SCOPE_KEYS, storedViewScope, viewScopeInForce, viewScopeToStore, WIDER_VIEW, widerRequests, type RequestViewScope } from "@/lib/portal-view-scope";
import { portalViewState } from "@/lib/portal-views";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p357.int.test";
const P = "INTP357 ";
type Who = { id: string; name: string; type: "user" };
const by = (u: { id: string; name: string }): Who => ({ id: u.id, name: u.name, type: "user" });
let before: Awaited<ReturnType<typeof getSetting<"portal">>>;
let north: string;
let south: string;
let sales: string;
let ops: string;
/** Ann reads; the others raise one request each, named after what they share with her. */
let ann: Who;
let tech: Who;
let loner: Who;
const req: Record<"own" | "deptSite" | "deptElsewhere" | "siteOnly" | "neither" | "trashed", string> = { own: "", deptSite: "", deptElsewhere: "", siteOnly: "", neither: "", trashed: "" };

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.savedView.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
}

const setSwitch = (on: boolean) => saveSetting("portal", { ...before, showDepartmentRequests: on });
const setScope = (userId: string, scope: RequestViewScope | string | null) => db.user.update({ where: { id: userId }, data: { requestViewScope: scope } });
/** Which of the test's requests the person may read, by their key. */
async function reads(userId: string) {
  const rows = await db.request.findMany({ where: { AND: [await portalVisibleWhere(userId), { id: { in: Object.values(req) } }] }, select: { id: true } });
  const got = new Set(rows.map((r) => r.id));
  return (Object.keys(req) as (keyof typeof req)[]).filter((k) => got.has(req[k])).sort();
}
/** The same through the list's colleague view (never the person's own). */
async function colleagueView(userId: string) {
  const view = await colleagueRequests(userId);
  if (!view) return null;
  const { rows, total } = await portalRequestRows({ where: { AND: [view.where, { id: { in: Object.values(req) } }] }, sort: null, dir: "desc", page: 1, size: 100, columns: ["requester"] });
  expect(total).toBe(rows.length);
  const got = new Set(rows.map((r) => r.id));
  return { scope: view.scope, keys: (Object.keys(req) as (keyof typeof req)[]).filter((k) => got.has(req[k])).sort() };
}

beforeAll(async () => {
  await cleanup();
  before = await getSetting("portal");
  north = (await db.site.create({ data: { name: `${P}North` } })).id;
  south = (await db.site.create({ data: { name: `${P}South` } })).id;
  sales = (await db.department.create({ data: { name: `${P}Sales` } })).id;
  ops = (await db.department.create({ data: { name: `${P}Ops` } })).id;
  const make = async (key: string, departmentId: string | null, siteId: string | null, userType: "REQUESTER" | "TECHNICIAN" = "REQUESTER") =>
    by(await db.user.create({ data: { email: `${key}${MARK}`, name: `P357 ${key}`, userType, departmentId, siteId } }));
  ann = await make("ann", sales, north);
  tech = await make("tech", sales, north, "TECHNICIAN");
  loner = await make("loner", null, null);
  const raise = async (key: keyof typeof req, who: Who, departmentId: string | null, siteId: string | null) => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${key} printer`, description: "Paper jam", requesterId: who.id }, who, { source: "portal" });
    // Whatever the service worked out, the department and site here are the test's own.
    await db.request.update({ where: { id: r.id }, data: { departmentId, siteId } });
    req[key] = r.id;
  };
  await raise("own", ann, sales, north);
  await raise("deptSite", await make("bea", sales, north), sales, north);
  await raise("deptElsewhere", await make("cal", sales, south), sales, south);
  await raise("siteOnly", await make("dan", ops, north), ops, north);
  await raise("neither", await make("eve", ops, south), ops, south);
  // A colleague's request of her department and site that sits in the trash.
  await raise("trashed", await make("fay", sales, north), sales, north);
  await db.request.update({ where: { id: req.trashed }, data: { isDeleted: true, deletedAt: new Date() } });
});

afterAll(async () => {
  await saveSetting("portal", before);
  await cleanup();
  await db.$disconnect();
});

describe("the scope in force (pure)", () => {
  const person = (requestViewScope: string | null, over: Partial<{ userType: "REQUESTER" | "TECHNICIAN"; departmentId: string | null; siteId: string | null; customerId: string | null }> = {}) => ({
    userType: "REQUESTER" as const,
    requestViewScope,
    departmentId: "d1",
    siteId: "s1",
    customerId: "c1",
    ...over,
  });

  it("is the person's own setting, else the portal setting", () => {
    expect(REQUEST_VIEW_SCOPE_KEYS).toEqual(["own", "department_site", "department", "site", "customer"]);
    expect(viewScopeInForce(person(null), false)).toBe("own");
    expect(viewScopeInForce(person(null), true)).toBe("department");
    expect(viewScopeInForce(person(""), true)).toBe("department");
    for (const scope of REQUEST_VIEW_SCOPE_KEYS) for (const on of [true, false]) expect(viewScopeInForce(person(scope), on)).toBe(scope);
  });

  it("reads a value that is not one of the choices as the narrowest scope, not as unset", () => {
    expect(storedViewScope(null)).toBeNull();
    expect(storedViewScope("")).toBeNull();
    expect(storedViewScope("everything")).toBe("own");
    expect(storedViewScope("SITE")).toBe("own");
    expect(storedViewScope("toString")).toBe("own");
    expect(viewScopeInForce(person("everything"), true)).toBe("own");
    expect(widerRequests(person("everything"), true)).toBeNull();
  });

  it("leaves a technician on the portal setting whatever their row holds", () => {
    expect(viewScopeInForce(person("site", { userType: "TECHNICIAN" }), false)).toBe("own");
    expect(viewScopeInForce(person("own", { userType: "TECHNICIAN" }), true)).toBe("department");
  });

  it("the form stores a requester's choice and nothing for a technician", () => {
    expect(viewScopeToStore("REQUESTER", "site")).toBe("site");
    expect(viewScopeToStore("REQUESTER", null)).toBeNull();
    expect(viewScopeToStore("TECHNICIAN", "site")).toBeNull();
  });

  it("compares the request's department, site and customer fields with the person's own", () => {
    expect(widerRequests(person("own"), true)).toBeNull();
    expect(widerRequests(person("department"), false)).toEqual({ scope: "department", where: { departmentId: "d1", customerId: "c1" } });
    expect(widerRequests(person("department_site"), false)).toEqual({ scope: "department_site", where: { departmentId: "d1", siteId: "s1", customerId: "c1" } });
    expect(widerRequests(person("site"), false)).toEqual({ scope: "site", where: { siteId: "s1", customerId: "c1" } });
    expect(widerRequests(person("customer"), false)).toEqual({ scope: "customer", where: { customerId: "c1" } });
  });

  it("adds nothing when the scope needs a department, site or customer the person lacks", () => {
    expect(widerRequests(person("department", { departmentId: null }), true)).toBeNull();
    expect(widerRequests(person("department_site", { departmentId: null }), true)).toBeNull();
    expect(widerRequests(person("department_site", { siteId: null }), true)).toBeNull();
    expect(widerRequests(person("site", { siteId: null }), true)).toBeNull();
    // Never "every request without a customer".
    expect(widerRequests(person("customer", { customerId: null }), true)).toBeNull();
    // A scope that needs only what they have still works.
    expect(widerRequests(person("site", { departmentId: null }), false)?.where).toEqual({ siteId: "s1", customerId: "c1" });
    expect(widerRequests(person("department", { siteId: null }), false)?.where).toEqual({ departmentId: "d1", customerId: "c1" });
  });

  it("names the list's view and the page's note after the scope: no department wording for the site scope", () => {
    expect(WIDER_VIEW.site).toEqual({ tab: "site", label: "My site's requests", empty: "No other requests from your site." });
    expect(`${WIDER_VIEW.site.label} ${WIDER_VIEW.site.empty}`).not.toMatch(/department/i);
    expect(WIDER_VIEW.department.label).toBe("My department's requests");
    expect(WIDER_VIEW.department_site.label).toBe("My department's requests at my site");
    expect(WIDER_VIEW.department.tab).toBe("department");
    expect(WIDER_VIEW.department_site.tab).toBe("department");
    const other = { editorId: null, approver: false, sharedWith: [], reporteeOf: null };
    expect(readReason(other, "u")).toBe("department");
    expect(readReason(other, "u", "site")).toBe("site");
    expect(readReason(other, "u", "department_site")).toBe("department_site");
    // A nearer reason still comes first.
    expect(readReason({ ...other, sharedWith: ["u"] }, "u", "site")).toBe("shared");
  });
});

describe("what a requester may read", () => {
  it("follows the portal setting while the person's own is not set", async () => {
    await setScope(ann.id, null);
    await setSwitch(false);
    expect(await reads(ann.id)).toEqual(["own"]);
    expect(await colleagueRequests(ann.id)).toBeNull();
    await setSwitch(true);
    // As that switch has always read: the request's department, at any site.
    expect(await reads(ann.id)).toEqual(["deptElsewhere", "deptSite", "own"]);
    expect(await colleagueView(ann.id)).toEqual({ scope: "department", keys: ["deptElsewhere", "deptSite"] });
  });

  it("own requests only, also when the desk-wide switch is on", async () => {
    await setSwitch(true);
    await setScope(ann.id, "own");
    expect(await reads(ann.id)).toEqual(["own"]);
    expect(await colleagueRequests(ann.id)).toBeNull();
  });

  it("each wider scope, with the desk-wide switch off", async () => {
    await setSwitch(false);
    await setScope(ann.id, "department_site");
    expect(await reads(ann.id)).toEqual(["deptSite", "own"]);
    expect(await colleagueView(ann.id)).toEqual({ scope: "department_site", keys: ["deptSite"] });
    await setScope(ann.id, "department");
    expect(await reads(ann.id)).toEqual(["deptElsewhere", "deptSite", "own"]);
    expect(await colleagueView(ann.id)).toEqual({ scope: "department", keys: ["deptElsewhere", "deptSite"] });
    await setScope(ann.id, "site");
    expect(await reads(ann.id)).toEqual(["deptSite", "own", "siteOnly"]);
    expect(await colleagueView(ann.id)).toEqual({ scope: "site", keys: ["deptSite", "siteOnly"] });
  });

  it("is the person's own: the switch being on widens nobody who has a setting", async () => {
    await setSwitch(true);
    await setScope(ann.id, "department_site");
    expect(await reads(ann.id)).toEqual(["deptSite", "own"]);
    await setScope(ann.id, "site");
    // Her site only: not her department's request at the other site, which the switch alone would give.
    expect(await reads(ann.id)).toEqual(["deptSite", "own", "siteOnly"]);
  });

  it("never the trash, in any scope", async () => {
    await setSwitch(true);
    for (const scope of [null, ...REQUEST_VIEW_SCOPE_KEYS]) {
      await setScope(ann.id, scope);
      expect(await reads(ann.id)).not.toContain("trashed");
      expect((await colleagueView(ann.id))?.keys ?? []).not.toContain("trashed");
    }
  });

  it("their own only when the scope needs a department or site they do not have", async () => {
    await setSwitch(true);
    const mine = (await createRequest({ kind: "INCIDENT", subject: `${P}loner printer`, description: "Paper jam", requesterId: loner.id }, loner, { source: "portal" })).id;
    const sees = async () => (await db.request.findMany({ where: { AND: [await portalVisibleWhere(loner.id), { subject: { startsWith: P } }] }, select: { id: true } })).map((r) => r.id);
    for (const scope of [null, ...REQUEST_VIEW_SCOPE_KEYS]) {
      await setScope(loner.id, scope);
      // Not the requests that have no department or site either: nothing compares equal to "none".
      expect({ scope, ids: await sees() }).toEqual({ scope, ids: [mine] });
      expect(await colleagueRequests(loner.id)).toBeNull();
    }
    // A department but no site: the scope that needs both adds nothing, the department one works.
    await db.user.update({ where: { id: ann.id }, data: { siteId: null, requestViewScope: "department_site" } });
    try {
      expect(await reads(ann.id)).toEqual(["own"]);
      await setScope(ann.id, "site");
      expect(await reads(ann.id)).toEqual(["own"]);
      await setScope(ann.id, "department");
      expect(await reads(ann.id)).toEqual(["deptElsewhere", "deptSite", "own"]);
    } finally {
      await db.user.update({ where: { id: ann.id }, data: { siteId: north } });
    }
  });

  it("a value that is not one of the four gives their own only, though the switch is on", async () => {
    await setSwitch(true);
    await setScope(ann.id, "everything");
    expect(await reads(ann.id)).toEqual(["own"]);
    expect(await colleagueRequests(ann.id)).toBeNull();
  });

  it("a technician using the portal follows the portal setting", async () => {
    await setScope(tech.id, "site");
    await setSwitch(false);
    expect(await reads(tech.id)).toEqual([]);
    expect(await colleagueRequests(tech.id)).toBeNull();
    await setSwitch(true);
    expect(await reads(tech.id)).toEqual(["deptElsewhere", "deptSite", "own"]);
    expect((await colleagueRequests(tech.id))?.scope).toBe("department");
  });
});

describe("every reader of the scope", () => {
  it("custom views and search stay inside it", async () => {
    await setSwitch(false);
    const cv = JSON.stringify({ match: "all", conditions: [{ field: "subject", operator: "contains", value: `${P.trim()}` }] });
    const inView = async () => {
      const where = (await portalViewState(ann.id, { cv })).where!;
      const rows = await db.request.findMany({ where: { AND: [where, { id: { in: Object.values(req) } }] }, select: { id: true } });
      return (Object.keys(req) as (keyof typeof req)[]).filter((k) => rows.some((r) => r.id === req[k])).sort();
    };
    await setScope(ann.id, "own");
    expect(await inView()).toEqual(["own"]);
    await setScope(ann.id, "site");
    expect(await inView()).toEqual(["deptSite", "own", "siteOnly"]);
    await setScope(ann.id, "department_site");
    expect(await inView()).toEqual(["deptSite", "own"]);
  });

  it("gives reading, not acting: the rule behind reply, close, cancel and edit stays the person's own", async () => {
    await setSwitch(false);
    await setScope(ann.id, "site");
    const actable = await db.request.findMany({ where: { AND: [portalRequestWhere(ann.id), { id: { in: Object.values(req) } }] }, select: { id: true } });
    expect(actable.map((r) => r.id)).toEqual([req.own]);
    // The colleague view never lists her own.
    expect((await colleagueView(ann.id))?.keys).not.toContain("own");
  });

  it("another person's setting changes nothing for her", async () => {
    await setSwitch(false);
    await setScope(ann.id, "own");
    const bea = await db.user.findFirstOrThrow({ where: { email: `bea${MARK}` } });
    await setScope(bea.id, "site");
    expect(await reads(ann.id)).toEqual(["own"]);
    expect(await reads(bea.id)).toEqual(["deptSite", "own", "siteOnly"]);
  });
});
