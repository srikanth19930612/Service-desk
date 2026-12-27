// Phase 500: a customer's people. Which requests someone with "All requests of their customer" may
// read, whom a requester may involve, and the forms and home pages kept for a customer. The point of
// every test here is the other customer: its people, requests and pages must never show.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveCompanyViewers } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { colleagueRequests, loadPortalProfile, peopleInScope, portalVisibleWhere, visibleTemplates } from "@/lib/portal";
import { areaSql, widerScopes } from "@/lib/portal-dashboard";
import { homeLayoutFor, STANDARD_LAYOUT } from "@/lib/portal-pages";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p500.int.test";
const P = "INTP500 ";
type Key = "asha" | "bala" | "chitra" | "dev" | "staff";
const who = {} as Record<Key, string>;
const req = {} as Record<Key | "atSite" | "trashed", string>;
let acme: string;
let bolt: string;
let acmeSite: string;

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...uids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.portalPage.deleteMany({ where: { name: { startsWith: P } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
}

const setScope = (id: string, requestViewScope: string | null) => db.user.update({ where: { id }, data: { requestViewScope } });
/** Which of the test's requests the person may read. */
async function reads(userId: string) {
  const rows = await db.request.findMany({ where: { AND: [await portalVisibleWhere(userId), { id: { in: Object.values(req) } }] }, select: { id: true } });
  const got = new Set(rows.map((r) => r.id));
  return (Object.keys(req) as (keyof typeof req)[]).filter((k) => got.has(req[k])).sort();
}

beforeAll(async () => {
  await cleanup();
  acme = (await db.customer.create({ data: { name: `${P}Acme` } })).id;
  bolt = (await db.customer.create({ data: { name: `${P}Bolt` } })).id;
  acmeSite = (await db.site.create({ data: { name: `${P}Acme plant`, customerId: acme } })).id;
  const boltSite = (await db.site.create({ data: { name: `${P}Bolt office`, customerId: bolt } })).id;
  const make = async (key: Key, customerId: string | null, siteId: string | null, userType: "REQUESTER" | "TECHNICIAN" = "REQUESTER") => {
    who[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P500 ${key}`, userType, customerId, siteId } })).id;
  };
  await make("asha", acme, null);
  await make("bala", acme, acmeSite);
  await make("chitra", bolt, boltSite);
  // Dev works at Acme's site and belongs to no customer.
  await make("dev", null, acmeSite);
  await make("staff", null, null, "TECHNICIAN");
  const raise = async (key: keyof typeof req, by: Key, siteId?: string) => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, description: "Camera offline", requesterId: who[by], ...(siteId ? { siteId } : {}) }, { id: who[by], name: by, type: "user" }, { source: "portal" });
    req[key] = r.id;
  };
  await raise("asha", "asha");
  await raise("bala", "bala");
  await raise("chitra", "chitra");
  await raise("staff", "staff");
  // Raised by our own staff for Acme's site: Acme's request.
  await raise("atSite", "staff", acmeSite);
  await raise("dev", "dev");
  await raise("trashed", "bala");
  await db.request.update({ where: { id: req.trashed }, data: { isDeleted: true, deletedAt: new Date() } });
  // Dev's own request is made nobody's, to show that "no customer" is never a company to share.
  await db.request.update({ where: { id: req.dev }, data: { customerId: null } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("All requests of their customer", () => {
  it("reads the whole company's requests, and nothing of another customer, of nobody or in the trash", async () => {
    expect(await reads(who.asha)).toEqual(["asha"]);
    await setScope(who.asha, "customer");
    expect(await reads(who.asha)).toEqual(["asha", "atSite", "bala"]);
    const view = await colleagueRequests(who.asha);
    expect(view).toMatchObject({ scope: "customer", area: { customerId: acme } });
    // The other people of the company, and the other customer, read as before.
    expect(await reads(who.bala)).toEqual(["bala"]);
    expect(await reads(who.chitra)).toEqual(["chitra"]);
  });

  it("gives someone without a customer their own requests only, though their site is a customer's", async () => {
    await setScope(who.dev, "customer");
    expect(await reads(who.dev)).toEqual(["dev"]);
    expect(await colleagueRequests(who.dev)).toBeNull();
    await setScope(who.dev, null);
  });

  it("moves with the person: at another customer they read that one's, and lose the first's", async () => {
    await db.user.update({ where: { id: who.asha }, data: { customerId: bolt } });
    expect(await reads(who.asha)).toEqual(["asha", "chitra"]);
    await db.user.update({ where: { id: who.asha }, data: { customerId: null } });
    expect(await reads(who.asha)).toEqual(["asha"]);
    await db.user.update({ where: { id: who.asha }, data: { customerId: acme } });
  });

  it("counts the same requests on the dashboard, in SQL as in the list", async () => {
    const scopes = await widerScopes(who.asha);
    expect(scopes.map((s) => [s.view, s.tab, s.label])).toEqual([["customer", "customer", "My company's requests"]]);
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Request" r WHERE ${scopes[0].sql}`;
    expect(n).toBe(2);
    expect(await db.request.count({ where: scopes[0].where })).toBe(2);
  });

  it("refuses a view that compares nothing, which would count every customer's requests", () => {
    expect(() => areaSql({})).toThrow();
    expect(() => areaSql({ customerId: undefined })).toThrow();
  });
});

describe("whom a requester may involve", () => {
  it("offers the requesters of the same customer only", async () => {
    const names = async (key: Key) => {
      const where = peopleInScope(await loadPortalProfile(who[key]), "requesters_customer");
      return where ? (await db.user.findMany({ where: { AND: [where, { email: { endsWith: MARK } }] }, orderBy: { name: "asc" }, select: { name: true } })).map((u) => u.name) : null;
    };
    expect(await names("asha")).toEqual(["P500 bala"]);
    expect(await names("chitra")).toEqual([]);
    expect(await names("dev")).toBeNull();
  });
});

describe("forms and home pages of a customer", () => {
  it("offers a form kept for a customer to its people only", async () => {
    const t = await db.requestTemplate.create({ data: { name: `${P}Acme camera form`, kind: "INCIDENT", showToRequester: true, isActive: true, visibility: { customerIds: [acme] } } });
    const offered = async (key: Key) => (await visibleTemplates(await loadPortalProfile(who[key]))).some((x) => x.id === t.id);
    expect([await offered("asha"), await offered("bala"), await offered("chitra"), await offered("dev")]).toEqual([true, true, false, false]);
  });

  it("gives a customer's people their own home page", async () => {
    const page = await db.portalPage.create({ data: { name: `${P}Acme home`, customerIds: [acme], widgets: ["announcements"], columns: 1 } });
    const home = async (key: Key) => {
      const p = await loadPortalProfile(who[key]);
      return (await homeLayoutFor(p.userGroupIds, p.customerId)).page?.id ?? null;
    };
    expect([await home("asha"), await home("chitra"), await home("dev")]).toEqual([page.id, null, null]);
    await db.portalPage.delete({ where: { id: page.id } });
    expect(await homeLayoutFor([], acme)).toEqual(STANDARD_LAYOUT);
  });
});

describe("choosing them on the customer's page", () => {
  it("sets and clears its own people only, keeps another choice of theirs, and leaves a line in the audit log", async () => {
    await setScope(who.asha, null);
    await setScope(who.bala, "site");
    const scope = async (key: Key) => (await db.user.findUniqueOrThrow({ where: { id: who[key] }, select: { requestViewScope: true } })).requestViewScope;
    // Chitra belongs to the other customer, and staff is a technician: naming them here does nothing.
    expect(await saveCompanyViewers(who.staff, acme, [who.asha, who.chitra, who.staff])).toEqual({ changed: 1, viewers: 1 });
    expect([await scope("asha"), await scope("bala"), await scope("chitra"), await scope("staff")]).toEqual(["customer", "site", null, null]);
    expect(await db.auditLog.count({ where: { entityType: "User", entityId: who.asha, actorId: who.staff } })).toBe(1);
    expect(await saveCompanyViewers(who.staff, acme, [who.asha])).toEqual({ changed: 0, viewers: 1 });
    expect(await saveCompanyViewers(who.staff, acme, [])).toEqual({ changed: 1, viewers: 0 });
    expect([await scope("asha"), await scope("bala")]).toEqual([null, "site"]);
  });
});
