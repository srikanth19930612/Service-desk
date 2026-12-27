// Phase 508: what e2e/phase508.spec.ts and phase509.spec.ts need in the database. Run through tsx, like e2e/db-tasks.ts.
//
// Usage: tsx e2e/p508-tasks.ts on RUN | status REQUEST_ID | off
//
// "on RUN": an administrator (password in E2E_TMP_PASSWORD) with a notice of one very long word, a
// request of theirs with a task, a change with people whose names are long words, an ordered purchase
// and a draft, and live chat switched on. Prints JSON after "P508 ". "status": the request's status. "off": removes
// what is named "E2E P508" and switches chat off, as it is without a test.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { db } from "../src/lib/db";
import { savePurchase } from "../src/lib/purchases/service";
import { createRequest } from "../src/lib/requests/service";
import { E2E_DOMAIN, E2E_REQUESTER_EMAIL } from "./fixtures";

const NAME = "E2E P508";
const setChat = (value: object) => db.setting.upsert({ where: { key: "chat" }, create: { key: "chat", value }, update: { value } });

async function off() {
  const people = (await db.user.findMany({ where: { email: { startsWith: "e2e-p508-", endsWith: E2E_DOMAIN } }, select: { id: true } })).map((u) => u.id);
  const mine = { startsWith: NAME };
  const ids = [
    ...(await db.request.findMany({ where: { subject: mine }, select: { id: true } })),
    ...(await db.change.findMany({ where: { title: mine }, select: { id: true } })),
    ...(await db.purchaseOrder.findMany({ where: { title: mine }, select: { id: true } })),
  ].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: people } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.change.deleteMany({ where: { id: { in: ids } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.technicianGroup.deleteMany({ where: { name: mine } });
  await db.site.deleteMany({ where: { name: mine } });
  await setChat({ enabled: false, placement: "docked", representativeIds: [], groupIds: [] });
}

async function on(run: string) {
  await off();
  const role = await db.role.findFirstOrThrow({ where: { name: "Administrator" }, select: { id: true } });
  const email = `e2e-p508-${run}${E2E_DOMAIN}`;
  const admin = await db.user.create({ data: { email, name: "E2E P508 Administrator", userType: "TECHNICIAN", passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10), roles: { create: { roleId: role.id } } } });
  const actor = { id: admin.id, name: admin.name, type: "user" as const };
  await db.notification.create({ data: { userId: admin.id, title: `Request updated: ${"averylongword".repeat(16)}`, body: "link".repeat(60) } });
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL }, select: { id: true } });
  const site = await db.site.create({ data: { name: `${NAME} Chennai` } });
  const request = await createRequest({ kind: "INCIDENT", subject: `${NAME} ${run} gate camera`, requesterId: requester.id, technicianId: admin.id, siteId: site.id }, actor);
  await db.requestTask.create({ data: { requestId: request.id, title: "Replace the power supply of the gate camera", ownerId: admin.id, dueAt: new Date(Date.now() + 3 * 86_400_000) } });
  const group = await db.technicianGroup.create({ data: { name: `${NAME} Applications` } });
  const workflow = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } });
  const status = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "CHANGE", systemKey: "planning.default" } } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('change_number_seq')`;
  const change = await db.change.create({
    data: { number: Number(nextval), title: `${NAME} ${run} core switch`, workflowId: workflow.id, stage: "planning", statusId: status.id, requesterId: admin.id, createdById: admin.id, managerId: admin.id, ownerId: admin.id, groupId: group.id },
  });
  await db.workTask.create({ data: { changeId: change.id, title: "Tell the people of the first floor", ownerId: admin.id } });
  const line = (description: string) => ({ description, partNumber: "PN-100", quantity: 4, unitPrice: 12500, taxRate: 18 });
  const order = await savePurchase(null, { title: `${NAME} ${run} cameras`, lines: [line("Outdoor camera with a long lens"), line("Mounting kit")] }, actor);
  await db.purchaseOrder.update({ where: { id: order.id }, data: { status: "ORDERED", orderedAt: new Date() } });
  const draft = await savePurchase(null, { title: `${NAME} ${run} cables`, lines: [line("Cable of 30 metres")] }, actor);
  await setChat({ enabled: true, placement: "docked", representativeIds: [admin.id], groupIds: [] });
  console.log(`P508 ${JSON.stringify({ email, request: request.number, requestId: request.id, change: change.number, order: order.id, draft: draft.id, site: site.name })}`);
}

const [what, a] = process.argv.slice(2);
(what === "on" && /^[a-z0-9]{4,12}$/.test(a ?? "")
  ? on(a)
  : what === "status" && /^[a-z0-9]{10,40}$/.test(a ?? "")
    ? db.request.findUniqueOrThrow({ where: { id: a }, select: { status: { select: { name: true } } } }).then((r) => console.log(`P508 ${JSON.stringify(r.status.name)}`))
    : what === "off"
      ? off()
      : Promise.reject(new Error("Usage: p508-tasks.ts on RUN | status REQUEST_ID | off"))
)
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });