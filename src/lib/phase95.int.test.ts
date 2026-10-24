// Phase 95: a request raised by email keeps the addresses the email went to and was copied to,
// and business rules route it with the To and Cc conditions (one support address per group).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { processInboundEmails } from "@/lib/requests/inbound";
import { criteriaWhere } from "@/lib/requests/criteria-where";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p95.int.test";
const P = "INTP95 ";
const SALES = `sales-help${MARK}`;
let groupId = "";
let requesterId = "";
let actor: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.businessRule.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P95 Tech", userType: "TECHNICIAN" } });
  actor = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P95 Requester" } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Sales desk`, email: SALES } })).id;
  await db.businessRule.create({
    data: {
      name: `${P}Mail to the sales address`,
      sortOrder: -1,
      onCreate: true,
      criteria: { match: "all", conditions: [{ field: "to", operator: "is", value: SALES.toUpperCase() }] },
      actions: [{ type: "set", field: "groupId", value: groupId }],
    },
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

async function mailIn(subject: string, to: string[], cc: string[] = []) {
  const msg = await db.emailMessage.create({
    data: { direction: "INBOUND", status: "RECEIVED", messageId: `<${Math.random().toString(36).slice(2)}@p95>`, fromAddress: `req${MARK}`, toAddresses: to, ccAddresses: cc, subject, textBody: "Hi", headers: {} },
  });
  await processInboundEmails();
  const row = await db.emailMessage.findUniqueOrThrow({ where: { id: msg.id } });
  return db.request.findUniqueOrThrow({ where: { id: row.entityId! } });
}

describe("requests raised by email", () => {
  it("keep the To and Cc, and a rule on To routes them to the address's group", async () => {
    const sales = await mailIn(`${P}Quote needed`, [SALES, "desk@example.com"], [`Boss${MARK}`]);
    expect(sales.emailTo).toEqual([SALES, "desk@example.com"]);
    expect(sales.emailCc).toEqual([`boss${MARK}`]);
    expect(sales.groupId).toBe(groupId);

    const other = await mailIn(`${P}Printer`, ["desk@example.com"]);
    expect(other.groupId).not.toBe(groupId);
    expect(other.emailCc).toEqual([]);

    // The request list's conditions find them by address too.
    const found = await db.request.findMany({ where: { AND: [{ requesterId }, criteriaWhere({ match: "all", conditions: [{ field: "to", operator: "is", value: SALES }] })] }, select: { id: true } });
    expect(found.map((r) => r.id)).toEqual([sales.id]);
  });

  it("keep their addresses on later saves, and requests typed in have none", async () => {
    const typed = await createRequest({ kind: "INCIDENT", subject: `${P}Typed`, requesterId }, actor, { source: "console" });
    expect(typed.emailTo).toEqual([]);
    const sales = await db.request.findFirstOrThrow({ where: { requesterId, subject: `${P}Quote needed` } });
    await updateRequest(sales.id, { subject: `${P}Quote needed soon` }, actor);
    expect((await db.request.findUniqueOrThrow({ where: { id: sales.id } })).emailTo).toEqual([SALES, "desk@example.com"]);
  });
});
