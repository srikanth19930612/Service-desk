// Phase 89: requests raised by email include the requester's assets (portal setting), and the
// data archive leaves alone the requests matching its exclusion conditions.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { archiveClosedRequests } from "@/lib/requests/archive";
import { processInboundEmails } from "@/lib/requests/inbound";
import { createRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p89.int.test";
const P = "INTP89 ";
let actor: Actor;
let requesterId = "";
let portal: Awaited<ReturnType<typeof getSetting<"portal">>>;
let closure: Awaited<ReturnType<typeof getSetting<"closure">>>;
const assetIds: string[] = [];

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const assets = await db.asset.findMany({ where: { tag: { startsWith: "INTP89-" } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: [...reqs.map((r) => r.id), ...assets.map((a) => a.id)] } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  [portal, closure] = await Promise.all([getSetting("portal"), getSetting("closure")]);
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P89 Tech", userType: "TECHNICIAN" } });
  actor = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P89 Requester" } })).id;
  const product = await db.product.findFirstOrThrow();
  const state = await db.assetState.findUniqueOrThrow({ where: { systemKey: "in_store" } });
  for (const [tag, userId] of [["INTP89-1", requesterId], ["INTP89-2", requesterId], ["INTP89-3", null]] as const) {
    assetIds.push((await db.asset.create({ data: { name: `${P}Laptop`, tag, productId: product.id, stateId: state.id, userId } })).id);
  }
});

afterAll(async () => {
  await saveSetting("portal", portal);
  await saveSetting("closure", closure);
  await cleanup();
  await db.$disconnect();
});

async function mailIn(subject: string) {
  const msg = await db.emailMessage.create({
    data: { direction: "INBOUND", status: "RECEIVED", messageId: `<${Math.random().toString(36).slice(2)}@p89>`, fromAddress: `req${MARK}`, toAddresses: ["desk@example.com"], subject, textBody: "Hi", headers: {} },
  });
  await processInboundEmails();
  const row = await db.emailMessage.findUniqueOrThrow({ where: { id: msg.id } });
  return db.request.findFirstOrThrow({ where: { id: row.entityId! }, include: { assetLinks: { select: { assetId: true } } } });
}

describe("email requests and assets", () => {
  it("link the requester's assets only when the setting is on", async () => {
    await saveSetting("portal", { ...portal, emailAssets: false });
    expect((await mailIn(`${P}No assets`)).assetLinks).toEqual([]);
    await saveSetting("portal", { ...portal, emailAssets: true });
    const r = await mailIn(`${P}Printer broken`);
    expect(r.assetLinks.map((a) => a.assetId).sort()).toEqual(assetIds.slice(0, 2).sort());
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "asset.linked" } })).toBe(2);
  });
});

describe("data archive", () => {
  it("never archives requests matching the exclusion conditions", async () => {
    const closed = await db.status.findFirstOrThrow({ where: { statusType: "COMPLETED", systemKey: "closed" } });
    const mk = async (subject: string) => {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId }, actor, { source: "console" });
      await db.request.update({ where: { id: r.id }, data: { statusId: closed.id, closedAt: new Date(Date.now() - 400 * 86_400_000) } });
      return r.id;
    };
    const keep = await mk("Audit evidence");
    const go = await mk("Old printer");
    await saveSetting("closure", {
      ...closure,
      archiveClosedAfterDays: 365,
      archiveBy: "closed",
      archiveStatusIds: [],
      archiveExcludeTemplateIds: [],
      archiveExcludeCriteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "evidence" }] },
    });
    await archiveClosedRequests();
    const archived = async (id: string) => (await db.request.findUniqueOrThrow({ where: { id }, select: { archivedAt: true } })).archivedAt;
    expect(await archived(go)).not.toBeNull();
    expect(await archived(keep)).toBeNull();
  });
});
