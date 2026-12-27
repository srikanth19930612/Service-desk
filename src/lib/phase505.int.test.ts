// Phase 505: two faults a full self-test found. A department (or "everyone") may hold people of
// several customers: whom a requester may involve and whose requests they may read stay inside their
// own company now. And purchase orders waiting for a person's decision show under My pending approvals.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { pendingApprovalCount, pendingDecisions } from "@/lib/my-approvals";
import { colleagueRequests, loadPortalProfile, peopleInScope, portalVisibleWhere } from "@/lib/portal";
import { widerScopes } from "@/lib/portal-dashboard";
import { PEOPLE_SCOPE_KEYS } from "@/lib/portal-scope";
import { pendingPurchases } from "@/lib/purchases/pending";
import { canDecideStep, decidePurchase, savePurchase, submitPurchase } from "@/lib/purchases/service";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p505.int.test";
const P = "INTP505 ";
type Key = "asha" | "arun" | "bySite" | "bela" | "nita" | "nora" | "tech" | "asker" | "first" | "second" | "small" | "denied";
const who = {} as Record<Key, string>;
const req = {} as Record<"asha" | "arun" | "bySite" | "bela" | "nita", string>;
let before: { portal: Awaited<ReturnType<typeof getSetting<"portal">>>; operations: Awaited<ReturnType<typeof getSetting<"operations">>> };

async function cleanup() {
  const people = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const requests = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const orders = (await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...requests, ...orders, ...people] } }, { actorId: { in: people } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...requests, ...orders] } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.request.deleteMany({ where: { id: { in: requests } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: orders } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.role.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  before = { portal: await getSetting("portal"), operations: await getSetting("operations") };
  await saveSetting("portal", { ...before.portal, showDepartmentRequests: true });
  const acme = (await db.customer.create({ data: { name: `${P}Acme` } })).id;
  const bolt = (await db.customer.create({ data: { name: `${P}Bolt` } })).id;
  const acmeSite = (await db.site.create({ data: { name: `${P}Acme plant`, customerId: acme } })).id;
  // One department for everybody, of no site: what desks have for "Accounts".
  const departmentId = (await db.department.create({ data: { name: `${P}Accounts` } })).id;
  const make = async (key: Key, data: object = {}) => {
    who[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P505 ${key}`, userType: "REQUESTER", departmentId, ...data } })).id;
  };
  await make("asha", { customerId: acme });
  await make("arun", { customerId: acme });
  await make("bySite", { siteId: acmeSite });
  await make("bela", { customerId: bolt });
  await make("nita");
  await make("nora");
  const approver = (await db.role.create({ data: { name: `${P}Approver`, permissions: { create: [{ module: "purchases", action: "approve", scope: "ALL" }, { module: "purchases", action: "view", scope: "ALL" }] } } })).id;
  const technician = { userType: "TECHNICIAN" };
  const approves = { ...technician, roles: { create: { roleId: approver } } };
  await make("tech", technician);
  await make("asker", approves);
  await make("first", approves);
  await make("second", approves);
  await make("small", { ...approves, poApprovalLimit: 10 });
  await make("denied", technician);
  for (const key of ["asha", "arun", "bySite", "bela", "nita"] as const) {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, description: "Private", requesterId: who[key] }, { id: who[key], name: key, type: "user" }, { source: "portal" });
    await db.request.update({ where: { id: r.id }, data: { departmentId } });
    req[key] = r.id;
  }
});
afterAll(async () => {
  await saveSetting("portal", before.portal);
  await saveSetting("operations", before.operations);
  await cleanup();
  await db.$disconnect();
});

const names = (ids: string[], from: Record<string, string>) => Object.keys(from).filter((k) => ids.includes(from[k])).sort();
const reads = async (key: Key) => names((await db.request.findMany({ where: { AND: [await portalVisibleWhere(who[key]), { id: { in: Object.values(req) } }] }, select: { id: true } })).map((r) => r.id), req);

describe("a department shared by two customers", () => {
  it("shows a person the requests of their own company in it, and no other's", async () => {
    expect({ asha: await reads("asha"), bySite: await reads("bySite"), bela: await reads("bela"), nita: await reads("nita"), nora: await reads("nora") }).toEqual({
      asha: ["arun", "asha", "bySite"],
      bySite: ["arun", "asha", "bySite"],
      bela: ["bela"],
      nita: ["nita"],
      nora: ["nita"],
    });
  });

  it("counts the same in the list and on the dashboard", async () => {
    for (const key of ["asha", "bela", "nora"] as const) {
      const list = (await colleagueRequests(who[key]))!;
      const listed = await db.request.count({ where: { AND: [list.where, { subject: { startsWith: P } }] } });
      const [view] = await widerScopes(who[key]);
      const all = await db.request.count({ where: list.where });
      const [{ n }] = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "Request" r WHERE ${view.sql}`;
      expect([key, Number(n), listed]).toEqual([key, all, { asha: 2, bela: 0, nora: 1 }[key]]);
    }
  });

  it("offers only people of the own company, whichever choice the desk made", async () => {
    const offered = async (key: Key, scope: (typeof PEOPLE_SCOPE_KEYS)[number]) => {
      const where = peopleInScope(await loadPortalProfile(who[key]), scope);
      return where ? names((await db.user.findMany({ where: { AND: [where, { email: { endsWith: MARK } }] }, select: { id: true } })).map((u) => u.id), who) : [];
    };
    const requesters = (list: string[]) => list.filter((k) => ["asha", "arun", "bySite", "bela", "nita", "nora"].includes(k));
    for (const scope of ["requesters_department", "requesters_all", "department", "all"] as const) {
      expect([scope, requesters(await offered("asha", scope))]).toEqual([scope, ["arun", "bySite"]]);
      expect([scope, requesters(await offered("bySite", scope))]).toEqual([scope, ["arun", "asha"]]);
      expect([scope, requesters(await offered("bela", scope))]).toEqual([scope, []]);
      expect([scope, requesters(await offered("nita", scope))]).toEqual([scope, ["nora"]]);
      // Technicians work for every customer: the choices of "users" name them, those of "requesters" do not.
      expect([scope, (await offered("bela", scope)).includes("tech")]).toEqual([scope, !scope.startsWith("requesters")]);
    }
  });
});

