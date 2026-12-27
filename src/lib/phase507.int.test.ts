// Phase 507: smaller faults of the self-test. Only people who can open an order are asked to approve
// it; the member of a group who changed a request is not told of it; requests of two customers are not
// merged; and mails write days and lists as people read them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { notifyEvent } from "@/lib/notify-event";
import type { Grant } from "@/lib/permissions";
import { movePurchaseSteps, savePurchase, submitPurchase } from "@/lib/purchases/service";
import { mergeRequests } from "@/lib/requests/service-extras";
import { createRequest, groupNoticeAddresses } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p507.int.test";
const P = "INTP507 ";
type Key = "asker" | "everywhere" | "atA" | "atB" | "plain" | "member" | "customerA" | "customerB" | "nobodys";
const who = {} as Record<Key, string>;
const site = {} as Record<"a" | "b", string>;
let groupId = "";
let operations: Awaited<ReturnType<typeof getSetting<"operations">>>;
const actor = (key: Key) => ({ id: who[key], name: `P507 ${key}`, type: "user" as const });
const at = (key: Key) => `${key.toLowerCase()}${MARK}`;

async function cleanup() {
  const people = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const orders = (await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((o) => o.id);
  const requests = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...orders, ...requests] } }, { actorId: { in: people } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: [...orders, ...requests, "intp507"] } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.request.updateMany({ where: { id: { in: requests } }, data: { mergedIntoId: null } });
  await db.request.deleteMany({ where: { id: { in: requests } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: orders } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.role.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  operations = await getSetting("operations");
  await saveSetting("operations", { ...operations, poDefaultApproverIds: [], poOwnerApprover: false, poApproverLimit: false });
  const customer = {} as Record<"a" | "b", string>;
  for (const k of ["a", "b"] as const) {
    customer[k] = (await db.customer.create({ data: { name: `${P}Customer ${k}` } })).id;
    site[k] = (await db.site.create({ data: { name: `${P}Site ${k}`, customerId: customer[k] } })).id;
  }
  const role = async (name: string, scope: Grant["scope"]) => (await db.role.create({ data: { name: `${P}${name}`, permissions: { create: [{ module: "purchases", action: "approve", scope }] } } })).id;
  const all = await role("all", "ALL");
  const some = await role("site", "SITE");
  const person = async (key: Key, data: object = {}) => {
    who[key] = (await db.user.create({ data: { email: at(key), name: `P507 ${key}`, userType: "TECHNICIAN", ...data } })).id;
  };
  await person("asker");
  await person("everywhere", { roles: { create: { roleId: all } } });
  await person("atA", { siteId: site.a, roles: { create: { roleId: some } } });
  await person("atB", { siteId: site.b, roles: { create: { roleId: some } } });
  await person("plain");
  await person("member");
  await person("customerA", { userType: "REQUESTER", customerId: customer.a });
  await person("customerB", { userType: "REQUESTER", customerId: customer.b });
  await person("nobodys", { userType: "REQUESTER" });
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Group`, notifyUpdated: true, notifyNew: true, members: { create: [{ userId: who.member }, { userId: who.plain }] } } })).id;
});
afterAll(async () => {
  await saveSetting("operations", operations);
  await cleanup();
  await db.$disconnect();
});

const order = (title: string, siteId: string | null) => savePurchase(null, { title: `${P}${title}`, siteId, lines: [{ description: "Camera", quantity: 2, unitPrice: 100 }] }, actor("asker"));
const asked = async (orderId: string) => {
  const mails = await db.emailMessage.findMany({ where: { entityType: "PurchaseOrder", entityId: orderId }, select: { toAddresses: true } });
  return [...new Set(mails.flatMap((m) => m.toAddresses))].filter((a) => a.endsWith(MARK)).sort();
};

describe("who is asked to approve an order", () => {
  it("is everybody whose right to approve reaches it, and nobody else", async () => {
    const a = await order("of site A", site.a);
    await submitPurchase(a.id, actor("asker"));
    expect(await asked(a.id)).toEqual([at("atA"), at("everywhere")]);
    const none = await order("of no site", null);
    await submitPurchase(none.id, actor("asker"));
    expect(await asked(none.id)).toEqual([at("everywhere")]);
  });

  it("is said when none of the named approvers can open it, before it is sent", async () => {
    await saveSetting("operations", { ...(await getSetting("operations")), poDefaultApproverIds: [who.atB, who.plain] });
    const a = await order("named", site.a);
    await expect(submitPurchase(a.id, actor("asker"))).rejects.toThrow('None of the approvers of "Default approvers" can open this order');
    expect(await db.purchaseOrder.findUniqueOrThrow({ where: { id: a.id }, select: { status: true } })).toEqual({ status: "DRAFT" });
    const b = await order("named, at B", site.b);
    await submitPurchase(b.id, actor("asker"));
    expect(await asked(b.id)).toEqual([at("atB")]);

    // Handing a step on: the new approver must be able to open it too.
    const to = (key: Key) => ({ id: who[key], name: `P507 ${key}`, email: at(key) });
    expect(await movePurchaseSteps(to("atB"), to("atA"), actor("asker"))).toEqual([{ name: expect.any(String), why: "P507 atA's role does not reach it" }]);
    expect(await movePurchaseSteps(to("atB"), to("everywhere"), actor("asker"))).toEqual(["moved"]);
    await saveSetting("operations", { ...(await getSetting("operations")), poDefaultApproverIds: [] });
  });
});

describe("a group's notices", () => {
  it("leave out the member who made the change", async () => {
    for (const notice of ["new", "updated"] as const) {
      expect([notice, (await groupNoticeAddresses(db, groupId, notice)).sort()]).toEqual([notice, [at("member"), at("plain")]]);
      expect([notice, await groupNoticeAddresses(db, groupId, notice, who.member)]).toEqual([notice, [at("plain")]]);
    }
  });
});

describe("merging", () => {
  const raise = (key: Key) => createRequest({ kind: "INCIDENT", subject: `${P}${key}`, requesterId: who[key] }, actor("asker"));
  it("is refused between two customers, and nothing changes; within one, or with a person of none, it works", async () => {
    const [a, a2, b, none] = [await raise("customerA"), await raise("customerA"), await raise("customerB"), await raise("nobodys")];
    await expect(mergeRequests(a.id, [a2.id, b.id], actor("asker"))).rejects.toThrow("belongs to another customer");
    expect(await db.request.count({ where: { id: { in: [a2.id, b.id] }, mergedIntoId: null, status: { statusType: { not: "COMPLETED" } } } })).toBe(2);
    await mergeRequests(a.id, [a2.id, none.id], actor("asker"));
    expect(await db.request.count({ where: { mergedIntoId: a.id } })).toBe(2);
  });
});

describe("the words of a mail", () => {
  it("join a list of several lines with commas in the subject, and keep it a list in the text", async () => {
    await notifyEvent(db, "asset.assigned.user", { "asset.list": "AST-2 Meera's laptop\nAST-24 16 GB memory", "user.name": "Meera" }, [at("customerA")], { entityType: "Test", entityId: "intp507" });
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityType: "Test", entityId: "intp507" } });
    expect(mail.subject).toBe("Please confirm you received: AST-2 Meera's laptop, AST-24 16 GB memory");
    expect(mail.textBody).toContain("AST-2 Meera's laptop\nAST-24 16 GB memory");
  });
});