describe("purchase orders waiting for a decision", () => {
  it("show to the approvers of the current step alone, and count", async () => {
    const actor = (key: Key) => ({ id: who[key], name: key, type: "user" as const });
    const mine = async (key: Key) => (await pendingPurchases(who[key])).filter((p) => p.title.startsWith(P)).map((p) => p.title);
    const counts = async () => Object.fromEntries(await Promise.all((["asker", "first", "second", "denied"] as const).map(async (k) => [k, await pendingApprovalCount(who[k])])));
    const start = await counts();
    await saveSetting("operations", { ...before.operations, poDefaultApproverIds: [who.first], poOwnerApprover: false, poApproverLimit: true });
    const po = await savePurchase(null, { title: `${P}Monitors`, lines: [{ description: "Monitor", quantity: 3, unitPrice: 100 }] }, actor("asker"));
    expect(await mine("first")).toEqual([]);
    await submitPurchase(po.id, actor("asker"));
    await db.purchaseApproval.deleteMany({ where: { orderId: po.id, sortOrder: { gt: 0 } } });
    await db.purchaseApproval.create({ data: { orderId: po.id, levelName: "Anyone", approverIds: [], sortOrder: 1 } });

    expect({ asker: await mine("asker"), first: await mine("first"), second: await mine("second"), small: await mine("small"), denied: await mine("denied"), requester: await mine("asha") }).toEqual({ asker: [], first: [`${P}Monitors`], second: [], small: [], denied: [], requester: [] });
    expect(await counts()).toEqual({ ...start, first: (start.first as number) + 1 });
    const [row] = (await pendingDecisions(who.first, 50)).filter((d) => d.kind === "purchase");
    expect(row).toMatchObject({ title: `${P}Monitors`, what: "Purchase order approval", href: `/purchases/${po.id}` });
    expect((await pendingPurchases(who.first))[0]).toMatchObject({ step: "Default approvers", total: 300, requestedBy: "P505 asker" });

    // The next step is open to anyone who may approve that much; the list says what the order's page does.
    await decidePurchase(po.id, true, null, actor("first"));
    for (const key of ["asker", "second", "small"] as const) expect([key, (await mine(key)).length === 1]).toEqual([key, await canDecideStep(po.id, who[key])]);
    expect([await mine("second"), await mine("small")]).toEqual([[`${P}Monitors`], []]);
    await decidePurchase(po.id, true, null, actor("second"));
    expect(await mine("second")).toEqual([]);
    expect(await counts()).toEqual(start);
  });
});