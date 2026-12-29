// Run by global setup/teardown through tsx (the Prisma client is ESM).
// Usage: tsx e2e/db-tasks.ts setup|teardown  (setup reads passwords from env)
import "dotenv/config";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN, E2E_EDITOR_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

/** Phase 421: every run's customer mail domain ends with this. */
const P421_DOMAIN = ".p421.e2e.test";

/** Phase 435: a reminder of the test admin long past its time (the desk itself takes only future ones). */
async function p435(note: string) {
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } });
  await db.reminder.create({ data: { userId: admin.id, note, remindAt: new Date("2020-01-02T09:00:00Z"), sentAt: new Date() } });
}

/** Phase 437: requests, tasks, a reminder and an announcement for the administrator, all named after the run. */
async function p437(run: string) {
  const tag = `E2E P437 ${run}`;
  const [admin, requester, open] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } }),
    db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL }, select: { id: true } }),
    db.status.findUniqueOrThrow({ where: { systemKey: "open" }, select: { id: true } }),
  ]);
  // Long past, so each comes first in its list however many others are waiting.
  const past = new Date("2020-01-02T09:00:00Z");
  const raise = async (name: string, data: { technicianId?: string; resolutionDueAt: Date }) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    return db.request.create({ data: { number: Number(nextval), subject: `${tag} ${name}`, requesterId: requester.id, createdById: requester.id, statusId: open.id, ...data } });
  };
  // Due in a minute, or already: today either way, whatever the hour of the run.
  await raise("first", { resolutionDueAt: new Date() });
  await raise("second", { resolutionDueAt: new Date() });
  const mine = await raise("mine", { technicianId: admin.id, resolutionDueAt: past });
  await db.requestTask.create({ data: { requestId: mine.id, title: `${tag} late task`, ownerId: admin.id, dueAt: past } });
  await db.reminder.create({ data: { userId: admin.id, note: `${tag} reminder`, remindAt: past, sentAt: new Date() } });
  await db.announcement.create({ data: { title: `${tag} news`, body: "For the desk.", startsAt: new Date(Date.now() - 1000), createdById: admin.id } });
}

/**
 * Phase 515: "on": sign-in with Microsoft is offered and the account is linked to a Microsoft user;
 * prints the setting as it was. "off": puts that setting back.
 */
async function p515(what: string, email?: string) {
  const key = "entraSignIn";
  if (what === "off") {
    const before = JSON.parse(process.env.E2E_P515_BEFORE!) as Prisma.InputJsonValue | null;
    if (before === null) await db.setting.deleteMany({ where: { key } });
    else await db.setting.update({ where: { key }, data: { value: before } });
    return;
  }
  const before = (await db.setting.findUnique({ where: { key } }))?.value ?? null;
  const value = { ...((before ?? {}) as Prisma.JsonObject), enabled: true, tenant: "0e0e0e0e-5151-2222-3333-444444444444", clientId: "c2c2c2c2-5151-bbbb-cccc-dddddddddddd", secret: "v1:e2e-not-a-real-secret" } as Prisma.InputJsonObject;
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  await db.user.update({ where: { email }, data: { entraOid: randomUUID() } });
  console.log(`P515 ${JSON.stringify(before)}`);
}
async function cleanup() {
  // Phase 418: a privacy notice a failed run left on would send every later sign-in to it.
  await db.setting.deleteMany({ where: { key: "privacyNotice" } });
  await db.accessReview.deleteMany({ where: { note: { startsWith: "E2E " } } });
  await db.backupRun.deleteMany({ where: { name: { startsWith: "E2E-" } } });
  await db.restoreDrill.deleteMany({ where: { backupName: { startsWith: "E2E-" } } });
  // Phase 421: the customers test's people write from their own mail domain.
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: E2E_DOMAIN } }, { email: { endsWith: P421_DOMAIN } }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  // Phase 423: a customer with service contracts is not deleted, so the test's contracts go first.
  await db.serviceContract.deleteMany({ where: { customer: { name: { startsWith: "E2E " } } } });
  await db.customer.deleteMany({ where: { name: { startsWith: "E2E " } } });
  // Phase 513: the automations a test's administrator switched on, and the Management list it chose.
  await db.automation.deleteMany({ where: { createdById: { in: ids } } });
  await db.automationRun.deleteMany({ where: { name: { startsWith: "E2E " } } });
  const management = (await db.setting.findUnique({ where: { key: "managementList" } }))?.value as { userIds?: string[] } | undefined;
  if (management?.userIds?.some((id) => ids.includes(id))) await db.setting.update({ where: { key: "managementList" }, data: { value: { userIds: management.userIds.filter((id) => !ids.includes(id)) } } });
  // Phase 422: the vault test's logins and their log.
  await db.credentialEvent.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { label: { startsWith: "E2E " } }] } });
  await db.credential.deleteMany({ where: { systemName: { startsWith: "E2E " } } });
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: "E2E " } }] }, select: { id: true } });
  const reqIds = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqIds } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: reqIds } } });
  await db.request.deleteMany({ where: { id: { in: reqIds } } });
  // Phase 423: the SLA the service contract test names.
  await db.sla.deleteMany({ where: { name: { startsWith: "E2E P423 " } } });
  const problems = await db.problem.findMany({ where: { title: { startsWith: "E2E " } }, select: { id: true } });
  const problemIds = problems.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { entityType: "Problem", entityId: { in: problemIds } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Problem", entityId: { in: problemIds } } });
  await db.problem.deleteMany({ where: { id: { in: problemIds } } });
  const changes = await db.change.findMany({ where: { title: { startsWith: "E2E " } }, select: { id: true } });
  const changeIds = changes.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { entityType: "Change", entityId: { in: changeIds } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Change", entityId: { in: changeIds } } });
  await db.change.deleteMany({ where: { id: { in: changeIds } } });
  const releases = await db.release.findMany({ where: { title: { startsWith: "E2E " } }, select: { id: true } });
  const releaseIds = releases.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Release", entityId: { in: releaseIds } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Release", entityId: { in: releaseIds } } });
  await db.release.deleteMany({ where: { id: { in: releaseIds } } });
  await db.changeWindow.deleteMany({ where: { name: { startsWith: "E2E " } } });
  const pos = await db.purchaseOrder.findMany({ where: { OR: [{ title: { startsWith: "E2E " } }, { title: { startsWith: "Restock: E2E " } }] }, select: { id: true } });
  const contracts = await db.contract.findMany({ where: { name: { startsWith: "E2E " } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: "E2E " } }, select: { id: true, milestones: { select: { id: true } } } });
  const schedules = await db.maintenanceSchedule.findMany({ where: { name: { startsWith: "E2E " } }, select: { id: true } });
  const ops = [...pos, ...contracts, ...projects, ...projects.flatMap((p) => p.milestones), ...schedules].map((r) => r.id);
  // Assets received on test orders carry product names, so find them through the order.
  const received = await db.asset.findMany({ where: { purchaseLine: { orderId: { in: pos.map((p) => p.id) } } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: [...ops, ...received.map((a) => a.id)] } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...ops, ...received.map((a) => a.id)] } } });
  await db.asset.deleteMany({ where: { id: { in: received.map((a) => a.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.contract.updateMany({ where: { id: { in: contracts.map((c) => c.id) } }, data: { renewedFromId: null } });
  await db.contract.deleteMany({ where: { id: { in: contracts.map((c) => c.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.maintenanceSchedule.deleteMany({ where: { id: { in: schedules.map((s) => s.id) } } });
  const reports = await db.report.findMany({ where: { name: { startsWith: "E2E " } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { entityType: "Report", entityId: { in: reports.map((r) => r.id) } } });
  await db.report.deleteMany({ where: { id: { in: reports.map((r) => r.id) } } });
  const assets = await db.asset.findMany({ where: { name: { startsWith: "E2E " } }, select: { id: true } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: "E2E " } }, select: { id: true } });
  const licenses = await db.softwareLicense.findMany({ where: { name: { startsWith: "E2E " } }, select: { id: true } });
  const stage5 = [...assets, ...cis, ...licenses].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: stage5 } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: stage5 } } });
  // Business views (Phase 170) would go with their base CI; their history rows go first.
  const views = await db.businessView.findMany({ where: { OR: [{ name: { startsWith: "E2E " } }, { baseCiId: { in: cis.map((c) => c.id) } }] }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "BusinessView", entityId: { in: views.map((v) => v.id) } } });
  await db.businessView.deleteMany({ where: { id: { in: views.map((v) => v.id) } } });
  // Baseline configurations (Phase 171) and their history; their baselines go with them.
  const configs = await db.baselineConfiguration.findMany({ where: { name: { startsWith: "E2E " } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "BaselineConfiguration", entityId: { in: configs.map((c) => c.id) } } });
  await db.baselineConfiguration.deleteMany({ where: { id: { in: configs.map((c) => c.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.ciDowntime.deleteMany({ where: { description: { startsWith: "E2E " } } });
  // Task history lines whose task is gone (tasks go with the records deleted above).
  await db.$executeRaw`DELETE FROM "AuditLog" a WHERE a."entityType" = 'Task'
    AND NOT EXISTS (SELECT 1 FROM "RequestTask" t WHERE t.id = a."entityId")
    AND NOT EXISTS (SELECT 1 FROM "WorkTask" t WHERE t.id = a."entityId")
    AND NOT EXISTS (SELECT 1 FROM "ProjectTask" t WHERE t.id = a."entityId")`;
  await db.softwareLicense.deleteMany({ where: { id: { in: licenses.map((l) => l.id) } } });
  await db.asset.updateMany({ where: { id: { in: assets.map((a) => a.id) } }, data: { parentId: null } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.cab.deleteMany({ where: { name: { startsWith: "E2E " } } });
  // Setup lists made by the Phase 38 tests, once nothing uses them.
  await db.projectRole.deleteMany({ where: { name: { startsWith: "E2E " }, members: { none: {} } } });
  await db.projectStatus.deleteMany({ where: { name: { startsWith: "E2E " }, projects: { none: {} } } });
  await db.ciState.deleteMany({ where: { name: { startsWith: "E2E " }, cis: { none: {} } } });
  await db.businessRule.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.trigger.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.customMenuItem.deleteMany({ where: { label: { startsWith: "E2E " } } });
  // Phase 246: global variable groups the specs made (their names cannot hold spaces).
  await db.globalVariableGroup.deleteMany({ where: { name: { startsWith: "E2E" } } });
  await db.customAction.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.announcement.deleteMany({ where: { title: { startsWith: "E2E " } } });
  // Reminders stay listed until completed, so leftovers would pile up across runs.
  await db.reminder.deleteMany({ where: { note: { startsWith: "E2E " } } });
  // Change and release roles made by the tests (unique names, so retries do not collide).
  await db.stageRole.deleteMany({ where: { name: { startsWith: "E2E " }, systemKey: null } });
  await db.responseTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.changeTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  // Failed sign-ins from earlier local runs would otherwise count towards the per-IP throttle.
  await db.authAttempt.deleteMany({ where: { ip: { in: ["unknown", "127.0.0.1", "::1"] } } });
  await db.formRule.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.customField.deleteMany({ where: { label: { startsWith: "E2E " } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.lifeCycle.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.orgRole.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.importRun.deleteMany({ where: { fileName: { startsWith: "e2e-" } } });
  await db.mailFilterRule.deleteMany({ where: { note: { startsWith: "E2E " } } });
  await db.notification.deleteMany({ where: { entityType: "Broadcast", body: { startsWith: "E2E " } } });
  await db.checklistTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.checklistItemDef.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  // Phase 100: task layouts made by the specs (their templates go back to the default).
  await db.taskLayout.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.problemTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.releaseTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.activity.deleteMany({ where: { title: { startsWith: "E2E " } } });
  await db.consumable.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.recordField.deleteMany({ where: { label: { startsWith: "E2E " } } });
  await db.downtimeType.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.formRule.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.problemLifeCycle.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.assetLifeCycle.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.softwareLicenseType.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.service.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.manufacturer.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.softwareCategory.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.assetGroup.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.projectTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.purchaseTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.contractTemplate.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.vendor.deleteMany({ where: { name: "E2E Contract vendor" } });
  await db.vendor.deleteMany({ where: { name: { startsWith: "E2E P84 " } } });
  // Phase 92: a vendor's price for a product (the prices go with them).
  await db.vendor.deleteMany({ where: { name: { startsWith: "E2E P92 " } } });
  await db.product.deleteMany({ where: { name: { startsWith: "E2E P92 " }, assets: { none: {} } } });
  // Phase 94: a product type with fields of its own (the fields go with it).
  await db.product.deleteMany({ where: { name: { startsWith: "E2E P94 " }, assets: { none: {} } } });
  await db.productType.deleteMany({ where: { name: { startsWith: "E2E P94 " }, products: { none: {} } } });
  await db.reportFolder.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.assetAudit.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.purchaseApprovalLevel.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.savedView.deleteMany({ where: { name: { startsWith: "E2E " } } });
  const sols = await db.solution.findMany({ where: { title: { startsWith: "E2E " } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Solution", entityId: { in: sols.map((s) => s.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Solution", entityId: { in: sols.map((s) => s.id) } } });
  await db.solution.deleteMany({ where: { id: { in: sols.map((s) => s.id) } } });
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: "E2E " } } });
  // Votes on seeded articles by throwaway users go with the users.
  await db.sla.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: "E2E " } } });
  // Phase 280: the priority matrix test's impact and priority (their cells go with them).
  await matrixClear();
  // Phase 283: user groups the specs made (their members go with them).
  await db.userGroup.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.site.deleteMany({ where: { name: { startsWith: "E2E " } } });
  await db.department.deleteMany({ where: { name: { startsWith: "E2E " } } });
  // Export jobs the test users made, with their files (a failed run can leave one behind).
  const exports = await db.dataExport.findMany({ where: { createdById: { in: ids } }, select: { storageKey: true } });
  const root = path.resolve(process.env.STORAGE_DIR || "./storage");
  for (const e of exports) if (e.storageKey) await rm(path.join(root, e.storageKey), { force: true });
  await db.dataExport.deleteMany({ where: { createdById: { in: ids } } });
  await db.systemLog.deleteMany({ where: { message: { startsWith: "E2E " } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.role.deleteMany({ where: { name: { startsWith: "E2E " } } });
}

async function setup() {
  await cleanup();
  // Two System log entries to filter, tick and delete.
  await db.systemLog.createMany({
    data: [
      { message: "E2E system log info: archived 3", module: "E2E", subModule: "Data archiving", action: "Run" },
      { message: "E2E system log error: mail failed", module: "E2E", subModule: "Outgoing", action: "Send", type: "ERROR", probableCause: "E2E 550 mailbox unavailable" },
    ],
  });
  // A service with questions, for changing a request's resources.
  await db.requestTemplate.create({
    data: {
      name: "E2E P62 Laptop request",
      kind: "SERVICE_REQUEST",
      questions: [
        { id: "model", label: "Laptop model", type: "SELECT", required: true, options: ["Small", "Large"] },
        { id: "notes", label: "Anything else", type: "TEXT", required: false },
      ],
    },
  });
  // A vendor with an address, for Email the Vendor on a contract.
  await db.vendor.create({ data: { name: "E2E Contract vendor", contactName: "E2E Vendor contact", email: "vendor-desk@e2e.test" } });
  await db.vendor.create({ data: { name: "E2E P92 Vendor" } });
  await db.product.create({ data: { name: "E2E P94 Scan 3000", productType: { create: { name: "E2E P94 Scanner" } } } });
  await db.product.create({ data: { name: "E2E P92 Router", cost: "100.00", productType: { connect: { id: (await db.productType.findFirstOrThrow({ where: { kind: "IT" } })).id } } } });
  const [adminRole, requesterRole, techRole] = await Promise.all([
    db.role.findUniqueOrThrow({ where: { name: "Administrator" } }),
    db.role.findUniqueOrThrow({ where: { name: "Requester" } }),
    db.role.findUniqueOrThrow({ where: { name: "Technician" } }),
  ]);
  await db.user.create({
    data: {
      email: E2E_ADMIN_EMAIL,
      name: "E2E Admin",
      userType: "TECHNICIAN",
      passwordHash: await bcrypt.hash(process.env.E2E_ADMIN_PASSWORD!, 10),
      roles: { create: { roleId: adminRole.id } },
    },
  });
  const requester = await db.user.create({
    data: {
      email: E2E_REQUESTER_EMAIL,
      name: "E2E Requester",
      userType: "REQUESTER",
      passwordHash: await bcrypt.hash(process.env.E2E_REQUESTER_PASSWORD!, 10),
      roles: { create: { roleId: requesterRole.id } },
    },
  });
  const tech = await db.user.create({
    data: {
      email: E2E_TECH_EMAIL,
      name: "E2E Tech",
      userType: "TECHNICIAN",
      passwordHash: await bcrypt.hash(process.env.E2E_TECH_PASSWORD!, 10),
      roles: { create: { roleId: techRole.id } },
    },
  });
  const groupA = await db.technicianGroup.create({ data: { name: "E2E Group A", members: { create: { userId: tech.id } } } });
  const groupB = await db.technicianGroup.create({ data: { name: "E2E Group B" } });

  // Fixed requests for access tests: one in each group.
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  for (const [subject, groupId] of [
    ["E2E visible to group A", groupA.id],
    ["E2E hidden from group A", groupB.id],
  ] as const) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({ data: { number: Number(nextval), subject, requesterId: requester.id, groupId, statusId: open.id } });
  }

  // A role that may edit requests but not assign or close them, and edit (not approve) solutions.
  const editorRole = await db.role.create({
    data: {
      name: "E2E Editor",
      permissions: {
        create: [
          { module: "requests", action: "view" },
          { module: "requests", action: "edit" },
          { module: "requests", action: "create" },
          // Edits published solutions but cannot approve them.
          { module: "solutions", action: "view" },
          { module: "solutions", action: "edit" },
        ],
      },
    },
  });
  await db.user.create({
    data: {
      email: E2E_EDITOR_EMAIL,
      name: "E2E Editor",
      userType: "TECHNICIAN",
      passwordHash: await bcrypt.hash(process.env.E2E_EDITOR_PASSWORD!, 10),
      roles: { create: { roleId: editorRole.id } },
    },
  });

  // A colleague in the same department, for isolation and "raise on behalf" tests.
  const department = await db.department.create({ data: { name: "E2E Department" } });
  await db.user.update({ where: { id: requester.id }, data: { departmentId: department.id } });
  await db.user.create({
    data: {
      email: E2E_OTHER_EMAIL,
      name: "E2E Colleague",
      userType: "REQUESTER",
      departmentId: department.id,
      passwordHash: await bcrypt.hash(process.env.E2E_OTHER_PASSWORD!, 10),
      roles: { create: { roleId: requesterRole.id } },
    },
  });

  // A template that makes the e2e additional field mandatory, so the field never blocks the
  // default templates other tests use.
  await db.requestTemplate.create({
    data: {
      name: "E2E Laptop check",
      description: "Laptop problems with an asset tag",
      kind: "INCIDENT",
      showToRequester: true,
      fieldConfig: { "cf.e2e_asset": { required: true } },
    },
  });

  // A request waiting for the requester's approval (requesters can be approvers).
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  await db.request.create({
    data: {
      number: Number(nextval),
      subject: "E2E needs approval",
      requesterId: requester.id,
      statusId: open.id,
      approvalStatus: "PENDING",
      approvalStages: { create: { stage: 1, isActive: true, approvals: { create: { approverId: requester.id } } } },
    },
  });
}

/**
 * A throwaway requester only one spec signs in as (security.spec.ts locks its sign-in), with the
 * password in E2E_TMP_PASSWORD. The run's cleanup removes it with the other e2e users.
 */
async function throwawayUser(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const role = await db.role.findUniqueOrThrow({ where: { name: "Requester" } });
  await db.user.deleteMany({ where: { email } });
  await db.user.create({ data: { email, name: "E2E Throwaway", userType: "REQUESTER", passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10), roles: { create: { roleId: role.id } } } });
}

/**
 * SEC-27: for the run's throwaway user (`email`), the path of the reset link in the last reset mail
 * the app queued for them, and an old-style "?token=" link made here as links were before SEC-27.
 * Removes the user's mails afterwards.
 */
async function sec27(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const mail = await db.emailMessage.findFirst({ where: { entityType: "User", entityId: user.id, subject: "Reset your Service Desk password" }, orderBy: { createdAt: "desc" } });
  const link = /\/reset-password[^\s"<>]*/.exec(mail?.textBody ?? "")?.[0] ?? null;
  const token = randomBytes(32).toString("base64url");
  await db.passwordResetToken.create({ data: { userId: user.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 3600_000) } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: user.id } });
  console.log(`SEC27 ${JSON.stringify({ link, legacy: `/reset-password?token=${token}` })}`);
}

/** Phase 166: a recorded backup this many hours old (as scripts/backup.sh records one), named "E2E-…". */
async function backupRun(name: string | undefined, hoursAgo: string | undefined) {
  if (!name?.startsWith("E2E-")) throw new Error("Only E2E- backups.");
  await db.backupRun.create({ data: { name, at: new Date(Date.now() - Number(hoursAgo ?? 0) * 3_600_000), dbBytes: BigInt(2_500_000), filesBytes: BigInt(40_000) } });
}

const clearBackupRuns = () => db.backupRun.deleteMany({ where: { name: { startsWith: "E2E-" } } }).then(() => undefined);

/**
 * Phase 167: the development database marked as a load test copy while the kit's spec runs ("on",
 * with a settings file for the kit that points at this database; the address is never printed),
 * and unmarked again ("off"). The kit refuses any database without the mark.
 */
async function loadCopy(state: string | undefined, envFile: string | undefined) {
  const key = "loadTest.copy";
  if (state === "off") {
    await db.setting.deleteMany({ where: { key } });
    return;
  }
  if (state !== "on" || !envFile) throw new Error("Usage: load-copy on <settings file> | load-copy off");
  await writeFile(envFile, `LOAD_HOST_DATABASE_URL="${process.env.DATABASE_URL}"\nLOAD_TARGET="http://localhost:${process.env.PORT || 3100}"\n`, { mode: 0o600 });
  const value = { markedAt: new Date().toISOString(), by: "e2e" };
  await db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** Phase 168: a recorded restore drill (as scripts/restore-drill.sh records one), named "E2E-…"; "drills-clear" removes them. */
async function restoreDrill(name: string | undefined, ok: string | undefined, seconds: string | undefined) {
  if (!name?.startsWith("E2E-")) throw new Error("Only E2E- drills.");
  const passed = ok === "ok";
  await db.restoreDrill.create({
    data: { backupName: name, ok: passed, seconds: Number(seconds ?? 30), summary: passed ? `Restored and working in ${seconds} s.` : "Failed: The settings key given does not open 2 of 2 in Setup settings (mail servers, Microsoft)." },
  });
}

/**
 * Phase 241: an E2E request raised this many days ago, or (with a text) its message that starts with
 * that text, so a conversation spans several days. Only requests whose subject starts with "E2E ".
 */
async function daysAgo(number: string | undefined, days: string | undefined, text: string | undefined) {
  const request = await db.request.findUniqueOrThrow({ where: { number: Number(number) }, select: { id: true, subject: true } });
  if (!request.subject.startsWith("E2E ")) throw new Error("Only E2E requests.");
  const at = new Date(Date.now() - Number(days) * 86_400_000);
  if (!text) {
    await db.request.update({ where: { id: request.id }, data: { createdAt: at } });
    return;
  }
  const { count } = await db.requestComment.updateMany({ where: { requestId: request.id, body: { startsWith: text } }, data: { createdAt: at } });
  if (count !== 1) throw new Error(`Expected one message starting "${text}", found ${count}.`);
}

/** Phase 243: an E2E request's one history entry of this action, moved this many days back. */
async function historyDaysAgo(number: string | undefined, action: string | undefined, days: string | undefined) {
  const request = await db.request.findUniqueOrThrow({ where: { number: Number(number) }, select: { id: true, subject: true } });
  if (!request.subject.startsWith("E2E ")) throw new Error("Only E2E requests.");
  const { count } = await db.auditLog.updateMany({ where: { entityType: "Request", entityId: request.id, action }, data: { createdAt: new Date(Date.now() - Number(days) * 86_400_000) } });
  if (count !== 1) throw new Error(`Expected one "${action}" entry, found ${count}.`);
}

/**
 * Phase 277: an E2E purchase order given this many lines ("<prefix> 1", "<prefix> 2", …), as restocking
 * or Duplicate can make them, without the order form. Only orders whose title starts with "E2E ".
 */
async function purchaseLines(id: string | undefined, count: string | undefined, prefix: string | undefined) {
  const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id }, select: { id: true, title: true } });
  if (!po.title.startsWith("E2E ")) throw new Error("Only E2E purchase orders.");
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error("Give 1 to 100 lines.");
  await db.$transaction([
    db.purchaseLine.deleteMany({ where: { orderId: po.id } }),
    db.purchaseLine.createMany({ data: Array.from({ length: n }, (_, i) => ({ orderId: po.id, description: `${prefix ?? "Line"} ${i + 1}`, quantity: i + 1, unitPrice: 10, sortOrder: i })) }),
  ]);
}

/**
 * Phase 278: a technician (`email`, password in E2E_TMP_PASSWORD) who may edit problems but sees only
 * their own assets and CIs, and an "E2E P278 problem" linked to one asset and one CI of theirs and one
 * of each they cannot see. Prints the problem's number. The run's cleanup removes all of it.
 */
async function involvedSetup(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  await db.user.deleteMany({ where: { email } });
  await db.role.deleteMany({ where: { name: "E2E P278 Viewer" } });
  const role = await db.role.create({
    data: {
      name: "E2E P278 Viewer",
      permissions: { create: [{ module: "problems", action: "view" }, { module: "problems", action: "edit" }, { module: "assets", action: "view", scope: "OWN" }] },
    },
  });
  const tech = await db.user.create({ data: { email, name: "E2E P278 Tech", userType: "TECHNICIAN", passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10), roles: { create: { roleId: role.id } } } });
  const product = await db.product.findFirstOrThrow();
  const state = await db.assetState.findUniqueOrThrow({ where: { systemKey: "in_store" } });
  const tag = Date.now().toString(36);
  const asset = (name: string, userId: string | null) => db.asset.create({ data: { name: `E2E P278 ${name}`, tag: `E2E-P278-${name}-${tag}`, productId: product.id, stateId: state.id, userId } });
  const type = await db.ciType.findFirstOrThrow({ where: { isActive: true } });
  const ciState = await db.ciState.findFirstOrThrow({ where: { type: "ACTIVE", isActive: true } });
  const ci = (name: string, ownerId: string | null) => db.ci.create({ data: { name: `E2E P278 ${name} ${tag}`, ciTypeId: type.id, stateId: ciState.id, ownerId } });
  const links = [await asset("mine", tech.id), await asset("theirs", null)];
  const cis = [await ci("mine", tech.id), await ci("theirs", null)];
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
  const problem = await db.problem.create({
    data: {
      number: Number(nextval),
      title: `E2E P278 problem ${tag}`,
      assetLinks: { create: links.map((a) => ({ assetId: a.id })) },
      ciLinks: { create: cis.map((c) => ({ ciId: c.id })) },
    },
  });
  console.log(`P278 ${problem.number}`);
}

/**
 * Phase 313: a technician (the run's own address, password from E2E_TMP_PASSWORD) who may edit
 * releases but sees only their own changes, and an "E2E P313" release with three changes — theirs,
 * someone else's and one of theirs in the trash — all associated with its "E2E P313 Cut-over"
 * downtime. Prints the release number after "P313 ".
 */
async function downtimeKept(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  await db.user.deleteMany({ where: { email } });
  await db.role.deleteMany({ where: { name: "E2E P313 Planner" } });
  const role = await db.role.create({
    data: {
      name: "E2E P313 Planner",
      permissions: { create: [{ module: "releases", action: "view" }, { module: "releases", action: "edit" }, { module: "changes", action: "view", scope: "OWN" }] },
    },
  });
  const tech = await db.user.create({ data: { email, name: "E2E P313 Planner", userType: "TECHNICIAN", passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10), roles: { create: { roleId: role.id } } } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } });
  const workflow = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } });
  const changeStatus = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "CHANGE", systemKey: "submission.default" } } });
  const releaseStatus = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "RELEASE", systemKey: "submission.default" } } });
  const tag = Date.now().toString(36);
  const change = async (name: string, by: string, isDeleted = false) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('change_number_seq')`;
    return db.change.create({ data: { number: Number(nextval), title: `E2E P313 ${name} ${tag}`, workflowId: workflow.id, stage: workflow.stages[0], statusId: changeStatus.id, requesterId: by, createdById: by, isDeleted } });
  };
  const changes = [await change("mine", tech.id), await change("theirs", admin.id), await change("trashed", tech.id, true)];
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('release_number_seq')`;
  const release = await db.release.create({
    data: {
      number: Number(nextval),
      title: `E2E P313 release ${tag}`,
      stage: "submission",
      statusId: releaseStatus.id,
      requesterId: admin.id,
      createdById: admin.id,
      changes: { create: changes.map((c) => ({ changeId: c.id })) },
    },
  });
  await db.ciDowntime.create({
    data: {
      description: "E2E P313 Cut-over",
      scheduledStart: new Date("2031-07-01T22:00:00Z"),
      scheduledEnd: new Date("2031-07-02T00:00:00Z"),
      releaseId: release.id,
      createdById: admin.id,
      changes: { create: changes.map((c) => ({ changeId: c.id })) },
    },
  });
  console.log(`P313 ${JSON.stringify({ release: release.number, mine: changes[0].number, theirs: changes[1].number, trashed: changes[2].number })}`);
}

/** Phase 313: the change numbers still associated with the E2E P313 release's downtime, as JSON after "P313 ". */
async function downtimeKeptRead(number: string | undefined) {
  const release = await db.release.findFirstOrThrow({ where: { number: Number(number), title: { startsWith: "E2E P313 " } }, select: { id: true } });
  const d = await db.ciDowntime.findFirstOrThrow({ where: { releaseId: release.id }, select: { changes: { select: { change: { select: { number: true } } } } } });
  console.log(`P313 ${JSON.stringify(d.changes.map((l) => l.change.number).sort((a, b) => a - b))}`);
}

/**
 * Phase 315: an "E2E P315" change and release, each with a downtime over three CIs: A (still the
 * record's), B (not the record's: taken off it since) and C (the record's, but in the trash). Prints
 * the change and release numbers after "P315 ".
 */
async function downtimeCis() {
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } });
  const workflow = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } });
  const changeStatus = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "CHANGE", systemKey: "submission.default" } } });
  const releaseStatus = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "RELEASE", systemKey: "submission.default" } } });
  const type = await db.ciType.findFirstOrThrow({ where: { name: "Application" } });
  const tag = Date.now().toString(36);
  const [a, b, c] = await Promise.all(["A", "B", "C"].map((x) => db.ci.create({ data: { name: `E2E P315 ${tag} ${x}`, ciTypeId: type.id } })));
  const [{ nextval: cn }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('change_number_seq')`;
  const change = await db.change.create({
    data: { number: Number(cn), title: `E2E P315 change ${tag}`, workflowId: workflow.id, stage: workflow.stages[0], statusId: changeStatus.id, requesterId: admin.id, createdById: admin.id, ciLinks: { create: [{ ciId: a.id }, { ciId: c.id }] } },
  });
  const [{ nextval: rn }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('release_number_seq')`;
  const release = await db.release.create({
    data: { number: Number(rn), title: `E2E P315 release ${tag}`, stage: "submission", statusId: releaseStatus.id, requesterId: admin.id, createdById: admin.id, ciLinks: { create: [{ ciId: a.id }, { ciId: c.id }] } },
  });
  const window = { scheduledStart: new Date("2031-07-01T22:00:00Z"), scheduledEnd: new Date("2031-07-02T00:00:00Z"), createdById: admin.id, cis: { create: [a, b, c].map((ci) => ({ ciId: ci.id })) } };
  await db.ciDowntime.create({ data: { description: "E2E P315 Change window", changeId: change.id, ...window } });
  await db.ciDowntime.create({ data: { description: "E2E P315 Release window", releaseId: release.id, ...window } });
  await db.ci.update({ where: { id: c.id }, data: { isDeleted: true } });
  console.log(`P315 ${JSON.stringify({ change: change.number, release: release.number, tag })}`);
}

/** Phase 315: the CIs (their last letter) each E2E P315 downtime covers, as JSON after "P315 ". */
async function downtimeCisRead(tag: string | undefined) {
  const covered = async (description: string) => {
    const d = await db.ciDowntime.findFirstOrThrow({ where: { description, OR: [{ change: { title: `E2E P315 change ${tag}` } }, { release: { title: `E2E P315 release ${tag}` } }] }, select: { cis: { select: { ci: { select: { name: true } } } } } });
    return d.cis.map((l) => l.ci.name.slice(-1)).sort();
  };
  console.log(`P315 ${JSON.stringify({ change: await covered("E2E P315 Change window"), release: await covered("E2E P315 Release window") })}`);
}

/**
 * Phase 316: a request "E2E P316 printer <tag>" with two files of its own (screen.txt, log.txt) and a
 * note with a file of its own (note.txt). Prints its number after "P316 "; "read <number>" prints the
 * names of the files the request still has.
 */
async function requestFiles(step: string | undefined, number: string | undefined) {
  if (step === "read") {
    const r = await db.request.findUniqueOrThrow({ where: { number: Number(number) }, select: { attachments: { select: { fileName: true }, orderBy: { fileName: "asc" } } } });
    console.log(`P316 ${JSON.stringify(r.attachments.map((a) => a.fileName))}`);
    return;
  }
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const tag = Date.now().toString(36);
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({ data: { number: Number(nextval), subject: `E2E P316 printer ${tag}`, requesterId: requester.id, statusId: open.id } });
  const note = await db.requestComment.create({ data: { requestId: request.id, kind: "NOTE", body: "E2E P316 see the file", authorId: admin.id } });
  const root = path.resolve(process.env.STORAGE_DIR || "./storage");
  const file = async (fileName: string, commentId: string | null = null) => {
    const storageKey = `e2e/p316-${tag}-${fileName}`;
    await mkdir(path.join(root, "e2e"), { recursive: true });
    await writeFile(path.join(root, storageKey), `E2E P316 ${fileName}`);
    await db.attachment.create({ data: { requestId: request.id, commentId, fileName, mimeType: "text/plain", size: 20, storageKey, uploadedById: admin.id } });
  };
  await file("screen.txt");
  await file("log.txt");
  await file("note.txt", note.id);
  console.log(`P316 ${request.number}`);
}

/**
 * Phase 317: a draft solution "E2E P317 printer <tag>" by E2E Admin with two files (guide.txt,
 * old.txt). Prints its number after "P317 "; "read <number>" prints its files' names.
 */
async function solutionFiles(step: string | undefined, number: string | undefined) {
  if (step === "read") {
    const s = await db.solution.findUniqueOrThrow({ where: { number: Number(number) }, select: { attachments: { select: { fileName: true }, orderBy: { fileName: "asc" } } } });
    console.log(`P317 ${JSON.stringify(s.attachments.map((a) => a.fileName))}`);
    return;
  }
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const tag = Date.now().toString(36);
  const root = path.resolve(process.env.STORAGE_DIR || "./storage");
  await mkdir(path.join(root, "e2e"), { recursive: true });
  const files = [];
  for (const fileName of ["guide.txt", "old.txt"]) {
    const storageKey = `e2e/p317-${tag}-${fileName}`;
    await writeFile(path.join(root, storageKey), `E2E P317 ${fileName}`);
    files.push({ fileName, mimeType: "text/plain", size: 20, storageKey, uploadedById: admin.id });
  }
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
  const s = await db.solution.create({ data: { number: Number(nextval), title: `E2E P317 printer ${tag}`, content: "E2E P317 restart the spooler.", authorId: admin.id, attachments: { create: files } } });
  console.log(`P317 ${s.number}`);
}

/**
 * Phase 318: a request "E2E P318 printer <tag>" with a note by E2E Admin ("E2E P318 admin note") and
 * one by E2E Tech ("E2E P318 tech note"). Prints its number after "P318 "; "read <number>" prints its
 * notes' texts.
 */
async function requestNotes(step: string | undefined, number: string | undefined) {
  if (step === "read") {
    const r = await db.request.findUniqueOrThrow({ where: { number: Number(number) }, select: { comments: { where: { kind: "NOTE" }, select: { body: true }, orderBy: { createdAt: "asc" } } } });
    console.log(`P318 ${JSON.stringify(r.comments.map((c) => c.body))}`);
    return;
  }
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({ data: { number: Number(nextval), subject: `E2E P318 printer ${Date.now().toString(36)}`, requesterId: requester.id, statusId: open.id } });
  await db.requestComment.create({ data: { requestId: request.id, kind: "NOTE", body: "E2E P318 admin note", authorId: admin.id, createdAt: new Date(Date.now() - 60_000) } });
  await db.requestComment.create({ data: { requestId: request.id, kind: "NOTE", body: "E2E P318 tech note", authorId: tech.id } });
  console.log(`P318 ${request.number}`);
}

/**
 * Phase 324: a switched-off technician (the run's own address) on the bench of an "E2E P324 project
 * <tag>" (managed by E2E Admin), owning its open task "E2E P324 fit racks" and open milestone "E2E
 * P324 racks". Prints their ids after "P324 "; "off" removes the person.
 */
async function personProjects(step: string | undefined, email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  // Phase 326: who owns the task and milestone now, and whether they are still on the team.
  if (step === "read") {
    const person = await db.user.findUniqueOrThrow({ where: { email }, select: { id: true, userType: true } });
    const task = await db.projectTask.findFirstOrThrow({ where: { title: "E2E P324 fit racks", project: { members: { some: { userId: person.id } } } }, select: { ownerId: true } });
    const milestone = await db.projectMilestone.findFirstOrThrow({ where: { title: "E2E P324 racks", project: { members: { some: { userId: person.id } } } }, select: { ownerId: true } });
    console.log(`P324 ${JSON.stringify({ userType: person.userType, taskOwner: task.ownerId, milestoneOwner: milestone.ownerId })}`);
    return;
  }
  await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const role = await db.projectRole.findFirstOrThrow({ orderBy: { sortOrder: "asc" } });
  const tech = await db.user.create({ data: { email, name: "E2E P324 Leaver", userType: "TECHNICIAN" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('project_number_seq')`;
  const project = await db.project.create({
    data: {
      number: Number(nextval),
      title: `E2E P324 project ${Date.now().toString(36)}`,
      ownerId: admin.id,
      members: { create: [{ userId: admin.id, roleId: role.id }, { userId: tech.id, roleId: role.id, isActive: false }] },
    },
  });
  const task = await db.projectTask.create({ data: { projectId: project.id, title: "E2E P324 fit racks", ownerId: tech.id } });
  const milestone = await db.projectMilestone.create({ data: { projectId: project.id, title: "E2E P324 racks", ownerId: tech.id } });
  await db.user.update({ where: { id: tech.id }, data: { isActive: false } });
  console.log(`P324 ${JSON.stringify({ tech: tech.id, project: project.id, task: task.id, milestone: milestone.id })}`);
}

/**
 * Phase 323: on a project E2E Tech is a member of, gives E2E Tech two open tasks ("E2E P323 fit racks",
 * "E2E P323 label racks"), a completed one ("E2E P323 order racks") and an open milestone ("E2E P323
 * racks"), and puts E2E Tech on the bench. "read <projectId>" prints each one's owner name.
 */
async function projectWork(step: string | undefined, projectId: string | undefined) {
  const project = await db.project.findFirstOrThrow({ where: { id: projectId, title: { startsWith: "E2E " } }, select: { id: true } });
  if (step === "read") {
    const tasks = await db.projectTask.findMany({ where: { projectId: project.id, title: { startsWith: "E2E P323 " } }, select: { title: true, owner: { select: { name: true } } }, orderBy: { title: "asc" } });
    const milestones = await db.projectMilestone.findMany({ where: { projectId: project.id, title: { startsWith: "E2E P323 " } }, select: { title: true, owner: { select: { name: true } } } });
    console.log(`P323 ${JSON.stringify(Object.fromEntries([...tasks, ...milestones].map((x) => [x.title, x.owner?.name ?? null])))}`);
    return;
  }
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  await db.projectTask.createMany({
    data: [
      { projectId: project.id, title: "E2E P323 fit racks", ownerId: tech.id },
      { projectId: project.id, title: "E2E P323 label racks", ownerId: tech.id, status: "IN_PROGRESS" },
      { projectId: project.id, title: "E2E P323 order racks", ownerId: tech.id, status: "COMPLETED", percent: 100 },
    ],
  });
  await db.projectMilestone.create({ data: { projectId: project.id, title: "E2E P323 racks", ownerId: tech.id } });
  await db.projectMember.update({ where: { projectId_userId: { projectId: project.id, userId: tech.id } }, data: { isActive: false } });
}

/**
 * Phase 321: a request "E2E P321 printer <tag>" with an internal note by E2E Admin carrying old.txt.
 * Prints its number after "P321 "; "read <number>" prints the note's visibility and file names.
 */
async function noteFiles(step: string | undefined, number: string | undefined) {
  if (step === "read") {
    const r = await db.request.findUniqueOrThrow({ where: { number: Number(number) }, select: { comments: { where: { kind: "NOTE" }, select: { isPublic: true, attachments: { select: { fileName: true }, orderBy: { fileName: "asc" } } } } } });
    const note = r.comments[0];
    console.log(`P321 ${JSON.stringify({ isPublic: note.isPublic, files: note.attachments.map((a) => a.fileName) })}`);
    return;
  }
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const tag = Date.now().toString(36);
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({ data: { number: Number(nextval), subject: `E2E P321 printer ${tag}`, requesterId: requester.id, statusId: open.id } });
  const root = path.resolve(process.env.STORAGE_DIR || "./storage");
  await mkdir(path.join(root, "e2e"), { recursive: true });
  const storageKey = `e2e/p321-${tag}-old.txt`;
  await writeFile(path.join(root, storageKey), "E2E P321 old");
  await db.requestComment.create({
    data: {
      requestId: request.id,
      kind: "NOTE",
      body: "E2E P321 the note",
      authorId: admin.id,
      attachments: { create: { requestId: request.id, fileName: "old.txt", mimeType: "text/plain", size: 12, storageKey, uploadedById: admin.id } },
    },
  });
  console.log(`P321 ${request.number}`);
}

/**
 * Phase 319: a change "E2E P319 change <tag>" with a note by E2E Admin ("E2E P319 admin note") and one
 * by E2E Tech ("E2E P319 tech note"). Prints its number after "P319 "; "read <number>" prints its
 * notes' texts, oldest first.
 */
async function changeNotes(step: string | undefined, number: string | undefined) {
  if (step === "read") {
    const c = await db.change.findUniqueOrThrow({ where: { number: Number(number) }, select: { notes: { select: { body: true }, orderBy: { createdAt: "asc" } } } });
    console.log(`P319 ${JSON.stringify(c.notes.map((n) => n.body))}`);
    return;
  }
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  const workflow = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } });
  const status = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "CHANGE", systemKey: "submission.default" } } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('change_number_seq')`;
  const change = await db.change.create({
    data: {
      number: Number(nextval),
      title: `E2E P319 change ${Date.now().toString(36)}`,
      workflowId: workflow.id,
      stage: workflow.stages[0],
      statusId: status.id,
      requesterId: admin.id,
      createdById: admin.id,
      notes: { create: [{ body: "E2E P319 admin note", authorId: admin.id, createdAt: new Date(Date.now() - 60_000) }, { body: "E2E P319 tech note", authorId: tech.id }] },
    },
  });
  console.log(`P319 ${change.number}`);
}

/**
 * Phase 279: "E2E P279 group" with E2E Tech and an inactive technician (`email`) as members, and an
 * inactive "E2E P279 old" group E2E Tech belongs to. Prints their ids as JSON after "P279 ".
 */
async function membershipSetup(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  await db.user.deleteMany({ where: { email } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: "E2E P279 " } } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  const gone = await db.user.create({ data: { email, name: "E2E P279 Gone", userType: "TECHNICIAN", isActive: false } });
  const group = await db.technicianGroup.create({ data: { name: "E2E P279 group", members: { create: [{ userId: tech.id }, { userId: gone.id }] }, notifyNewIds: [gone.id] } });
  const old = await db.technicianGroup.create({ data: { name: "E2E P279 old", isActive: false, members: { create: { userId: tech.id } } } });
  console.log(`P279 ${JSON.stringify({ group: group.id, old: old.id, tech: tech.id, gone: gone.id })}`);
}

/** Phase 279: the members of an E2E group and its notify-new list, as JSON after "P279 ". */
async function membershipRead(groupId: string | undefined) {
  const g = await db.technicianGroup.findUniqueOrThrow({ where: { id: groupId }, select: { name: true, notifyNewIds: true, members: { select: { userId: true } } } });
  if (!g.name.startsWith("E2E ")) throw new Error("Only E2E groups.");
  console.log(`P279 ${JSON.stringify({ members: g.members.map((m) => m.userId).sort(), notifyNewIds: g.notifyNewIds })}`);
}

/** Phase 280: the matrix's E2E impacts and priorities go (their cells with them). */
async function matrixClear() {
  await db.impact.deleteMany({ where: { name: { startsWith: "E2E P280 " } } });
  await db.priority.deleteMany({ where: { name: { startsWith: "E2E P280 " } } });
}

/**
 * Phase 280: an active impact "E2E P280 team" whose cell with the first active urgency holds an
 * inactive priority "E2E P280 gone", and an inactive impact "E2E P280 site" with a cell of its own.
 * Prints the ids as JSON after "P280 ".
 */
async function matrixSetup() {
  await matrixClear();
  const urgency = await db.urgency.findFirstOrThrow({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const priority = await db.priority.findFirstOrThrow({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const team = await db.impact.create({ data: { name: "E2E P280 team", sortOrder: 9001 } });
  const site = await db.impact.create({ data: { name: "E2E P280 site", sortOrder: 9002, isActive: false } });
  const gone = await db.priority.create({ data: { name: "E2E P280 gone", sortOrder: 9001, isActive: false } });
  await db.priorityMatrix.createMany({
    data: [
      { impactId: team.id, urgencyId: urgency.id, priorityId: gone.id },
      { impactId: site.id, urgencyId: urgency.id, priorityId: priority.id },
    ],
  });
  console.log(`P280 ${JSON.stringify({ team: team.id, site: site.id, gone: gone.id, urgency: urgency.id, urgencyName: urgency.name, priority: priority.id })}`);
}

/** Phase 280: the cells of the E2E impacts, as "impact=priority" (by id) JSON after "P280 ". */
async function matrixRead() {
  const cells = await db.priorityMatrix.findMany({ where: { impact: { name: { startsWith: "E2E P280 " } } } });
  console.log(`P280 ${JSON.stringify(cells.map((c) => `${c.impactId}=${c.priorityId}`).sort())}`);
}

/**
 * Phase 281: an "E2E P281 Laptop" service whose request (by the E2E requester) answered "Cost centre",
 * a question then taken off the service. Prints the request's number after "P281 ".
 */
async function answersSetup() {
  await db.requestTemplate.deleteMany({ where: { name: "E2E P281 Laptop" } });
  const asked = [
    { id: "model", label: "Laptop model", type: "SELECT", required: true, options: ["Small", "Large"] },
    { id: "why", label: "Justification", type: "TEXT", required: false },
  ];
  const template = await db.requestTemplate.create({ data: { name: "E2E P281 Laptop", kind: "SERVICE_REQUEST", questions: [...asked, { id: "cc", label: "Cost centre", type: "TEXT", required: false }] } });
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({
    data: {
      number: Number(nextval),
      subject: `E2E P281 laptop ${Date.now().toString(36)}`,
      kind: "SERVICE_REQUEST",
      templateId: template.id,
      requesterId: requester.id,
      statusId: open.id,
      answers: [
        { id: "model", label: "Laptop model", value: "Small" },
        { id: "why", label: "Justification", value: "E2E P281 new starter" },
        { id: "cc", label: "Cost centre", value: "E2E P281 CC-9" },
      ],
    },
  });
  await db.requestTemplate.update({ where: { id: template.id }, data: { questions: asked } });
  console.log(`P281 ${request.number}`);
}

/**
 * Phase 283: an inactive technician (`email`) who may approve purchases, named the only approver of
 * "E2E P283 level", and an "E2E P283 group" user group with them and E2E Requester as members.
 * Prints the ids as JSON after "P283 ".
 */
async function inactiveSetup(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  await db.user.deleteMany({ where: { email } });
  await db.purchaseApprovalLevel.deleteMany({ where: { name: "E2E P283 level" } });
  await db.userGroup.deleteMany({ where: { name: "E2E P283 group" } });
  await db.role.deleteMany({ where: { name: "E2E P283 Buyer" } });
  const role = await db.role.create({ data: { name: "E2E P283 Buyer", permissions: { create: [{ module: "purchases", action: "approve" }] } } });
  const gone = await db.user.create({ data: { email, name: "E2E P283 Gone", userType: "TECHNICIAN", isActive: false, roles: { create: { roleId: role.id } } } });
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const level = await db.purchaseApprovalLevel.create({ data: { name: "E2E P283 level", minTotal: "1000000.00", sortOrder: 9999, approverIds: [gone.id] } });
  const group = await db.userGroup.create({ data: { name: "E2E P283 group", members: { create: [{ userId: gone.id }, { userId: requester.id }] } } });
  console.log(`P283 ${JSON.stringify({ level: level.id, group: group.id, gone: gone.id, requester: requester.id })}`);
}

/** Phase 283: the level's approvers and the group's members, as JSON after "P283 ". */
async function inactiveRead() {
  const level = await db.purchaseApprovalLevel.findFirstOrThrow({ where: { name: "E2E P283 level" } });
  const group = await db.userGroup.findFirstOrThrow({ where: { name: "E2E P283 group" }, include: { members: true } });
  console.log(`P283 ${JSON.stringify({ approverIds: level.approverIds, members: group.members.map((m) => m.userId).sort() })}`);
}

/**
 * Phase 284: choices switched off after they were made. "on": an inactive custom action run by an
 * "E2E P284 trigger"; an inactive completed status as the only status archived (the closure setting is
 * kept aside to put back); an "E2E P284 role" held by an inactive person (`email`). Prints ids as JSON
 * after "P284 ". "read": what the trigger, the setting and the role hold now. "off": puts the setting back
 * and removes the rest.
 */
async function keptChoices(step: string | undefined, email: string | undefined) {
  const SAVED = "e2e.p284.closure";
  if (step === "off") {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (saved) {
      const value = (saved.value as { value?: unknown }).value;
      if (value === undefined) await db.setting.deleteMany({ where: { key: "closure" } });
      else await db.setting.upsert({ where: { key: "closure" }, create: { key: "closure", value: value as never }, update: { value: value as never } });
      await db.setting.delete({ where: { key: SAVED } });
    }
    await db.trigger.deleteMany({ where: { name: "E2E P284 trigger" } });
    await db.customAction.deleteMany({ where: { name: "E2E P284 action" } });
    await db.status.deleteMany({ where: { name: "E2E P284 done" } });
    await db.orgRole.deleteMany({ where: { name: "E2E P284 role" } });
    if (email) await db.user.deleteMany({ where: { email } });
    return;
  }
  if (step === "read") {
    const trigger = await db.trigger.findFirstOrThrow({ where: { name: "E2E P284 trigger" } });
    const closure = await db.setting.findUnique({ where: { key: "closure" } });
    const role = await db.orgRole.findFirstOrThrow({ where: { name: "E2E P284 role" }, include: { holders: true } });
    console.log(`P284 ${JSON.stringify({ actionIds: trigger.actionIds, archiveStatusIds: (closure?.value as { archiveStatusIds?: string[] } | null)?.archiveStatusIds ?? [], holders: role.holders.map((h) => h.userId) })}`);
    return;
  }
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  await keptChoices("off", email);
  const closure = await db.setting.findUnique({ where: { key: "closure" } });
  await db.setting.create({ data: { key: SAVED, value: { value: (closure?.value ?? undefined) as never } } });
  const action = await db.customAction.create({ data: { name: "E2E P284 action", kind: "WEBHOOK", isActive: false, config: { url: "https://example.invalid/hook", method: "POST" } } });
  const trigger = await db.trigger.create({ data: { name: "E2E P284 trigger", isActive: false, onCreate: true, actionIds: [action.id] } });
  const done = await db.status.create({ data: { name: "E2E P284 done", statusType: "COMPLETED", isActive: false, sortOrder: 9999 } });
  const value = { ...((closure?.value as object | null) ?? {}), archiveStatusIds: [done.id] };
  await db.setting.upsert({ where: { key: "closure" }, create: { key: "closure", value }, update: { value } });
  const gone = await db.user.create({ data: { email, name: "E2E P284 Gone", userType: "TECHNICIAN", isActive: false } });
  const role = await db.orgRole.create({ data: { name: "E2E P284 role", level: "ORGANIZATION", holders: { create: { scopeId: "ORG", userId: gone.id } } } });
  console.log(`P284 ${JSON.stringify({ trigger: trigger.id, action: action.id, done: done.id, role: role.id, gone: gone.id })}`);
}

/**
 * Phase 285: an "E2E P285 Tier" additional field on problems offering only "Silver", and an
 * "E2E P285 problem" holding "gold", an option since removed. "read" prints the problem's tier.
 */
async function removedChoice(step: string | undefined) {
  if (step === "read") {
    const p = await db.problem.findFirstOrThrow({ where: { title: { startsWith: "E2E P285 problem" } } });
    console.log(`P285 ${JSON.stringify({ tier: (p.customFields as Record<string, unknown>).e2ep285tier ?? null, title: p.title })}`);
    return;
  }
  await db.recordField.deleteMany({ where: { key: "e2ep285tier" } });
  await db.recordField.create({ data: { module: "PROBLEM", key: "e2ep285tier", label: "E2E P285 Tier", type: "SELECT", options: [{ key: "silver", label: "Silver" }], sortOrder: 9285 } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
  const problem = await db.problem.create({ data: { number: Number(nextval), title: `E2E P285 problem ${Date.now().toString(36)}`, customFields: { e2ep285tier: "gold" } } });
  console.log(`P285 ${JSON.stringify({ number: problem.number })}`);
}

/**
 * Phase 286: an "E2E P286 template" service whose category, portal site and stage approver were all
 * switched off since they were chosen. "make <email>" prints its id after "P286 "; "read" prints what
 * it holds; "off" removes the category (the run's cleanup takes the rest).
 */
async function templateKept(step: string | undefined, email: string | undefined) {
  if (step === "read") {
    const t = await db.requestTemplate.findFirstOrThrow({ where: { name: "E2E P286 template" } });
    console.log(`P286 ${JSON.stringify({ serviceCategoryId: t.serviceCategoryId, visibility: t.visibility, approvalConfig: t.approvalConfig })}`);
    return;
  }
  await db.requestTemplate.deleteMany({ where: { name: "E2E P286 template" } });
  await db.serviceCategory.deleteMany({ where: { name: "E2E P286 category" } });
  await db.site.deleteMany({ where: { name: "E2E P286 site" } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  await db.user.deleteMany({ where: { email } });
  const gone = await db.user.create({ data: { email, name: "E2E P286 Gone", userType: "TECHNICIAN", isActive: false } });
  const category = await db.serviceCategory.create({ data: { name: "E2E P286 category", isActive: false } });
  const site = await db.site.create({ data: { name: "E2E P286 site", isActive: false } });
  const t = await db.requestTemplate.create({
    data: {
      name: "E2E P286 template",
      kind: "SERVICE_REQUEST",
      serviceCategoryId: category.id,
      visibility: { userGroupIds: [], siteIds: [site.id], departmentIds: [] },
      approvalConfig: [{ approvers: [{ type: "user", userId: gone.id }] }],
    },
  });
  console.log(`P286 ${JSON.stringify({ template: t.id, category: category.id, site: site.id, gone: gone.id })}`);
}

/**
 * Phase 287: an "E2E P287 template" that makes the additional field "E2E P287 old" mandatory and places
 * it on its own, after which the field is switched off. "make" prints its id after "P287 "; "read"
 * prints its field settings and layout.
 */
async function templateFields(step: string | undefined) {
  if (step === "read") {
    const t = await db.requestTemplate.findFirstOrThrow({ where: { name: "E2E P287 template" } });
    console.log(`P287 ${JSON.stringify({ fieldConfig: t.fieldConfig, formLayout: t.formLayout })}`);
    return;
  }
  await db.requestTemplate.deleteMany({ where: { name: "E2E P287 template" } });
  await db.customField.deleteMany({ where: { key: "e2ep287old" } });
  await db.customField.create({ data: { key: "e2ep287old", label: "E2E P287 old", type: "TEXT", isActive: false } });
  const t = await db.requestTemplate.create({
    data: {
      name: "E2E P287 template",
      kind: "INCIDENT",
      fieldConfig: { "cf.e2ep287old": { hidden: false, required: true } },
      formLayout: { sections: [{ title: "", left: ["subject", "description"], right: ["cf.e2ep287old"] }] },
    },
  });
  console.log(`P287 ${JSON.stringify({ template: t.id })}`);
}

/**
 * Phase 288: things picked before they were switched off. "make <email>": an announcement shared only
 * with an inactive "E2E P288 group"; a contract with an inactive type, vendor and technician to remind
 * (`email`); the "approval.missing" rule picking that technician (its row kept aside to put back).
 * Prints ids as JSON after "P288 ". "read": what each holds. "off": puts the rule back, removes the rest.
 */
async function kept288(step: string | undefined, email: string | undefined) {
  const SAVED = "e2e.p288.rule";
  const EVENT = "approval.missing";
  if (step === "read") {
    const a = await db.announcement.findFirstOrThrow({ where: { title: "E2E P288 announcement" }, include: { shares: true } });
    const c = await db.contract.findFirstOrThrow({ where: { name: "E2E P288 contract" } });
    const rule = await db.notificationTemplate.findUnique({ where: { event: EVENT } });
    console.log(`P288 ${JSON.stringify({ shares: a.shares.map((s) => s.technicianGroupId), typeId: c.contractTypeId, vendorId: c.vendorId, notifyUserIds: c.notifyUserIds, recipients: rule?.recipients ?? null })}`);
    return;
  }
  const saved = await db.setting.findUnique({ where: { key: SAVED } });
  if (saved) {
    const row = (saved.value as { row?: Record<string, unknown> | null }).row;
    await db.notificationTemplate.deleteMany({ where: { event: EVENT } });
    if (row) await db.notificationTemplate.create({ data: row as never });
    await db.setting.delete({ where: { key: SAVED } });
  }
  await db.announcement.deleteMany({ where: { title: "E2E P288 announcement" } });
  await db.technicianGroup.deleteMany({ where: { name: "E2E P288 group" } });
  await db.contract.deleteMany({ where: { name: "E2E P288 contract" } });
  await db.contractType.deleteMany({ where: { name: "E2E P288 type" } });
  await db.vendor.deleteMany({ where: { name: "E2E P288 vendor" } });
  if (email) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const rule = await db.notificationTemplate.findUnique({ where: { event: EVENT } });
  const kept = rule ? { event: rule.event, enabled: rule.enabled, subject: rule.subject, body: rule.body, recipients: rule.recipients, leadDays: rule.leadDays, leadAfter: rule.leadAfter, repeatDays: rule.repeatDays } : null;
  await db.setting.create({ data: { key: SAVED, value: { row: kept } as never } });
  const gone = await db.user.create({ data: { email, name: "E2E P288 Gone", userType: "TECHNICIAN", isActive: false } });
  const group = await db.technicianGroup.create({ data: { name: "E2E P288 group", isActive: false } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const announcement = await db.announcement.create({
    data: { title: "E2E P288 announcement", body: "E2E P288", access: "SHARED", startsAt: new Date(), createdById: admin.id, shares: { create: { technicianGroupId: group.id } } },
  });
  const type = await db.contractType.create({ data: { name: "E2E P288 type", isActive: false } });
  const vendor = await db.vendor.create({ data: { name: "E2E P288 vendor", isActive: false } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('contract_number_seq')`;
  const contract = await db.contract.create({
    data: { number: Number(nextval), name: "E2E P288 contract", contractTypeId: type.id, vendorId: vendor.id, notifyUserIds: [gone.id], startDate: new Date("2026-01-01T00:00:00Z"), endDate: new Date("2027-12-31T00:00:00Z"), createdById: admin.id },
  });
  await db.notificationTemplate.upsert({
    where: { event: EVENT },
    create: { event: EVENT, enabled: true, subject: "E2E P288", body: "E2E P288", recipients: [gone.id] },
    update: { recipients: [gone.id] },
  });
  console.log(`P288 ${JSON.stringify({ announcement: announcement.id, group: group.id, contract: contract.id, type: type.id, vendor: vendor.id, gone: gone.id })}`);
}

/**
 * Phase 289: an inactive "E2E P289 trigger" whose conditions are one that reads and one that no
 * longer does. "make" prints its id after "P289 "; "read" prints its conditions.
 */
async function unreadableTrigger(step: string | undefined) {
  if (step === "read") {
    const t = await db.trigger.findFirstOrThrow({ where: { name: "E2E P289 trigger" } });
    console.log(`P289 ${JSON.stringify({ criteria: t.criteria })}`);
    return;
  }
  await db.trigger.deleteMany({ where: { name: "E2E P289 trigger" } });
  await db.customAction.deleteMany({ where: { name: "E2E P289 action" } });
  const action = await db.customAction.create({ data: { name: "E2E P289 action", kind: "WEBHOOK", isActive: false, config: { url: "https://example.invalid/hook", method: "POST" } } });
  const t = await db.trigger.create({
    data: {
      name: "E2E P289 trigger",
      isActive: false,
      onCreate: true,
      actionIds: [action.id],
      criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "printer" }, { field: "subject", operator: "gt", value: "abc" }] },
    },
  });
  console.log(`P289 ${JSON.stringify({ trigger: t.id })}`);
}

/**
 * Phase 290: an inactive "E2E P290 SLA" for an inactive site whose first resolution escalation notifies
 * and reassigns to an inactive technician (the run's own address). "make" prints the ids after "P290 ";
 * "read" prints what is stored; "off" removes them.
 */
async function slaKept(step: string | undefined, email: string | undefined) {
  if (step === "read") {
    const s = await db.sla.findFirstOrThrow({ where: { name: "E2E P290 SLA" }, include: { escalations: true } });
    const e = s.escalations.find((x) => x.kind === "RESOLUTION" && x.level === 1);
    console.log(`P290 ${JSON.stringify({ siteId: s.siteId, notifyUserIds: e?.notifyUserIds ?? null, reassignToId: e?.reassignToId ?? null })}`);
    return;
  }
  await db.sla.deleteMany({ where: { name: "E2E P290 SLA" } });
  await db.site.deleteMany({ where: { name: "E2E P290 site" } });
  if (step === "off") {
    if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
    return;
  }
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  await db.user.deleteMany({ where: { email } });
  const gone = await db.user.create({ data: { email, name: "E2E P290 Gone", userType: "TECHNICIAN", isActive: false } });
  const site = await db.site.create({ data: { name: "E2E P290 site", isActive: false } });
  const sla = await db.sla.create({
    data: {
      name: "E2E P290 SLA",
      kind: "INCIDENT",
      isActive: false,
      siteId: site.id,
      resolutionMinutes: 480,
      sortOrder: 9999,
      escalations: { create: [{ kind: "RESOLUTION", level: 1, offsetMinutes: 30, notifyUserIds: [gone.id], reassignToId: gone.id }] },
    },
  });
  console.log(`P290 ${JSON.stringify({ sla: sla.id, site: site.id, gone: gone.id })}`);
}

/**
 * Phase 291: an inactive "E2E P291 trigger" whose one condition picks an inactive category and a value
 * since removed. "make" prints the ids after "P291 "; "read" prints its conditions; "off" removes them.
 */
async function chosenCriteria(step: string | undefined) {
  if (step === "read") {
    const t = await db.trigger.findFirstOrThrow({ where: { name: "E2E P291 trigger" } });
    console.log(`P291 ${JSON.stringify({ criteria: t.criteria })}`);
    return;
  }
  await db.trigger.deleteMany({ where: { name: "E2E P291 trigger" } });
  await db.customAction.deleteMany({ where: { name: "E2E P291 action" } });
  await db.category.deleteMany({ where: { name: "E2E P291 category" } });
  if (step === "off") return;
  const category = await db.category.create({ data: { name: "E2E P291 category", isActive: false } });
  const action = await db.customAction.create({ data: { name: "E2E P291 action", kind: "WEBHOOK", isActive: false, config: { url: "https://example.invalid/hook", method: "POST" } } });
  const t = await db.trigger.create({
    data: {
      name: "E2E P291 trigger",
      isActive: false,
      onCreate: true,
      actionIds: [action.id],
      criteria: { match: "all", conditions: [{ field: "categoryId", operator: "is", value: [category.id, "removed-p291"] }] },
    },
  });
  console.log(`P291 ${JSON.stringify({ trigger: t.id, category: category.id })}`);
}

/**
 * Phase 292: inactive "E2E P292 ..." custom actions that name choices switched off since: an approval
 * with an inactive approver (the run's own address) and one since removed, a task with an inactive
 * template and group, and a timer whose "ends" action is inactive. "make" prints the ids after
 * "P292 "; "read" prints the stored settings; "off" removes them.
 */
async function actionKept(step: string | undefined, email: string | undefined) {
  const names = ["E2E P292 timer", "E2E P292 approval", "E2E P292 task", "E2E P292 follow-up"];
  if (step === "read") {
    const rows = await db.customAction.findMany({ where: { name: { in: names } }, select: { name: true, config: true } });
    console.log(`P292 ${JSON.stringify(Object.fromEntries(rows.map((r) => [r.name.replace("E2E P292 ", ""), r.config])))}`);
    return;
  }
  await db.customAction.deleteMany({ where: { name: { in: names } } });
  await db.taskTemplate.deleteMany({ where: { name: "E2E P292 template" } });
  await db.technicianGroup.deleteMany({ where: { name: "E2E P292 group" } });
  if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const gone = await db.user.create({ data: { email, name: "E2E P292 Gone", userType: "TECHNICIAN", isActive: false } });
  const template = await db.taskTemplate.create({ data: { name: "E2E P292 template", title: "E2E P292 task", isActive: false } });
  const group = await db.technicianGroup.create({ data: { name: "E2E P292 group", isActive: false } });
  const followUp = await db.customAction.create({ data: { name: "E2E P292 follow-up", kind: "WEBHOOK", isActive: false, config: { url: "https://example.invalid/hook", method: "POST" } } });
  const approval = await db.customAction.create({ data: { name: "E2E P292 approval", kind: "APPROVAL", isActive: false, config: { approverIds: [gone.id, "removed-p292"], rule: "everyone" } } });
  const taskAction = await db.customAction.create({ data: { name: "E2E P292 task", kind: "TASK", isActive: false, config: { templateId: template.id, title: "", groupId: group.id, ownerId: null, dueInHours: null } } });
  const timer = await db.customAction.create({
    data: { name: "E2E P292 timer", kind: "TIMER", isActive: false, config: { days: 0, hours: 1, minutes: 0, operationalHours: false, pauseAtStop: false, abortWhen: null, onAbort: [], onEnd: [followUp.id], clearOnClose: true } },
  });
  console.log(`P292 ${JSON.stringify({ approval: approval.id, task: taskAction.id, timer: timer.id, gone: gone.id, template: template.id, group: group.id, followUp: followUp.id })}`);
}

/**
 * Phase 293: an inactive "E2E P293 site", status, custom action and manager (second address), then a
 * business rule, a trigger and a technician group for that site, the rule setting that status and
 * running that action, and a requester (first address) at that site reporting to that manager. "make"
 * prints the ids after "P293 "; "read" prints what is stored; "off" removes them.
 */
async function siteKept(step: string | undefined, email: string | undefined, managerEmail: string | undefined) {
  const own = (e: string | undefined) => Boolean(e?.endsWith(E2E_DOMAIN));
  if (step === "read") {
    const [rule, trigger, group, person] = await Promise.all([
      db.businessRule.findFirstOrThrow({ where: { name: "E2E P293 rule" } }),
      db.trigger.findFirstOrThrow({ where: { name: "E2E P293 trigger" } }),
      db.technicianGroup.findFirstOrThrow({ where: { name: "E2E P293 group" } }),
      db.user.findUniqueOrThrow({ where: { email: email! } }),
    ]);
    console.log(`P293 ${JSON.stringify({ rule: { siteId: rule.siteId, actions: rule.actions }, trigger: trigger.siteId, group: group.siteId, person: { siteId: person.siteId, reportingToId: person.reportingToId } })}`);
    return;
  }
  await db.businessRule.deleteMany({ where: { name: "E2E P293 rule" } });
  await db.trigger.deleteMany({ where: { name: "E2E P293 trigger" } });
  await db.technicianGroup.deleteMany({ where: { name: "E2E P293 group" } });
  for (const e of [email, managerEmail]) if (own(e)) await db.user.deleteMany({ where: { email: e! } });
  await db.customAction.deleteMany({ where: { name: "E2E P293 action" } });
  await db.status.deleteMany({ where: { name: "E2E P293 status" } });
  await db.site.deleteMany({ where: { name: "E2E P293 site" } });
  if (step === "off") return;
  if (!own(email) || !own(managerEmail)) throw new Error("Only addresses of the run's own domain.");
  const site = await db.site.create({ data: { name: "E2E P293 site", isActive: false } });
  const status = await db.status.create({ data: { name: "E2E P293 status", statusType: "IN_PROGRESS", isActive: false, sortOrder: 9999 } });
  const action = await db.customAction.create({ data: { name: "E2E P293 action", kind: "WEBHOOK", isActive: false, config: { url: "https://example.invalid/hook", method: "POST" } } });
  const manager = await db.user.create({ data: { email: managerEmail!, name: "E2E P293 Manager", userType: "TECHNICIAN", isActive: false } });
  const rule = await db.businessRule.create({
    data: {
      name: "E2E P293 rule",
      isActive: false,
      onCreate: true,
      siteId: site.id,
      criteria: { match: "all", conditions: [] },
      actions: [{ type: "set", field: "statusId", value: status.id }, { type: "custom", actionIds: [action.id] }],
    },
  });
  const trigger = await db.trigger.create({ data: { name: "E2E P293 trigger", isActive: false, onCreate: true, siteId: site.id, actionIds: [action.id] } });
  const group = await db.technicianGroup.create({ data: { name: "E2E P293 group", isActive: false, siteId: site.id } });
  const person = await db.user.create({ data: { email: email!, name: "E2E P293 Person", userType: "REQUESTER", siteId: site.id, reportingToId: manager.id } });
  console.log(`P293 ${JSON.stringify({ site: site.id, status: status.id, action: action.id, manager: manager.id, rule: rule.id, trigger: trigger.id, group: group.id, person: person.id })}`);
}

/**
 * Phase 294: an inactive "E2E P294 rule" (business rule) with one action that reads and one that no
 * longer does, and an inactive "E2E P294 form rule" whose conditions include one that no longer reads
 * and whose actions are one that reads and one that does not. "make" prints the ids after "P294 ";
 * "read" prints the stored actions; "off" removes them.
 */
async function unreadableActions(step: string | undefined) {
  if (step === "read") {
    const [rule, form] = await Promise.all([db.businessRule.findFirstOrThrow({ where: { name: "E2E P294 rule" } }), db.formRule.findFirstOrThrow({ where: { name: "E2E P294 form rule" } })]);
    console.log(`P294 ${JSON.stringify({ rule: rule.actions, form: form.actions })}`);
    return;
  }
  await db.businessRule.deleteMany({ where: { name: "E2E P294 rule" } });
  await db.formRule.deleteMany({ where: { name: "E2E P294 form rule" } });
  if (step === "off") return;
  const rule = await db.businessRule.create({
    data: {
      name: "E2E P294 rule",
      isActive: false,
      onCreate: true,
      criteria: { match: "all", conditions: [] },
      actions: [{ type: "abort", message: "E2E P294 refused" }, { type: "set", field: "removedField", value: "x" }],
    },
  });
  const form = await db.formRule.create({
    data: {
      name: "E2E P294 form rule",
      isActive: false,
      conditions: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "printer" }, { field: "subject", operator: "gt", value: "abc" }] },
      actions: [{ type: "hide", field: "description" }, { type: "explode", field: "description" }],
    },
  });
  console.log(`P294 ${JSON.stringify({ rule: rule.id, form: form.id })}`);
}

/**
 * Phase 295: records holding choices switched off since: an "E2E P295 dept" at an inactive site with
 * an inactive head (the run's own address), an "E2E P295 template" (problem template) with an inactive
 * life cycle, and an "E2E P295 project" of an inactive type. "make" prints the ids after "P295 ";
 * "read" prints what is stored; "off" removes them.
 */
async function selectKept(step: string | undefined, email: string | undefined) {
  if (step === "read") {
    const [dept, template, project] = await Promise.all([
      db.department.findFirstOrThrow({ where: { name: "E2E P295 dept" } }),
      db.problemTemplate.findFirstOrThrow({ where: { name: "E2E P295 template" } }),
      db.project.findFirstOrThrow({ where: { title: "E2E P295 project" } }),
    ]);
    console.log(`P295 ${JSON.stringify({ dept: { siteId: dept.siteId, headId: dept.headId }, template: template.lifeCycleId, project: project.typeId })}`);
    return;
  }
  await db.project.deleteMany({ where: { title: "E2E P295 project" } });
  await db.projectType.deleteMany({ where: { name: "E2E P295 type" } });
  await db.problemTemplate.deleteMany({ where: { name: "E2E P295 template" } });
  await db.problemLifeCycle.deleteMany({ where: { name: "E2E P295 cycle" } });
  await db.department.deleteMany({ where: { name: "E2E P295 dept" } });
  await db.site.deleteMany({ where: { name: "E2E P295 site" } });
  if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const site = await db.site.create({ data: { name: "E2E P295 site", isActive: false } });
  const head = await db.user.create({ data: { email, name: "E2E P295 Head", userType: "TECHNICIAN", isActive: false } });
  const dept = await db.department.create({ data: { name: "E2E P295 dept", siteId: site.id, headId: head.id } });
  const cycle = await db.problemLifeCycle.create({ data: { name: "E2E P295 cycle", isActive: false } });
  const template = await db.problemTemplate.create({ data: { name: "E2E P295 template", lifeCycleId: cycle.id, isActive: false } });
  const type = await db.projectType.create({ data: { name: "E2E P295 type", isActive: false } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('project_number_seq')`;
  const project = await db.project.create({ data: { number: Number(nextval), title: "E2E P295 project", typeId: type.id } });
  console.log(`P295 ${JSON.stringify({ site: site.id, head: head.id, dept: dept.id, cycle: cycle.id, template: template.id, type: type.id, project: project.id })}`);
}

/**
 * Phase 296: puts the change numbered argv[4] on a new "E2E P296 status" of its stage, then switches
 * that status off. "make <number>" prints its id after "P296 "; "read <number>" prints the change's
 * status; "off" removes the status (the change goes with global cleanup).
 */
async function stageStatusKept(step: string | undefined, number: string | undefined) {
  if (step === "off") {
    await db.change.updateMany({ where: { status: { name: "E2E P296 status" } }, data: { statusId: (await db.stageStatus.findFirstOrThrow({ where: { module: "CHANGE", stage: "submission", isActive: true, isSystem: false } })).id } });
    await db.stageStatus.deleteMany({ where: { name: "E2E P296 status" } });
    return;
  }
  const change = await db.change.findUniqueOrThrow({ where: { number: Number(number) } });
  if (step === "read") {
    console.log(`P296 ${JSON.stringify({ statusId: change.statusId })}`);
    return;
  }
  await db.stageStatus.deleteMany({ where: { name: "E2E P296 status" } });
  const status = await db.stageStatus.create({ data: { module: "CHANGE", stage: change.stage, name: "E2E P296 status", sortOrder: 9999 } });
  await db.change.update({ where: { id: change.id }, data: { statusId: status.id } });
  await db.stageStatus.update({ where: { id: status.id }, data: { isActive: false } });
  console.log(`P296 ${JSON.stringify({ status: status.id })}`);
}

/**
 * Phase 297: an inactive "E2E P297 window" (freeze) for one change type, "E2E P297 type", switched
 * off since. "make" prints the ids after "P297 "; "read" prints the window's change types; "off"
 * removes them.
 */
async function windowKept(step: string | undefined) {
  if (step === "read") {
    const w = await db.changeWindow.findFirstOrThrow({ where: { name: "E2E P297 window" } });
    console.log(`P297 ${JSON.stringify({ changeTypeIds: w.changeTypeIds })}`);
    return;
  }
  await db.changeWindow.deleteMany({ where: { name: "E2E P297 window" } });
  await db.changeType.deleteMany({ where: { name: "E2E P297 type" } });
  if (step === "off") return;
  const type = await db.changeType.create({ data: { name: "E2E P297 type", isActive: false, sortOrder: 9999 } });
  const w = await db.changeWindow.create({
    data: { name: "E2E P297 window", kind: "FREEZE", startsAt: new Date("2031-09-01T18:00:00Z"), durationMinutes: 120, timeZone: "UTC", changeTypeIds: [type.id], isActive: false },
  });
  console.log(`P297 ${JSON.stringify({ window: w.id, type: type.id })}`);
}

/**
 * Phase 447: E2E Tech reports to E2E Admin, who reports to "E2E P447 Head", and E2E Tech has an open
 * request. "make" prints its number after "P447 "; "off" removes it all.
 */
async function p447(mode: string) {
  const user = (email: string) => db.user.findUniqueOrThrow({ where: { email } });
  const [tech, admin] = [await user("e2e-tech@e2e.test"), await user("e2e-admin@e2e.test")];
  await db.request.deleteMany({ where: { subject: { startsWith: "E2E P447 " } } });
  await db.user.updateMany({ where: { id: { in: [tech.id, admin.id] } }, data: { reportingToId: null } });
  await db.user.deleteMany({ where: { email: "e2e-p447-head@e2e.test" } });
  if (mode !== "make") return;
  const head = await db.user.create({ data: { email: "e2e-p447-head@e2e.test", name: "E2E P447 Head", userType: "TECHNICIAN" } });
  await db.user.update({ where: { id: tech.id }, data: { reportingToId: admin.id } });
  await db.user.update({ where: { id: admin.id }, data: { reportingToId: head.id } });
  const requester = await user("e2e-requester@e2e.test");
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const r = await db.request.create({ data: { number: Number(nextval), subject: "E2E P447 printer", description: "Nothing prints since Monday.", requesterId: requester.id, technicianId: tech.id, statusId: open.id } });
  console.log(`P447 ${r.number}`);
}

/**
 * Phase 448: a request whose mail to its requester came back, one of the E2E requester ready to close, and a
 * service template without questions. "make" prints them after "P448 "; "off" removes them and puts the
 * RCA rule back.
 */
async function p448(mode: string) {
  const person = "e2e-p448-priya@e2e.test";
  const requests = await db.request.findMany({ where: { OR: [{ subject: { startsWith: "E2E P448 " } }, { template: { name: "E2E P448 access" } }] }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: requests.map((r) => r.id) } }, { toAddresses: { has: person } }] } });
  await db.request.deleteMany({ where: { id: { in: requests.map((r) => r.id) } } });
  await db.requestTemplate.deleteMany({ where: { name: "E2E P448 access" } });
  await db.user.deleteMany({ where: { email: person } });
  const rules = await db.setting.findUnique({ where: { key: "closureRules" } });
  const value = rules?.value as { request?: object } | null | undefined;
  if (value?.request) await db.setting.update({ where: { key: "closureRules" }, data: { value: { ...value, request: { ...value.request, rca: "NONE" } } } });
  if (mode !== "make") return;
  const priya = await db.user.create({ data: { email: person, name: "E2E P448 Priya Nair", userType: "REQUESTER" } });
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const add = async (subject: string, requesterId: string, resolution: string | null = "Changed the toner.") => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    return db.request.create({ data: { number: Number(nextval), subject, description: "The printer has no toner.", resolution, requesterId, statusId: open.id } });
  };
  const [lost, closing, bare] = [await add("E2E P448 no toner", priya.id), await add("E2E P448 printer", requester.id), await add("E2E P448 unresolved", requester.id, null)];
  await db.emailMessage.create({
    data: {
      direction: "OUTBOUND", status: "SENT", sentAt: new Date(), fromAddress: "desk@e2e.test", toAddresses: [person], subject: "E2E P448 no toner", textBody: "We have your request.", messageId: `<e2e-p448-${lost.id}@e2e.test>`, entityType: "Request", entityId: lost.id,
      bouncedAt: new Date(), bounces: [{ address: person, kind: "ADDRESS", code: "5.1.10", detail: "550 5.1.10 RecipientNotFound", at: new Date().toISOString() }],
    },
  });
  const template = await db.requestTemplate.create({ data: { name: "E2E P448 access", description: "Get access to a business system you do not have yet", kind: "SERVICE_REQUEST", showToRequester: true, isActive: true } });
  console.log(`P448 ${JSON.stringify({ number: lost.number, portal: closing.number, bare: bare.number, template: template.id, person: priya.id })}`);
}

/**
 * Phase 300: an inactive technician (the run's own address) with an open request ("E2E P300
 * printer") and an "E2E P300 SLA" whose escalation reassigns to them. "make" prints the ids after
 * "P300 "; "off" removes them.
 */
async function workWith(step: string | undefined, email: string | undefined) {
  await db.request.deleteMany({ where: { subject: "E2E P300 printer" } });
  await db.sla.deleteMany({ where: { name: "E2E P300 SLA" } });
  if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const tech = await db.user.create({ data: { email, name: "E2E P300 Leaver", userType: "TECHNICIAN" } });
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({ data: { number: Number(nextval), subject: "E2E P300 printer", requesterId: requester.id, technicianId: tech.id, statusId: open.id } });
  const sla = await db.sla.create({
    data: { name: "E2E P300 SLA", kind: "INCIDENT", resolutionMinutes: 60, isActive: false, sortOrder: 9999, escalations: { create: [{ kind: "RESOLUTION", level: 1, offsetMinutes: 0, reassignToId: tech.id }] } },
  });
  await db.user.update({ where: { id: tech.id }, data: { isActive: false } });
  console.log(`P300 ${JSON.stringify({ tech: tech.id, request: request.number, sla: sla.id })}`);
}

/**
 * Phase 314: an inactive technician (the run's own address) owning an open task "E2E P314 toner" on
 * an "E2E P314 printer" request whose active approval stage waits on them. "make" prints the ids
 * after "P314 "; "off" removes them.
 */
async function workListed(step: string | undefined, email: string | undefined) {
  // Phase 327: who owns the task now, and what the person is.
  if (step === "read") {
    const task = await db.requestTask.findFirstOrThrow({ where: { title: "E2E P314 toner" }, select: { ownerId: true } });
    const person = await db.user.findUniqueOrThrow({ where: { email: email! }, select: { userType: true } });
    console.log(`P314 ${JSON.stringify({ userType: person.userType, taskOwner: task.ownerId })}`);
    return;
  }
  await db.request.deleteMany({ where: { subject: "E2E P314 printer" } });
  if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const tech = await db.user.create({ data: { email, name: "E2E P314 Leaver", userType: "TECHNICIAN" } });
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({ data: { number: Number(nextval), subject: "E2E P314 printer", requesterId: requester.id, statusId: open.id } });
  const task = await db.requestTask.create({ data: { requestId: request.id, title: "E2E P314 toner", ownerId: tech.id } });
  await db.approvalStage.create({ data: { requestId: request.id, stage: 1, isActive: true, approvals: { create: { approverId: tech.id } } } });
  await db.user.update({ where: { id: tech.id }, data: { isActive: false } });
  console.log(`P314 ${JSON.stringify({ tech: tech.id, request: request.number, task: task.id })}`);
}

/**
 * Phase 301: a technician (the run's own address) with an open request "E2E P301 printer". "make"
 * prints the ids after "P301 "; "read" prints the person's type and the request's technician; "off"
 * removes them.
 */
async function toRequester(step: string | undefined, email: string | undefined) {
  if (step === "read") {
    const person = await db.user.findUniqueOrThrow({ where: { email: email! }, select: { userType: true } });
    const r = await db.request.findFirstOrThrow({ where: { subject: "E2E P301 printer" }, select: { technicianId: true } });
    console.log(`P301 ${JSON.stringify({ userType: person.userType, technicianId: r.technicianId })}`);
    return;
  }
  await db.request.deleteMany({ where: { subject: "E2E P301 printer" } });
  if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const tech = await db.user.create({ data: { email, name: "E2E P301 Tech", userType: "TECHNICIAN" } });
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  await db.request.create({ data: { number: Number(nextval), subject: "E2E P301 printer", requesterId: requester.id, technicianId: tech.id, statusId: open.id } });
  console.log(`P301 ${JSON.stringify({ tech: tech.id })}`);
}

/**
 * Phase 305: someone else picks the request (by number) up meanwhile: its technician becomes the
 * E2E technician, as their own Pick up would. Prints their name after "P305 ".
 */
async function pickUpHeld(number: string | undefined) {
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true, name: true } });
  await db.request.update({ where: { number: Number(number) }, data: { technicianId: tech.id } });
  console.log(`P305 ${JSON.stringify({ name: tech.name })}`);
}

/**
 * Phase 306: "make" creates an unassigned "E2E P306 problem" and prints its number after "P306 ";
 * "hold" gives it to the E2E technician, as their own Pick up would, and prints their name; "off"
 * removes it.
 */
async function pickUpProblem(step: string | undefined) {
  const title = "E2E P306 problem";
  if (step === "hold") {
    const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true, name: true } });
    await db.problem.updateMany({ where: { title }, data: { technicianId: tech.id } });
    console.log(`P306 ${JSON.stringify({ name: tech.name })}`);
    return;
  }
  const old = await db.problem.findMany({ where: { title }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: old.map((p) => p.id) } } });
  await db.problem.deleteMany({ where: { title } });
  if (step === "off") return;
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
  await db.problem.create({ data: { number: Number(nextval), title } });
  console.log(`P306 ${JSON.stringify({ number: Number(nextval) })}`);
}

/**
 * Phase 307: a change's owner or a release's engineer (by number): "free" clears it, "hold" gives it
 * to the E2E technician, as their own Pick up would, and prints their name after "P307 ". E2E records only.
 */
async function pickUpRecord(kind: string | undefined, number: string | undefined, step: string | undefined) {
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true, name: true } });
  const holder = step === "hold" ? tech.id : null;
  const where = { number: Number(number), title: { startsWith: "E2E " } };
  if (kind === "change") await db.change.updateMany({ where, data: { ownerId: holder } });
  else if (kind === "release") await db.release.updateMany({ where, data: { engineerId: holder } });
  else throw new Error("change or release");
  console.log(`P307 ${JSON.stringify({ name: tech.name })}`);
}

/**
 * Phase 309: "make <email> <number>" creates a technician (the run's own address) and puts the E2E
 * change with that number at its CAB stage with a current round waiting on their vote; prints their
 * id after "P309 ". "off <email>" removes the technician (their vote goes with them).
 */
async function workVotes(step: string | undefined, email: string | undefined, number: string | undefined) {
  if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const change = await db.change.findFirstOrThrow({ where: { number: Number(number), title: { startsWith: "E2E " } }, select: { id: true } });
  const tech = await db.user.create({ data: { email, name: "E2E P309 Voter", userType: "TECHNICIAN" } });
  await db.change.update({ where: { id: change.id }, data: { stage: "cab", cabStatus: "PENDING" } });
  await db.cabRound.create({ data: { changeId: change.id, round: 1, cabName: "E2E P309 CAB", rule: "ALL", votes: { create: [{ approverId: tech.id }] } } });
  console.log(`P309 ${JSON.stringify({ tech: tech.id })}`);
}

/**
 * Phase 308: a technician (the run's own address) on an "E2E P308 CAB" and named by the current
 * approval step of an "E2E P308 laptops" purchase order. "make" prints the ids after "P308 "; "off"
 * removes them.
 */
async function workPurchase(step: string | undefined, email: string | undefined) {
  await db.purchaseOrder.deleteMany({ where: { title: "E2E P308 laptops" } });
  await db.cab.deleteMany({ where: { name: "E2E P308 CAB" } });
  if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const tech = await db.user.create({ data: { email, name: "E2E P308 Approver", userType: "TECHNICIAN" } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const last = await db.purchaseOrder.aggregate({ _max: { number: true } });
  const po = await db.purchaseOrder.create({
    data: {
      number: (last._max.number ?? 0) + 1,
      title: "E2E P308 laptops",
      requestedById: admin.id,
      status: "PENDING_APPROVAL",
      lines: { create: { description: "Laptop", quantity: 2, unitPrice: 800 } },
      approvals: { create: [{ levelName: "Default approvers", sortOrder: 0, approverIds: [tech.id] }] },
    },
  });
  const cab = await db.cab.create({ data: { name: "E2E P308 CAB", members: { create: [{ userId: tech.id }] } } });
  console.log(`P308 ${JSON.stringify({ tech: tech.id, po: po.id, cab: cab.id })}`);
}

/**
 * Phase 302: an inactive technician (the run's own address) with an open "E2E P302 problem", and
 * an "E2E P302 other problem" for nobody. "make" prints the ids after "P302 "; "off" removes them.
 */
async function personList(step: string | undefined, email: string | undefined) {
  await db.problem.deleteMany({ where: { title: { in: ["E2E P302 problem", "E2E P302 other problem"] } } });
  if (email?.endsWith(E2E_DOMAIN)) await db.user.deleteMany({ where: { email } });
  if (step === "off") return;
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
  const tech = await db.user.create({ data: { email, name: "E2E P302 Leaver", userType: "TECHNICIAN", isActive: false } });
  for (const [title, technicianId] of [["E2E P302 problem", tech.id], ["E2E P302 other problem", null]] as const) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
    await db.problem.create({ data: { number: Number(nextval), title, technicianId } });
  }
  console.log(`P302 ${JSON.stringify({ tech: tech.id })}`);
}

/**
 * Phase 328: a service request "E2E P328 laptop <tag>" of E2E Requester's on the "E2E P328 Laptop"
 * service (Laptop model Small or Large, a Justification), answered Small and "E2E P328 new starter".
 * Prints its number after "P328 "; "read <number>" prints its answers as JSON.
 */
async function staleAnswers(step: string | undefined, number: string | undefined) {
  if (step === "read") {
    const r = await db.request.findUniqueOrThrow({ where: { number: Number(number) }, select: { answers: true } });
    console.log(`P328 ${JSON.stringify(Object.fromEntries((r.answers as { id: string; value: string }[]).map((a) => [a.id, a.value])))}`);
    return;
  }
  const questions = [
    { id: "model", label: "Laptop model", type: "SELECT", required: true, options: ["Small", "Large"] },
    { id: "why", label: "Justification", type: "TEXT", required: false },
  ];
  const template =
    (await db.requestTemplate.findFirst({ where: { name: "E2E P328 Laptop" } })) ??
    (await db.requestTemplate.create({ data: { name: "E2E P328 Laptop", kind: "SERVICE_REQUEST", questions } }));
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({
    data: {
      number: Number(nextval),
      subject: `E2E P328 laptop ${Date.now().toString(36)}`,
      kind: "SERVICE_REQUEST",
      templateId: template.id,
      requesterId: requester.id,
      statusId: open.id,
      answers: [
        { id: "model", label: "Laptop model", value: "Small" },
        { id: "why", label: "Justification", value: "E2E P328 new starter" },
      ],
    },
  });
  console.log(`P328 ${request.number}`);
}

/**
 * Phase 329: a project "E2E P329 rollout <tag>" of E2E Admin's from 10 to 20 January 2027 with
 * auto-schedule on, and its milestone "E2E P329 build <tag>" from 11 to 14 January. Prints the
 * project's and the milestone's ids as JSON after "P329 ".
 */
async function ruleMoved() {
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const status = await db.projectStatus.findFirstOrThrow({ where: { isActive: true, statusType: "PENDING" }, orderBy: { sortOrder: "asc" } });
  const role = await db.projectRole.findFirstOrThrow({ orderBy: { name: "asc" } });
  const tag = Date.now().toString(36);
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('project_number_seq')`;
  const day = (s: string) => new Date(`${s}T00:00:00Z`);
  const project = await db.project.create({
    data: {
      number: Number(nextval),
      title: `E2E P329 rollout ${tag}`,
      ownerId: admin.id,
      statusId: status.id,
      startDate: day("2027-01-10"),
      endDate: day("2027-01-20"),
      settings: { autoSchedule: true },
      createdById: admin.id,
      members: { create: { userId: admin.id, roleId: role.id } },
    },
  });
  const milestone = await db.projectMilestone.create({
    data: { projectId: project.id, title: `E2E P329 build ${tag}`, statusId: status.id, startDate: day("2027-01-11"), dueDate: day("2027-01-14"), sortOrder: 0, createdById: admin.id },
  });
  console.log(`P329 ${JSON.stringify({ project: project.id, milestone: milestone.id })}`);
}

/**
 * Phase 333: a draft "E2E P333 monitors <tag>" order whose stored currency is the base currency's own
 * code, as an order raised in a currency that later became the base is. Prints "P333 {id, base}".
 * With "read <id>": its currency and the fields of its latest "Updated" entry.
 */
async function baseCurrencyOrder(read?: string) {
  if (read) {
    const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: read }, select: { currency: true, title: true } });
    const last = await db.auditLog.findFirst({ where: { entityType: "PurchaseOrder", entityId: read, action: "purchase.updated" }, orderBy: { createdAt: "desc" } });
    const fields = ((last?.changes as { changes?: { field: string }[] } | null)?.changes ?? []).map((c) => c.field);
    console.log(`P333 ${JSON.stringify({ currency: po.currency, title: po.title, fields })}`);
    return;
  }
  const ops = (await db.setting.findUnique({ where: { key: "operations" } }))?.value as { currency?: string } | null;
  const base = ops?.currency ?? "INR";
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('po_number_seq')`;
  const po = await db.purchaseOrder.create({
    data: {
      number: Number(nextval),
      title: `E2E P333 monitors ${Date.now().toString(36)}`,
      requestedById: admin.id,
      currency: base,
      lines: { create: { description: "27-inch monitor", quantity: 2, unitPrice: 280 } },
    },
  });
  console.log(`P333 ${JSON.stringify({ id: po.id, base, title: po.title })}`);
}

/**
 * Phase 330: a project with a closed milestone whose actual end closing stamped with a time of day,
 * printed after "P330 " as JSON. With "read <milestone id>": that milestone's actual end and the
 * fields of its latest history entry.
 */
async function stampedMilestone(read?: string) {
  if (read) {
    const m = await db.projectMilestone.findUniqueOrThrow({ where: { id: read }, select: { actualEnd: true, title: true } });
    const last = await db.auditLog.findFirst({ where: { entityType: "ProjectMilestone", entityId: read, action: "milestone.updated" }, orderBy: { createdAt: "desc" } });
    const fields = ((last?.changes as { changes?: { field: string }[] } | null)?.changes ?? []).map((c) => c.field);
    console.log(`P330 ${JSON.stringify({ actualEnd: m.actualEnd?.toISOString() ?? null, title: m.title, fields })}`);
    return;
  }
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const open = await db.projectStatus.findFirstOrThrow({ where: { isActive: true, statusType: "PENDING" }, orderBy: { sortOrder: "asc" } });
  const closed = await db.projectStatus.findFirstOrThrow({ where: { isActive: true, statusType: "COMPLETED", NOT: { systemKey: "canceled" } }, orderBy: { sortOrder: "asc" } });
  const role = await db.projectRole.findFirstOrThrow({ orderBy: { name: "asc" } });
  const tag = Date.now().toString(36);
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('project_number_seq')`;
  const day = (s: string) => new Date(`${s}T00:00:00Z`);
  const project = await db.project.create({
    data: {
      number: Number(nextval),
      title: `E2E P330 rollout ${tag}`,
      ownerId: admin.id,
      statusId: open.id,
      createdById: admin.id,
      members: { create: { userId: admin.id, roleId: role.id } },
    },
  });
  const milestone = await db.projectMilestone.create({
    data: {
      projectId: project.id,
      title: `E2E P330 build ${tag}`,
      statusId: closed.id,
      done: true,
      startDate: day("2027-01-11"),
      dueDate: day("2027-01-14"),
      actualEnd: new Date("2027-01-14T15:45:00Z"),
      sortOrder: 0,
      createdById: admin.id,
    },
  });
  console.log(`P330 ${JSON.stringify({ project: project.id, milestone: milestone.id })}`);
}

/**
 * Phase 334: a technician (`email`, password from E2E_TMP_PASSWORD) who may edit problems but not
 * assign them, and an unassigned "E2E P334 problem"; prints "P334 {number, title}". With
 * "read problem <number>" or "read request <number>": its title (subject) and technician's name.
 */
async function staleAssignment(what: string | undefined, arg: string | undefined, number?: string) {
  if (what === "read") {
    const where = { number: Number(number) };
    const tech = { select: { name: true } };
    const r =
      arg === "problem"
        ? await db.problem.findUniqueOrThrow({ where, select: { title: true, technician: tech } })
        : await db.request.findUniqueOrThrow({ where, select: { subject: true, technician: tech } }).then((q) => ({ title: q.subject, technician: q.technician }));
    console.log(`P334 ${JSON.stringify({ title: r.title, technician: r.technician?.name ?? null })}`);
    return;
  }
  if (what !== "make" || !arg?.endsWith(E2E_DOMAIN)) throw new Error("Usage: stale-assignment make <address of the run's own domain> | read problem|request <number>");
  await db.user.deleteMany({ where: { email: arg } });
  await db.role.deleteMany({ where: { name: "E2E P334 Problem editor" } });
  const role = await db.role.create({ data: { name: "E2E P334 Problem editor", permissions: { create: [{ module: "problems", action: "view" }, { module: "problems", action: "edit" }] } } });
  await db.user.create({ data: { email: arg, name: "E2E P334 Tech", userType: "TECHNICIAN", passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10), roles: { create: { roleId: role.id } } } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
  const problem = await db.problem.create({ data: { number: Number(nextval), title: `E2E P334 problem ${Date.now().toString(36)}` } });
  console.log(`P334 ${JSON.stringify({ number: problem.number, title: problem.title })}`);
}

/**
 * Phase 335: a technician (`email`, password from E2E_TMP_PASSWORD) whose own zone is Auckland and
 * who may edit assets, and a loanable "E2E P335 projector" in store; prints "P335 {id, name}". With
 * "read <asset id>": its open loan's due moment.
 */
/** Phase 416: a technician (`email`, password from E2E_TMP_PASSWORD) nobody else signs in as, who may view requests. */
/**
 * Phase 421: `make <run>` leaves two sites, two requesters who write from the run's own mail domain
 * (one with a request), and a requester at the second site who writes from another, none with a customer. `read <run>`
 * prints who belongs to which customer now.
 */
async function p421(what: string | undefined, run: string | undefined) {
  if (!run || !/^[a-z0-9]{4,12}$/.test(run)) throw new Error("Usage: p421 make|read <run>");
  const domain = `${run}${P421_DOMAIN}`;
  if (what === "read") {
    const people = await db.user.findMany({ where: { AND: [{ email: { endsWith: P421_DOMAIN } }, { email: { contains: run } }] }, orderBy: { email: "asc" }, select: { email: true, customer: { select: { name: true } } } });
    const requests = await db.request.findMany({ where: { subject: { startsWith: `E2E P421 ${run}` } }, orderBy: { subject: "asc" }, select: { number: true, subject: true, customer: { select: { name: true } } } });
    const sites = await db.site.findMany({ where: { name: { startsWith: `E2E P421 ${run}` } }, orderBy: { name: "asc" }, select: { name: true, customer: { select: { name: true } } } });
    console.log(`P421 ${JSON.stringify({ people: people.map((p) => [p.email.split("@")[0], p.customer?.name ?? null]), requests: requests.map((r) => [r.number, r.customer?.name ?? null]), sites: sites.map((s) => [s.name, s.customer?.name ?? null]) })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p421 make|read <run>");
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const yard = await db.site.create({ data: { name: `E2E P421 ${run} Yard` } });
  const depot = await db.site.create({ data: { name: `E2E P421 ${run} Depot` } });
  const role = await db.role.findUniqueOrThrow({ where: { name: "Requester" } });
  const person = (local: string, at = domain, siteId?: string) =>
    db.user.create({ data: { email: `${local}@${at}`, name: `E2E P421 ${local}`, userType: "REQUESTER", loginEnabled: false, siteId, roles: { create: { roleId: role.id } } } });
  const asha = await person("asha");
  await person("ravi");
  // At the second site, and writing from a domain that is nobody's.
  await person("depot", `site-${domain}`, depot.id);
  // At no site, writing from a third domain: found under "Mail domains without a customer".
  await person("lena", `loose-${domain}`);
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({ data: { number: Number(nextval), subject: `E2E P421 ${run} printer`, requesterId: asha.id, statusId: open.id } });
  console.log(`P421 ${JSON.stringify({ domain, yard: yard.name, depot: depot.name, number: request.number })}`);
}

/**
 * Phase 423: `make <run>` leaves a customer with two sites, a requester of that customer at the first
 * site, and an SLA for incidents that comes first in the order. `read <run>` prints the run's requests
 * with their service contract and SLA, and the customer's contracts with their visits done.
 */
async function p423(what: string | undefined, run: string | undefined) {
  if (!run || !/^[a-z0-9]{4,12}$/.test(run)) throw new Error("Usage: p423 make|read <run>");
  const tag = `E2E P423 ${run}`;
  if (what === "read") {
    const requests = await db.request.findMany({ where: { subject: { startsWith: tag } }, orderBy: { number: "asc" }, select: { subject: true, serviceContract: { select: { name: true } }, sla: { select: { name: true } } } });
    const contracts = await db.serviceContract.findMany({ where: { customer: { name: { startsWith: tag } } }, orderBy: { number: "asc" }, select: { name: true, renewedFromId: true, visits: { select: { doneOn: true } } } });
    console.log(
      `P423 ${JSON.stringify({
        requests: requests.map((r) => [r.subject, r.serviceContract?.name ?? null, r.sla?.name ?? null]),
        contracts: contracts.map((c) => [c.name, c.visits.filter((v) => v.doneOn).length, c.visits.length, Boolean(c.renewedFromId)]),
      })}`,
    );
    return;
  }
  if (what !== "make") throw new Error("Usage: p423 make|read <run>");
  const plant = await db.site.create({ data: { name: `${tag} Plant` } });
  const office = await db.site.create({ data: { name: `${tag} Office` } });
  const customer = await db.customer.create({ data: { name: `${tag} Works`, sites: { connect: [{ id: plant.id }, { id: office.id }] } } });
  const role = await db.role.findUniqueOrThrow({ where: { name: "Requester" } });
  const requester = await db.user.create({
    data: { email: `p423-${run}${E2E_DOMAIN}`, name: `${tag} Asha`, userType: "REQUESTER", loginEnabled: false, siteId: plant.id, customerId: customer.id, roles: { create: { roleId: role.id } } },
  });
  // First in the order. Tied to this run's own site, so that it can never reach another test's request in the moments before the contract names it.
  const sla = await db.sla.create({ data: { name: `${tag} Gold`, kind: "INCIDENT", siteId: plant.id, responseMinutes: 30, resolutionMinutes: 240, sortOrder: -100_000 } });
  console.log(`P423 ${JSON.stringify({ customer: customer.name, plant: plant.name, office: office.name, requester: requester.name, sla: sla.name })}`);
}

/**
 * Phase 512: an administrator, and a technician with no way into Passwords yet, both with the
 * password from E2E_TMP_PASSWORD, and a customer with two sites.
 */
async function p512(run: string | undefined) {
  if (!run || !/^[a-z0-9]{4,12}$/.test(run)) throw new Error("Usage: p512 <run>");
  const passwordHash = await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10);
  const boss = { email: `e2e-p512-boss-${run}${E2E_DOMAIN}`, name: `E2E P512 Boss ${run}` };
  const tech = { email: `e2e-p512-tech-${run}${E2E_DOMAIN}`, name: `E2E P512 Tech ${run}` };
  await db.user.deleteMany({ where: { email: { in: [boss.email, tech.email] } } });
  await db.user.create({ data: { ...boss, userType: "TECHNICIAN", passwordHash, roles: { create: { role: { connect: { name: "Administrator" } } } } } });
  await db.user.create({ data: { ...tech, userType: "TECHNICIAN", passwordHash } });
  const [mill, depot] = [`E2E P422 ${run} Mill`, `E2E P422 ${run} Depot`];
  const customer = `E2E P422 ${run} Textiles`;
  await db.customer.create({ data: { name: customer, sites: { create: [{ name: mill }, { name: depot }] } } });
  console.log(`P512 ${JSON.stringify({ boss, tech, customer, mill, depot })}`);
}

/** Phase 512: as if this person had typed the code that opened Passwords half an hour ago. */
async function p512Later(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Usage: p512-later <email>");
  const open = await db.session.findMany({ where: { user: { email }, vaultUnlockedUntil: { not: null } }, select: { id: true, vaultUnlockedUntil: true } });
  for (const s of open) await db.session.update({ where: { id: s.id }, data: { vaultUnlockedUntil: new Date(s.vaultUnlockedUntil!.getTime() - 30 * 60_000) } });
  console.log(`P512-LATER ${open.length}`);
}

/** Phase 513: two contracts that end soon, owned by the administrator of the run, and one mail in the list of what was sent. */
async function p513(run: string | undefined) {
  if (!run || !/^[a-z0-9]{4,12}$/.test(run)) throw new Error("Usage: p513 <run>");
  const owner = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const customer = await db.customer.create({ data: { name: `E2E P513 ${run} Works` } });
  const day = (n: number) => new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 + n * 86_400_000);
  const top = (await db.serviceContract.aggregate({ _max: { number: true } }))._max.number ?? 0;
  for (const [i, days] of [5, 25].entries()) await db.serviceContract.create({ data: { number: top + i + 1, name: `E2E P513 ${run} contract ${i + 1}`, kind: "AMC", customerId: customer.id, startDate: day(days - 364), endDate: day(days), ownerId: owner.id } });
  await db.automationRun.create({ data: { name: `E2E P513 ${run}`, status: "SENT", items: 2, mails: 1, people: [owner.name], lines: [`E2E P513 ${run} contract 1: 5 days`, `E2E P513 ${run} contract 2: 25 days`] } });
  console.log(`P513 ${JSON.stringify({ customer: customer.name, owner: owner.name })}`);
}

/**
 * Phase 422: `make <email> <run>` leaves a technician nobody else signs in as (password from
 * E2E_TMP_PASSWORD) who holds the "Password keeper" role, and a customer with one site.
 * `read <run>` says what the database holds for the run's logins, and whether any of the texts in
 * E2E_P422_NEEDLES (a JSON list of the passwords and notes the test typed) can be read there.
 */
async function p422(what: string | undefined, a: string | undefined, b: string | undefined) {
  if (what === "read") {
    if (!a || !/^[a-z0-9]{4,12}$/.test(a)) throw new Error("Usage: p422 read <run>");
    const rows = await db.credential.findMany({ where: { systemName: { startsWith: `E2E P422 ${a}` } }, orderBy: { systemName: "asc" }, include: { secrets: true } });
    const ids = rows.map((r) => r.id);
    const events = await db.credentialEvent.findMany({ where: { OR: [{ credentialId: { in: ids } }, { label: { startsWith: `E2E P422 ${a}` } }] }, orderBy: { at: "asc" } });
    const actors = [...new Set(events.map((e) => e.actorId).filter((v): v is string => !!v))];
    const audits = await db.auditLog.findMany({ where: { actorId: { in: actors } } });
    const dump = JSON.stringify([rows, events, audits]);
    const needles: string[] = JSON.parse(process.env.E2E_P422_NEEDLES || "[]");
    console.log(
      `P422 ${JSON.stringify({
        logins: rows.map((r) => [r.systemName, r.username, r.currentVersion, r.secrets.length, r.secrets.every((s) => s.sealed.startsWith("vk2:")), r.notesSealed ? r.notesSealed.startsWith("vk2:") : null]),
        actions: events.map((e) => e.action),
        leaks: needles.filter((n) => n && dump.includes(n)).length,
      })}`,
    );
    return;
  }
  if (what === "older") {
    // Phase 431: puts the run's sealed values back into the form kept before a value named its key ("vk1:").
    if (!a || !/^[a-z0-9]{4,12}$/.test(a)) throw new Error("Usage: p422 older <run>");
    const rows = await db.credential.findMany({ where: { systemName: { startsWith: `E2E P422 ${a}` } }, include: { secrets: true } });
    const older = (sealed: string) => sealed.replace(/^vk2:[0-9a-f]{8}:/, "vk1:");
    let changed = 0;
    for (const r of rows) {
      for (const s of r.secrets) {
        await db.credentialSecret.update({ where: { id: s.id }, data: { sealed: older(s.sealed) } });
        changed += 1;
      }
      if (r.notesSealed) {
        await db.credential.update({ where: { id: r.id }, data: { notesSealed: older(r.notesSealed) } });
        changed += 1;
      }
    }
    console.log(`P422 ${JSON.stringify({ changed })}`);
    return;
  }
  if (what !== "make" || !a?.endsWith(E2E_DOMAIN) || !b || !/^[a-z0-9]{4,12}$/.test(b)) throw new Error("Usage: p422 make <address of the run's own domain> <run> | read <run> | older <run>");
  await db.user.deleteMany({ where: { email: a } });
  const role = await db.role.findUniqueOrThrow({ where: { name: "Password keeper" } });
  const passwordHash = await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10);
  await db.user.create({ data: { email: a, name: "E2E P422 Keeper", userType: "TECHNICIAN", passwordHash, roles: { create: { roleId: role.id } } } });
  const site = await db.site.create({ data: { name: `E2E P422 ${b} Plant` } });
  const customer = await db.customer.create({ data: { name: `E2E P422 ${b} Works`, sites: { connect: { id: site.id } } } });
  console.log(`P422 ${JSON.stringify({ customer: customer.name, site: site.name })}`);
}

/**
 * Phase 425: a technician (`email`, password from E2E_TMP_PASSWORD) nobody else signs in as, who may
 * raise and see requests, with a Helpdesk layout of their own saved before widgets were tracked.
 */
async function p425(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Usage: p425 <address of the run's own domain>");
  await db.user.deleteMany({ where: { email } });
  const name = `E2E P425 ${email.split("@")[0].slice(-8)}`;
  await db.role.deleteMany({ where: { name } });
  const role = await db.role.create({ data: { name, permissions: { create: [{ module: "requests", action: "view" }, { module: "requests", action: "create" }, { module: "requests", action: "edit" }] } } });
  await db.user.create({
    data: {
      email,
      name: "E2E P425 Tech",
      userType: "TECHNICIAN",
      passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10),
      roles: { create: { roleId: role.id } },
      dashboardLayout: { helpdesk: [{ key: "tiles", size: "full" }, { key: "trend", size: "half" }] },
    },
  });
  // A requester with a name as long as real ones get, for the width of the request list.
  const requester = await db.role.findUniqueOrThrow({ where: { name: "Requester" } });
  const long = `E2E P425 Bartholomew Montgomery-Fitzgerald ${email.split("@")[0].slice(-8)}`;
  await db.user.deleteMany({ where: { email: `long-${email}` } });
  await db.user.create({ data: { email: `long-${email}`, name: long, userType: "REQUESTER", loginEnabled: false, roles: { create: { roleId: requester.id } } } });
  console.log(`P425 ${JSON.stringify({ requester: long })}`);
}

async function p416(email: string | undefined) {
  if (!email?.endsWith(E2E_DOMAIN)) throw new Error("Usage: p416 <address of the run's own domain>");
  await db.user.deleteMany({ where: { email } });
  await db.role.deleteMany({ where: { name: "E2E P416 Viewer" } });
  const role = await db.role.create({ data: { name: "E2E P416 Viewer", permissions: { create: [{ module: "requests", action: "view" }] } } });
  await db.user.create({ data: { email, name: "E2E P416 Tech", userType: "TECHNICIAN", passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10), roles: { create: { roleId: role.id } } } });
  console.log("P416 made");
}

async function loanDay(what: string | undefined, arg: string | undefined) {
  if (what === "read") {
    const loan = await db.assetLoan.findFirstOrThrow({ where: { assetId: arg, returnedAt: null }, select: { dueAt: true } });
    console.log(`P335 ${JSON.stringify({ dueAt: loan.dueAt.toISOString() })}`);
    return;
  }
  if (what !== "make" || !arg?.endsWith(E2E_DOMAIN)) throw new Error("Usage: loan-day make <address of the run's own domain> | read <asset id>");
  await db.user.deleteMany({ where: { email: arg } });
  await db.role.deleteMany({ where: { name: "E2E P335 Asset keeper" } });
  const role = await db.role.create({ data: { name: "E2E P335 Asset keeper", permissions: { create: [{ module: "assets", action: "view" }, { module: "assets", action: "edit" }] } } });
  await db.user.create({ data: { email: arg, name: "E2E P335 Keeper", userType: "TECHNICIAN", timeZone: "Pacific/Auckland", passwordHash: await bcrypt.hash(process.env.E2E_TMP_PASSWORD!, 10), roles: { create: { roleId: role.id } } } });
  const product = await db.product.findFirstOrThrow();
  const state = await db.assetState.findUniqueOrThrow({ where: { systemKey: "in_store" } });
  const tag = Date.now().toString(36);
  const asset = await db.asset.create({ data: { name: `E2E P335 projector ${tag}`, tag: `E2E-P335-${tag}`, productId: product.id, stateId: state.id, isLoanable: true } });
  console.log(`P335 ${JSON.stringify({ id: asset.id, name: asset.name })}`);
}

/**
 * Phase 339's portal quick wins. "approval": a request of the E2E requester waiting for the E2E
 * colleague's approval. "team on|off": the colleague as the requester's manager, allowed to see
 * their direct reports' requests (always put back off: other specs keep the two apart), plus one
 * request of the requester. "kb": a topic with a published article read more than any other.
 * "approval-off N" and "kb-off N" take them away again, so the colleague has nothing left to
 * approve and the article no longer leads other specs' Home page.
 * Each prints its JSON after "P339 ".
 */
async function p339(what: string | undefined, arg: string | undefined) {
  const [requester, colleague] = await Promise.all([db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } }), db.user.findUniqueOrThrow({ where: { email: E2E_OTHER_EMAIL } })]);
  const status = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
  const tag = Date.now().toString(36);
  const request = async (subject: string) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    return db.request.create({ data: { number: Number(nextval), kind: "INCIDENT", subject, requesterId: requester.id, createdById: requester.id, statusId: status.id } });
  };
  if (what === "approval") {
    const r = await request(`E2E P339 approval ${tag}`);
    await db.approvalStage.create({ data: { requestId: r.id, stage: 1, isActive: true, activatedAt: new Date(), approvals: { create: { approverId: colleague.id } } } });
    console.log(`P339 ${JSON.stringify({ number: r.number, subject: r.subject })}`);
  } else if (what === "team") {
    const on = arg === "on";
    await db.user.update({ where: { id: requester.id }, data: { reportingToId: on ? colleague.id : null } });
    await db.user.update({ where: { id: colleague.id }, data: { seesReporteeRequests: on } });
    if (!on) return;
    const r = await request(`E2E P339 team ${tag}`);
    console.log(`P339 ${JSON.stringify({ number: r.number, subject: r.subject })}`);
  } else if (what === "kb") {
    const author = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
    const topic = await db.solutionTopic.create({ data: { name: `E2E P339 Printing ${tag}` } });
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
    const top = await db.solution.aggregate({ _max: { views: true } });
    const s = await db.solution.create({ data: { number: Number(nextval), title: `E2E P339 Clear a paper jam ${tag}`, content: "Open the tray.", authorId: author.id, status: "APPROVED", isPublic: true, topicId: topic.id, views: (top._max.views ?? 0) + 1000 } });
    console.log(`P339 ${JSON.stringify({ topic: topic.name, topicId: topic.id, title: s.title, number: s.number })}`);
  } else if (what === "approval-off") {
    await db.approvalStage.deleteMany({ where: { request: { number: Number(arg) } } });
  } else if (what === "kb-off") {
    const s = await db.solution.findUnique({ where: { number: Number(arg) }, select: { id: true, topicId: true } });
    if (!s) return;
    await db.solution.delete({ where: { id: s.id } });
    if (s.topicId) await db.solutionTopic.deleteMany({ where: { id: s.topicId, solutions: { none: {} } } });
  } else throw new Error("Usage: p339 approval | approval-off N | team on|off | kb | kb-off N");
}

/**
 * Phase 340's requester custom views. "make": two open requests of the E2E requester that share a
 * run tag, one about a printer and one about mail. "off": removes the requester's portal views.
 * Each prints its JSON after "P340 ".
 */
async function p340(what: string | undefined) {
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  if (what === "off") {
    const { count } = await db.savedView.deleteMany({ where: { userId: requester.id, module: "portal-requests" } });
    console.log(`P340 ${JSON.stringify({ removed: count })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p340 make | off");
  const status = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
  const tag = Date.now().toString(36);
  const made: string[] = [];
  for (const what of ["printer jam", "mailbox full"]) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const r = await db.request.create({ data: { number: Number(nextval), kind: "INCIDENT", subject: `E2E P340 ${tag} ${what}`, requesterId: requester.id, createdById: requester.id, statusId: status.id } });
    made.push(r.subject);
  }
  console.log(`P340 ${JSON.stringify({ tag, printer: made[0], mail: made[1] })}`);
}

/**
 * Phase 356's list controls. "make": twelve open requests of the E2E requester under one tag, named
 * so their subjects sort ("01 alpha" … "12 lima"), the second with the E2E technician. "off": takes
 * the requester's own columns and density of the portal's request list away again. Each prints its
 * JSON after "P356 ".
 */
async function p356(what: string | undefined) {
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  if (what === "off") {
    const strip = (json: unknown) => {
      const rest = { ...(json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : {}) };
      delete rest.portalRequests;
      return rest as object;
    };
    await db.user.update({ where: { id: requester.id }, data: { listColumns: strip(requester.listColumns), listDensity: strip(requester.listDensity) } });
    console.log(`P356 ${JSON.stringify({ reset: true })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p356 make | off");
  const [status, tech] = await Promise.all([db.status.findFirstOrThrow({ where: { systemKey: "open" } }), db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } })]);
  const tag = Date.now().toString(36);
  const words = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliet", "kilo", "lima"];
  const made: string[] = [];
  for (const [i, word] of words.entries()) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const r = await db.request.create({
      data: { number: Number(nextval), kind: "INCIDENT", subject: `E2E P356 ${tag} ${String(i + 1).padStart(2, "0")} ${word}`, requesterId: requester.id, createdById: requester.id, statusId: status.id, technicianId: i === 1 ? tech.id : null },
    });
    made.push(r.subject);
  }
  console.log(`P356 ${JSON.stringify({ tag, subjects: made, technician: tech.name })}`);
}

/**
 * Phase 357's per-requester view scope. "make": a site the E2E requester is put at, a neighbour at
 * that site in another department with one request (holding an internal note), and one request of
 * the E2E colleague in the requester's department at no site. "state": the requester's stored scope
 * and what the last audit entry of their record holds for it. "off <tag>": the requester back at no
 * site with no scope of their own, and the run's records removed. Each prints its JSON after "P357 ".
 */
async function p357(what: string | undefined, arg: string | undefined) {
  if (what === "off") {
    await db.user.updateMany({ where: { email: E2E_REQUESTER_EMAIL }, data: { siteId: null, requestViewScope: null } });
    const prefix = `E2E P357 ${arg ?? ""}`;
    const reqs = (await db.request.findMany({ where: { subject: { startsWith: prefix } }, select: { id: true } })).map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqs } } });
    await db.request.deleteMany({ where: { id: { in: reqs } } });
    await db.user.deleteMany({ where: { email: { startsWith: "e2e-p357-" }, name: { startsWith: prefix } } });
    await db.department.deleteMany({ where: { name: { startsWith: prefix } } });
    await db.site.deleteMany({ where: { name: { startsWith: prefix } } });
    console.log(`P357 ${JSON.stringify({ removed: reqs.length })}`);
    return;
  }
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  if (what === "state") {
    const last = await db.auditLog.findFirst({ where: { entityType: "User", entityId: requester.id }, orderBy: { createdAt: "desc" }, select: { action: true, changes: true } });
    const changes = (last?.changes ?? {}) as Record<string, unknown>;
    console.log(`P357 ${JSON.stringify({ scope: requester.requestViewScope, audited: "requestViewScope" in changes ? changes.requestViewScope : "missing", action: last?.action ?? null })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p357 make | state | off TAG");
  const [status, colleague, admin] = await Promise.all([
    db.status.findFirstOrThrow({ where: { systemKey: "open" } }),
    db.user.findUniqueOrThrow({ where: { email: E2E_OTHER_EMAIL } }),
    db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } }),
  ]);
  const tag = Date.now().toString(36);
  const site = await db.site.create({ data: { name: `E2E P357 ${tag} Site` } });
  const dept = await db.department.create({ data: { name: `E2E P357 ${tag} Dept` } });
  await db.user.update({ where: { id: requester.id }, data: { siteId: site.id, requestViewScope: null } });
  const neighbour = await db.user.create({ data: { email: `e2e-p357-${tag}${E2E_DOMAIN}`, name: `E2E P357 ${tag} Neighbour`, userType: "REQUESTER", siteId: site.id, departmentId: dept.id } });
  const request = async (subject: string, by: { id: string }, departmentId: string | null, siteId: string | null) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    return db.request.create({ data: { number: Number(nextval), kind: "INCIDENT", subject, requesterId: by.id, createdById: by.id, statusId: status.id, departmentId, siteId } });
  };
  const atSite = await request(`E2E P357 ${tag} projector`, neighbour, dept.id, site.id);
  await db.requestComment.create({ data: { requestId: atSite.id, authorId: admin.id, kind: "NOTE", isPublic: false, body: `E2E P357 ${tag} internal note` } });
  const inDept = await request(`E2E P357 ${tag} badge`, colleague, colleague.departmentId, null);
  console.log(`P357 ${JSON.stringify({ tag, requesterId: requester.id, neighbour: neighbour.name, site: { number: atSite.number, subject: atSite.subject }, dept: { number: inDept.number, subject: inDept.subject }, note: `E2E P357 ${tag} internal note` })}`);
}

/**
 * Phase 341's Assets tab. "make": for the E2E requester, an asset they confirmed, a consumable
 * given to them (5, later changed to 3) and a software licence allocated to them. "off <tag>":
 * removes them. Each prints its JSON after "P341 ".
 */
async function p341(what: string | undefined, arg: string | undefined) {
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  if (what === "off") {
    const prefix = `E2E P341 ${arg ?? "-"}`;
    await db.consumable.deleteMany({ where: { name: { startsWith: prefix } } });
    await db.software.deleteMany({ where: { name: { startsWith: prefix } } });
    await db.asset.deleteMany({ where: { name: { startsWith: prefix } } });
    console.log(`P341 ${JSON.stringify({ removed: prefix })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p341 make | off TAG");
  const tag = Date.now().toString(36);
  const [product, inUse] = await Promise.all([db.product.findFirstOrThrow(), db.assetState.findFirstOrThrow({ where: { systemKey: "in_use" } })]);
  const asset = await db.asset.create({ data: { name: `E2E P341 ${tag} Dock`, tag: `P341-${tag}`, productId: product.id, stateId: inUse.id, userId: requester.id, assignedAt: new Date() } });
  await db.assetAcknowledgement.create({ data: { assetId: asset.id, userId: requester.id, status: "ACCEPTED", respondedAt: new Date() } });
  const toner = await db.consumable.create({ data: { name: `E2E P341 ${tag} Toner`, unit: "cartridge", quantity: 20 } });
  const issue = await db.consumableMovement.create({ data: { consumableId: toner.id, kind: "ISSUE", quantity: -5, balance: 15, userId: requester.id } });
  await db.consumableMovement.create({ data: { consumableId: toner.id, kind: "ISSUE", quantity: 2, balance: 17, userId: requester.id, correctsId: issue.id } });
  const software = await db.software.create({ data: { name: `E2E P341 ${tag} Office` } });
  const lic = await db.softwareLicense.create({ data: { softwareId: software.id, name: `E2E P341 ${tag} Office seats`, licenseKey: `E2E-P341-KEY-${tag}` } });
  await db.licenseAllocation.create({ data: { licenseId: lic.id, userId: requester.id } });
  console.log(`P341 ${JSON.stringify({ tag, asset: asset.name, toner: toner.name, software: software.name, licence: lic.name, key: lic.licenseKey })}`);
}

/**
 * Phase 343's approval email buttons. "make": a request of the E2E requester waiting for the
 * colleague's approval. "read N": the colleague's approval status on it. "off N": removes the
 * approval and the request, so the colleague has nothing left to approve. Each prints after "P343 ".
 */
/**
 * Phase 344: `make` puts the E2E requester (alone) in a temporary user group and shares a home page
 * with it: Announcements only, one column, no shortcut cards. Prints the page and group ids after
 * "P344 ". `off` deletes every "E2E P344" page and group.
 */
async function p344(what: string | undefined) {
  const off = async () => {
    await db.portalPage.deleteMany({ where: { name: { startsWith: "E2E P344" } } });
    await db.userGroup.deleteMany({ where: { name: { startsWith: "E2E P344" } } });
  };
  if (what === "off") return off();
  if (what !== "make") throw new Error("Usage: p344 make | off");
  await off();
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const group = await db.userGroup.create({ data: { name: "E2E P344 group", members: { create: { userId: requester.id } } } });
  const page = await db.portalPage.create({
    data: { name: "E2E P344 page", userGroupIds: [group.id], widgets: ["announcements"], columns: 1, showTiles: false, sortOrder: 0 },
  });
  console.log(`P344 ${JSON.stringify({ pageId: page.id, groupId: group.id })}`);
}

/**
 * Phase 345: `on` switches live chat on with the E2E technician as its only representative (offline,
 * no teams); `off` switches it back off (the dev default) and deletes the "E2E P345" chats and the
 * requests raised from them. Both start from a clean slate.
 */
async function p345(what: string | undefined) {
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  const clear = async () => {
    await clearChats("E2E P345");
    await db.user.update({ where: { id: tech.id }, data: { chatOnline: false, chatSeenAt: null } });
  };
  if (what === "off") {
    await clear();
    await setChat({ enabled: false, placement: "docked", representativeIds: [], groupIds: [] });
    return;
  }
  if (what !== "on") throw new Error("Usage: p345 on | off");
  await clear();
  await setChat({ enabled: true, placement: "docked", representativeIds: [tech.id], groupIds: [] });
}

const setChat = (value: object) => db.setting.upsert({ where: { key: "chat" }, create: { key: "chat", value }, update: { value } });

/**
 * Deletes the chats whose topic starts with `prefix`, the requests raised from them or that they
 * were added to, and (Phase 347) the files of both on disk.
 */
async function clearChats(prefix: string) {
  const chats = await db.chatSession.findMany({ where: { topic: { startsWith: prefix } }, select: { id: true, requestId: true } });
  const reqIds = chats.map((c) => c.requestId).filter((x): x is string => !!x);
  const files = await db.attachment.findMany({ where: { OR: [{ chatMessage: { sessionId: { in: chats.map((c) => c.id) } } }, { requestId: { in: reqIds } }] }, select: { storageKey: true } });
  const root = path.resolve(process.env.STORAGE_DIR || "./storage");
  for (const f of files) await rm(path.join(root, f.storageKey), { force: true });
  await db.chatSession.deleteMany({ where: { id: { in: chats.map((c) => c.id) } } });
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqIds } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: reqIds } } });
  await db.request.deleteMany({ where: { id: { in: reqIds } } });
}

/**
 * Phase 347: `on` switches live chat on as `p345 on` does and adds a live chat reply template
 * ("E2E P347 greeting", open to every technician); `off` removes the "E2E P347" chats, the requests
 * raised from them and their files, and the template, and switches chat back off.
 */
async function p347(what: string | undefined) {
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  const clear = async () => {
    await clearChats("E2E P347");
    await db.responseTemplate.deleteMany({ where: { name: { startsWith: "E2E P347" } } });
    await db.user.update({ where: { id: tech.id }, data: { chatOnline: false, chatSeenAt: null } });
  };
  if (what === "off") {
    await clear();
    await setChat({ enabled: false, placement: "docked", representativeIds: [], groupIds: [] });
    return;
  }
  if (what !== "on") throw new Error("Usage: p347 on | off");
  await clear();
  await db.responseTemplate.create({ data: { name: "E2E P347 greeting", kind: "CHAT", body: "Hello {{requester.name}}, this is {{me.name}}." } });
  await setChat({ enabled: true, placement: "docked", representativeIds: [tech.id], groupIds: [] });
}

/**
 * Phase 348's problem approval buttons. "make": an open problem whose approval level is sent to the
 * E2E technician, printing its number and title. "read N": that approval's status. "off N": removes
 * the problem. Each prints its JSON after "P348 ".
 */
/**
 * Phase 352's pending surveys. "make": switches the satisfaction survey on (the setting is kept
 * aside to put back) and gives the E2E requester a resolved request with a survey waiting, and the
 * colleague another, so there is somebody else's survey to ask for. Surveys the requester still had
 * waiting from earlier specs of the run are removed, so the widget holds this one alone. Prints the
 * survey ids, the requester's request number and subject, and the survey's Success and Failure
 * messages after "P352 ". "answered <id>": whether that survey has been answered. "switch on|off":
 * the survey's own switch. "off": puts the setting back and removes the "E2E P352" requests (their
 * surveys go with them).
 */
async function p352(what: string | undefined, arg: string | undefined) {
  const SAVED = "e2e.p352.survey";
  const off = async () => {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (saved) {
      const value = (saved.value as { value?: unknown }).value;
      if (value === undefined) await db.setting.deleteMany({ where: { key: "survey" } });
      else await db.setting.upsert({ where: { key: "survey" }, create: { key: "survey", value: value as never }, update: { value: value as never } });
      await db.setting.delete({ where: { key: SAVED } });
    }
    const ids = (await db.request.findMany({ where: { subject: { startsWith: "E2E P352 " } }, select: { id: true } })).map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
    await db.request.deleteMany({ where: { id: { in: ids } } });
  };
  if (what === "off") return off();
  if (what === "answered") {
    const row = await db.surveyResponse.findUniqueOrThrow({ where: { id: arg ?? "" }, select: { respondedAt: true, request: { select: { subject: true } } } });
    if (!row.request.subject.startsWith("E2E P352 ")) throw new Error("Only the run's own surveys.");
    console.log(`P352 ${JSON.stringify({ answered: row.respondedAt !== null })}`);
    return;
  }
  const enable = async (enabled: boolean) => {
    const row = await db.setting.findUnique({ where: { key: "survey" } });
    const value = { ...((row?.value as object | null) ?? {}), enabled };
    await db.setting.upsert({ where: { key: "survey" }, create: { key: "survey", value }, update: { value } });
  };
  if (what === "switch") return enable(arg === "on");
  if (what !== "make") throw new Error("Usage: p352 make | answered ID | switch on|off | off");
  await off();
  const survey = await db.setting.findUnique({ where: { key: "survey" } });
  await db.setting.create({ data: { key: SAVED, value: { value: (survey?.value ?? undefined) as never } } });
  await enable(true);
  const texts = (survey?.value ?? {}) as { thanks?: string; failure?: string };
  const [requester, colleague] = await Promise.all([db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } }), db.user.findUniqueOrThrow({ where: { email: E2E_OTHER_EMAIL } })]);
  const status = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
  const tag = Date.now().toString(36);
  await db.surveyResponse.deleteMany({ where: { respondedAt: null, request: { requesterId: requester.id } } });
  const make = async (userId: string, subject: string) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    // The token is never used: the portal opens the survey by its id, for its own requester only.
    return db.request.create({
      data: { number: Number(nextval), kind: "INCIDENT", subject, requesterId: userId, createdById: userId, statusId: status.id, survey: { create: { tokenHash: `e2e-p352-${tag}-${userId}`, expiresAt: new Date(Date.now() + 7 * 86_400_000) } } },
      select: { number: true, subject: true, survey: { select: { id: true } } },
    });
  };
  const mine = await make(requester.id, `E2E P352 ${tag} projector lamp`);
  const theirs = await make(colleague.id, `E2E P352 ${tag} colleague badge`);
  console.log(
    `P352 ${JSON.stringify({
      id: mine.survey!.id,
      otherId: theirs.survey!.id,
      number: mine.number,
      subject: mine.subject,
      otherSubject: theirs.subject,
      thanks: texts.thanks ?? "Thank you for your feedback.",
      answered: texts.failure?.trim() || "Thanks, we already have your answers for this request.",
    })}`,
  );
}

/**
 * Phase 353's consumables widget. "make": a toner given to the E2E requester (5, later changed to
 * 3), a keyboard given to them for a request of their own, and a cable given to the colleague, each
 * named with this run's tag. Prints the names, the request's number and the tag after "P353 ".
 * "tab off": hides the portal's Assets tab (the portal setting is kept aside first). "tab on": puts
 * the setting back. "off <tag>": puts the setting back and removes the run's consumables and request.
 */
async function p353(what: string | undefined, arg: string | undefined) {
  const SAVED = "e2e.p353.portal";
  const restore = async () => {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (!saved) return;
    const value = (saved.value as { value?: unknown }).value;
    if (value === undefined) await db.setting.deleteMany({ where: { key: "portal" } });
    else await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value: value as never }, update: { value: value as never } });
    await db.setting.delete({ where: { key: SAVED } });
  };
  if (what === "tab") {
    if (arg !== "off") return restore();
    const row = await db.setting.findUnique({ where: { key: "portal" } });
    if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { value: (row?.value ?? undefined) as never } } });
    const stored = (row?.value as { navTabs?: unknown } | null)?.navTabs;
    const navTabs = (Array.isArray(stored) ? stored : ["catalog", "requests", "assets", "solutions", "announcements", "reminders", "approvals"]).filter((t) => t !== "assets");
    const value = { ...((row?.value as object | null) ?? {}), navTabs };
    await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value }, update: { value } });
    return;
  }
  if (what === "off") {
    await restore();
    const prefix = `E2E P353 ${arg ?? "-"}`;
    await db.consumable.deleteMany({ where: { name: { startsWith: prefix } } });
    const ids = (await db.request.findMany({ where: { subject: { startsWith: prefix } }, select: { id: true } })).map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
    await db.request.deleteMany({ where: { id: { in: ids } } });
    return;
  }
  if (what !== "make") throw new Error("Usage: p353 make | tab off|on | off TAG");
  const [requester, colleague] = await Promise.all([db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } }), db.user.findUniqueOrThrow({ where: { email: E2E_OTHER_EMAIL } })]);
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const tag = Date.now().toString(36);
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({
    data: { number: Number(nextval), kind: "INCIDENT", subject: `E2E P353 ${tag} broken keyboard`, requesterId: requester.id, createdById: requester.id, statusId: open.id },
  });
  const toner = await db.consumable.create({ data: { name: `E2E P353 ${tag} Toner`, unit: "cartridge", quantity: 20 } });
  const issue = await db.consumableMovement.create({ data: { consumableId: toner.id, kind: "ISSUE", quantity: -5, balance: 15, userId: requester.id } });
  await db.consumableMovement.create({ data: { consumableId: toner.id, kind: "ISSUE", quantity: 2, balance: 17, userId: requester.id, correctsId: issue.id } });
  const keyboard = await db.consumable.create({ data: { name: `E2E P353 ${tag} Keyboard`, quantity: 5 } });
  await db.consumableMovement.create({ data: { consumableId: keyboard.id, kind: "ISSUE", quantity: -1, balance: 4, userId: requester.id, requestId: request.id } });
  const cable = await db.consumable.create({ data: { name: `E2E P353 ${tag} Cable`, unit: "m", quantity: 50 } });
  await db.consumableMovement.create({ data: { consumableId: cable.id, kind: "ISSUE", quantity: -4, balance: 46, userId: colleague.id } });
  console.log(`P353 ${JSON.stringify({ tag, toner: toner.name, keyboard: keyboard.name, cable: cable.name, number: request.number })}`);
}

/**
 * Phase 354's frequently used templates widget. "make <email>": a requester of the run's own domain
 * (password from E2E_TMP_PASSWORD) whom no other spec signs in as, so the widget holds this spec's
 * templates alone; four templates named with this run's tag (a service one and an incident one, each
 * raised twice by that person, the incident one last; one switched off that they raised four times;
 * one only the E2E colleague raised). Prints the tag and the templates' ids and names after "P354 ".
 * "tab off": hides the portal's Catalog tab (the portal setting is kept aside first). "tab on": puts
 * the setting back. "off <tag>": puts the setting back and removes the run's requests and templates
 * (the person goes with the run's other users).
 */
async function p354(what: string | undefined, arg: string | undefined) {
  const SAVED = "e2e.p354.portal";
  const restore = async () => {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (!saved) return;
    const value = (saved.value as { value?: unknown }).value;
    if (value === undefined) await db.setting.deleteMany({ where: { key: "portal" } });
    else await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value: value as never }, update: { value: value as never } });
    await db.setting.delete({ where: { key: SAVED } });
  };
  if (what === "tab") {
    if (arg !== "off") return restore();
    const row = await db.setting.findUnique({ where: { key: "portal" } });
    if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { value: (row?.value ?? undefined) as never } } });
    const stored = (row?.value as { navTabs?: unknown } | null)?.navTabs;
    const navTabs = (Array.isArray(stored) ? stored : ["catalog", "requests", "assets", "solutions", "announcements", "reminders", "approvals"]).filter((t) => t !== "catalog");
    const value = { ...((row?.value as object | null) ?? {}), navTabs };
    await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value }, update: { value } });
    return;
  }
  if (what === "off") {
    await restore();
    const prefix = `E2E P354 ${arg ?? "-"}`;
    const ids = (await db.request.findMany({ where: { subject: { startsWith: prefix } }, select: { id: true } })).map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
    await db.request.deleteMany({ where: { id: { in: ids } } });
    await db.requestTemplate.deleteMany({ where: { name: { startsWith: prefix } } });
    return;
  }
  if (what !== "make") throw new Error("Usage: p354 make EMAIL | tab off|on | off TAG");
  await throwawayUser(arg);
  const [person, colleague] = await Promise.all([db.user.findUniqueOrThrow({ where: { email: arg } }), db.user.findUniqueOrThrow({ where: { email: E2E_OTHER_EMAIL } })]);
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const tag = Date.now().toString(36);
  const template = (name: string, more: { kind?: "INCIDENT" | "SERVICE_REQUEST"; isActive?: boolean } = {}) =>
    db.requestTemplate.create({ data: { name: `E2E P354 ${tag} ${name}`, kind: more.kind ?? "SERVICE_REQUEST", isActive: more.isActive }, select: { id: true, name: true, kind: true } });
  const raise = async (t: { id: string; name: string; kind: "INCIDENT" | "SERVICE_REQUEST" }, requesterId: string, daysAgo: number[]) => {
    for (const d of daysAgo) {
      const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
      await db.request.create({
        data: { number: Number(nextval), kind: t.kind, subject: `${t.name} earlier`, requesterId, createdById: requesterId, statusId: open.id, templateId: t.id, createdAt: new Date(Date.now() - d * 86_400_000) },
      });
    }
  };
  const laptop = await template("Laptop loan");
  const wifi = await template("Wifi problem", { kind: "INCIDENT" });
  const retired = await template("Old form", { isActive: false });
  const parking = await template("Parking permit");
  await raise(laptop, person.id, [10, 12]);
  await raise(wifi, person.id, [1, 2]);
  await raise(retired, person.id, [3, 4, 5, 6]);
  await raise(parking, colleague.id, [1]);
  console.log(`P354 ${JSON.stringify({ tag, laptop: { id: laptop.id, name: laptop.name }, wifi: { id: wifi.id, name: wifi.name }, retired: retired.name, parking: parking.name })}`);
}

/**
 * Phase 358's portal dashboard. "make EMAIL": a requester of this run alone with two open requests
 * (one past its due date), one to confirm, one closed four days after it was raised, and one they
 * raised for the E2E colleague; two categories named with the run's tag. Prints the tag, the
 * subjects and the category names after "P358 ". "tab on|off": ticks or unticks the Dashboard tab
 * (the portal's settings are kept aside first). "layout plain|full": the requester layout without,
 * or with, the due date and the category (kept aside first). "off TAG": puts both settings back and
 * removes the run's requests and categories.
 */
async function p358(what: string | undefined, arg: string | undefined) {
  const keep = async (key: "portal" | "portalRequestPage") => {
    const saved = `e2e.p358.${key}`;
    const row = await db.setting.findUnique({ where: { key } });
    if (!(await db.setting.findUnique({ where: { key: saved } }))) await db.setting.create({ data: { key: saved, value: { value: (row?.value ?? undefined) as never } } });
    return row;
  };
  const restore = async (key: "portal" | "portalRequestPage") => {
    const saved = await db.setting.findUnique({ where: { key: `e2e.p358.${key}` } });
    if (!saved) return;
    const value = (saved.value as { value?: unknown }).value;
    if (value === undefined) await db.setting.deleteMany({ where: { key } });
    else await db.setting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
    await db.setting.delete({ where: { key: saved.key } });
  };
  if (what === "tab") {
    const row = await keep("portal");
    const stored = (row?.value as { navTabs?: unknown } | null)?.navTabs;
    const others = (Array.isArray(stored) ? stored : ["catalog", "requests", "assets", "solutions", "announcements", "reminders", "approvals"]).filter((t) => t !== "dashboard");
    const value = { ...((row?.value as object | null) ?? {}), navTabs: arg === "on" ? ["dashboard", ...others] : others };
    await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value }, update: { value } });
    return;
  }
  if (what === "layout") {
    const row = await keep("portalRequestPage");
    const properties = ["requestId", "status", "kind", "technician", "requester", "createdAt", "lastActivityAt", "approvalStatus", "attachments", ...(arg === "full" ? ["dueBy", "category"] : [])];
    const value = { ...((row?.value as object | null) ?? {}), layout: { properties, cards: ["properties", "requester"], requesterCard: false } };
    await db.setting.upsert({ where: { key: "portalRequestPage" }, create: { key: "portalRequestPage", value }, update: { value } });
    return;
  }
  if (what === "off") {
    await restore("portal");
    await restore("portalRequestPage");
    const prefix = `E2E P358 ${arg ?? "-"}`;
    const ids = (await db.request.findMany({ where: { subject: { startsWith: prefix } }, select: { id: true } })).map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
    await db.request.deleteMany({ where: { id: { in: ids } } });
    await db.category.deleteMany({ where: { name: { startsWith: prefix } } });
    return;
  }
  if (what !== "make") throw new Error("Usage: p358 make EMAIL | tab on|off | layout plain|full | off TAG");
  await throwawayUser(arg);
  const [person, colleague] = await Promise.all([db.user.findUniqueOrThrow({ where: { email: arg } }), db.user.findUniqueOrThrow({ where: { email: E2E_OTHER_EMAIL } })]);
  const status = async (systemKey: string) => (await db.status.findUniqueOrThrow({ where: { systemKey } })).id;
  const [open, resolved, closed] = [await status("open"), await status("resolved"), await status("closed")];
  const tag = Date.now().toString(36);
  const hardware = await db.category.create({ data: { name: `E2E P358 ${tag} Hardware` } });
  const access = await db.category.create({ data: { name: `E2E P358 ${tag} Access` } });
  const HOUR = 3_600_000;
  const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
  const raise = async (name: string, data: { statusId: string; categoryId?: string; requesterId?: string; createdAt: Date; resolutionDueAt?: Date; resolvedAt?: Date; closedAt?: Date }) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const subject = `E2E P358 ${tag} ${name}`;
    await db.request.create({ data: { number: Number(nextval), subject, requesterId: person.id, createdById: person.id, ...data } });
    return subject;
  };
  // All raised within the last two hours (this month, but for the first hours of a month); the
  // closed one was resolved an hour after it was raised.
  const subjects = {
    open: await raise("Monitor flickers", { statusId: open, categoryId: hardware.id, createdAt: ago(1), resolutionDueAt: new Date(Date.now() + 48 * HOUR) }),
    late: await raise("Laptop will not start", { statusId: open, categoryId: hardware.id, createdAt: ago(1.5), resolutionDueAt: ago(0.5) }),
    confirm: await raise("Shared drive access", { statusId: resolved, categoryId: access.id, createdAt: ago(1.5), resolvedAt: ago(0.5) }),
    closed: await raise("Keyboard replaced", { statusId: closed, categoryId: hardware.id, createdAt: ago(2), resolvedAt: ago(1), closedAt: ago(0.5) }),
    forColleague: await raise("Badge for a colleague", { statusId: open, requesterId: colleague.id, createdAt: ago(1), resolutionDueAt: ago(0.5) }),
  };
  console.log(`P358 ${JSON.stringify({ tag, subjects, hardware: hardware.name, access: access.name })}`);
}

/**
 * Phase 355's printable solution. "make": a topic and four articles named with this run's tag: a
 * published public one with a formatted text, two file rows, keywords and an internal comment; a
 * draft; a published one kept internal; and a published public one meant for a user group the E2E
 * requester is not in. Prints their numbers, the names and the reference after "P355 ".
 * "views <number>": how often the run's article was read. "kb off": hides the knowledge base from
 * requesters (the setting is kept aside first). "kb on": puts the setting back. "off <tag>": puts the
 * setting back and removes the run's articles, topic and group.
 */
async function p355(what: string | undefined, arg: string | undefined) {
  const SAVED = "e2e.p355.solutions";
  const restore = async () => {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (!saved) return;
    const value = (saved.value as { value?: unknown }).value;
    if (value === undefined) await db.setting.deleteMany({ where: { key: "solutions" } });
    else await db.setting.upsert({ where: { key: "solutions" }, create: { key: "solutions", value: value as never }, update: { value: value as never } });
    await db.setting.delete({ where: { key: SAVED } });
  };
  if (what === "kb") {
    if (arg !== "off") return restore();
    const row = await db.setting.findUnique({ where: { key: "solutions" } });
    if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { value: (row?.value ?? undefined) as never } } });
    const value = { ...((row?.value as object | null) ?? {}), portalSearch: false };
    await db.setting.upsert({ where: { key: "solutions" }, create: { key: "solutions", value }, update: { value } });
    return;
  }
  if (what === "views") {
    const s = await db.solution.findFirstOrThrow({ where: { number: Number(arg), title: { startsWith: "E2E P355 " } }, select: { views: true } });
    console.log(`P355 ${JSON.stringify({ views: s.views })}`);
    return;
  }
  if (what === "off") {
    await restore();
    const prefix = `E2E P355 ${arg ?? "-"}`;
    await db.solution.deleteMany({ where: { title: { startsWith: prefix } } });
    await db.solutionTopic.deleteMany({ where: { name: { startsWith: prefix } } });
    await db.userGroup.deleteMany({ where: { name: { startsWith: prefix } } });
    return;
  }
  if (what !== "make") throw new Error("Usage: p355 make | views N | kb off|on | off TAG");
  const author = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const tag = Date.now().toString(36);
  const name = (rest: string) => `E2E P355 ${tag} ${rest}`;
  const topic = await db.solutionTopic.create({ data: { name: name("Printing") } });
  const group = await db.userGroup.create({ data: { name: name("Finance") } });
  const make = async (title: string, more: { status?: "DRAFT" | "APPROVED"; isPublic?: boolean; userGroupIds?: string[]; full?: boolean } = {}) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
    return db.solution.create({
      data: {
        number: Number(nextval),
        title: name(title),
        content: more.full ? "Open tray 2 and pull the sheet out." : `${title} text`,
        contentHtml: more.full ? "<p>Open <strong>tray 2</strong> and pull the sheet out.</p>" : null,
        authorId: author.id,
        status: more.status ?? "APPROVED",
        isPublic: more.isPublic ?? true,
        userGroupIds: more.userGroupIds ?? [],
        ...(more.full
          ? {
              topicId: topic.id,
              keywords: [`p355kw${tag}`],
              internalComments: `E2E P355 ${tag} vendor note`,
              approvedById: author.id,
              attachments: {
                create: ["tray-diagram.pdf", "model-list.txt"].map((fileName) => ({ fileName, mimeType: "text/plain", size: 20, storageKey: `e2e/p355-${tag}-${fileName}`, uploadedById: author.id })),
              },
            }
          : {}),
      },
      select: { number: true, title: true },
    });
  };
  const jam = await make("Clear a paper jam", { full: true });
  const draft = await make("Draft article", { status: "DRAFT" });
  const internal = await make("Internal article", { isPublic: false });
  const finance = await make("Finance only", { userGroupIds: [group.id] });
  const prefix = ((await db.setting.findUnique({ where: { key: "solutions" } }))?.value as { prefix?: string } | null)?.prefix ?? "SOL-";
  console.log(
    `P355 ${JSON.stringify({ tag, number: jam.number, title: jam.title, reference: `${prefix}${jam.number}`, topic: topic.name, keyword: `p355kw${tag}`, note: `E2E P355 ${tag} vendor note`, author: author.name, draft: draft.number, internal: internal.number, finance: finance.number })}`,
  );
}

/**
 * Phase 350: "make": a normal change at Planning whose change approver is the E2E technician (Submission
 * signed off before, so nothing waits on them until it is sent back). Prints its number, title and tag
 * after "P350 ". "link <change>": the path of the Sign off button in the newest "Sign-off needed" mail to
 * the technician. "signed <change>": whether Submission is signed off. "off <tag>": removes it.
 */
async function p350(what: string | undefined, arg: string | undefined) {
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  const mine = (n: string | undefined) => db.change.findFirstOrThrow({ where: { number: Number(n), title: { startsWith: "E2E P350 " } }, select: { id: true } });
  if (what === "link") {
    const mail = await db.emailMessage.findFirst({ where: { entityId: (await mine(arg)).id, toAddresses: { has: tech.email }, subject: { contains: "Sign-off needed" } }, orderBy: { sendAfter: "desc" } });
    const url = mail?.textBody?.match(/^Sign off: (\S+)$/m)?.[1] ?? null;
    console.log(`P350 ${JSON.stringify({ path: url ? new URL(url).pathname + new URL(url).search : null })}`);
    return;
  }
  if (what === "signed") {
    console.log(`P350 ${JSON.stringify({ signed: (await db.stageApproval.count({ where: { changeId: (await mine(arg)).id, stage: "submission" } })) > 0 })}`);
    return;
  }
  if (what === "off") {
    if (!arg) throw new Error("Usage: p350 off <tag>");
    const ids = (await db.change.findMany({ where: { title: { startsWith: `E2E P350 ${arg} ` } }, select: { id: true } })).map((c) => c.id);
    await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
    await db.notification.deleteMany({ where: { entityId: { in: ids } } });
    const removed = await db.change.deleteMany({ where: { id: { in: ids } } });
    console.log(`P350 ${JSON.stringify({ removed: removed.count })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p350 make | link N | signed N | off TAG");
  const tag = Date.now().toString(36);
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL } });
  const workflow = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } });
  const status = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "CHANGE", systemKey: "planning.default" } } });
  const number = Number((await db.$queryRawUnsafe<{ nextval: bigint }[]>(`SELECT nextval('change_number_seq')`))[0].nextval);
  const change = await db.change.create({
    data: { number, title: `E2E P350 ${tag} storage move`, workflowId: workflow.id, stage: "planning", statusId: status.id, approverId: tech.id, requesterId: admin.id, createdById: admin.id, stageApprovals: { create: { stage: "submission", userId: tech.id } } },
  });
  console.log(`P350 ${JSON.stringify({ tag, change: change.number, title: change.title })}`);
}

/**
 * Phase 349: "make": a change at its CAB stage with the E2E technician's vote waiting in its current
 * round; another change with a change approval level waiting on them (without an email, My approvals
 * lists CAB votes and sign-offs before change approvals); and a release at Development with them as its
 * development lead, so its sign-off waits on them. Prints the numbers, titles and tag after "P349 ".
 * "vote <change>": their vote's decision. "signed <release>": whether its Development sign-off is given.
 * "off <tag>": removes all three.
 */
async function p349(what: string | undefined, arg: string | undefined) {
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  if (what === "vote") {
    const v = await db.cabVote.findFirst({ where: { approverId: tech.id, round: { isCurrent: true, change: { number: Number(arg), title: { startsWith: "E2E P349 " } } } }, select: { decision: true } });
    console.log(`P349 ${JSON.stringify({ decision: v?.decision ?? null })}`);
    return;
  }
  if (what === "signed") {
    const n = await db.stageApproval.count({ where: { stage: "development", release: { number: Number(arg), title: { startsWith: "E2E P349 " } } } });
    console.log(`P349 ${JSON.stringify({ signed: n > 0 })}`);
    return;
  }
  if (what === "off") {
    if (!arg) throw new Error("Usage: p349 off <tag>");
    const changes = await db.change.deleteMany({ where: { title: { startsWith: `E2E P349 ${arg} ` } } });
    const releases = await db.release.deleteMany({ where: { title: { startsWith: `E2E P349 ${arg} ` } } });
    console.log(`P349 ${JSON.stringify({ removed: changes.count + releases.count })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p349 make | vote N | signed N | off TAG");
  const tag = Date.now().toString(36);
  const workflow = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Normal change" } });
  const status = (module: "CHANGE" | "RELEASE", systemKey: string) => db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module, systemKey } } });
  const next = async (seq: "change_number_seq" | "release_number_seq") => Number((await db.$queryRawUnsafe<{ nextval: bigint }[]>(`SELECT nextval('${seq}')`))[0].nextval);
  const voting = await db.change.create({
    data: { number: await next("change_number_seq"), title: `E2E P349 ${tag} core switch`, workflowId: workflow.id, stage: "cab", cabStatus: "PENDING", statusId: (await status("CHANGE", "cab.pending")).id, createdById: tech.id },
  });
  await db.cabRound.create({ data: { changeId: voting.id, round: 1, cabName: "E2E P349 CAB", rule: "ALL", votes: { create: [{ approverId: tech.id }] } } });
  // Another change whose approval level waits on the technician, a card that would come first if
  // the email's kind (changes) went first rather than the section holding the focused card.
  await db.change.create({
    data: {
      number: await next("change_number_seq"),
      title: `E2E P349 ${tag} other change`,
      workflowId: workflow.id,
      stage: "submission",
      statusId: (await status("CHANGE", "submission.default")).id,
      createdById: tech.id,
      approvalLevels: { create: { stage: "submission", position: 1, name: "Go-ahead", rule: "ANYONE", isActive: true, sentAt: new Date(), approvals: { create: { approverId: tech.id } } } },
    },
  });
  const release = await db.release.create({
    data: { number: await next("release_number_seq"), title: `E2E P349 ${tag} payroll release`, stage: "development", statusId: (await status("RELEASE", "development.default")).id, devHeadId: tech.id, createdById: tech.id },
  });
  console.log(`P349 ${JSON.stringify({ tag, change: voting.number, changeTitle: voting.title, release: release.number, releaseTitle: release.title })}`);
}

async function p348(what: string | undefined, arg: string | undefined) {
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  if (what === "read") {
    const a = await db.problemApproval.findFirst({ where: { approverId: tech.id, level: { problem: { number: Number(arg) } } }, select: { status: true } });
    console.log(`P348 ${JSON.stringify({ status: a?.status ?? null })}`);
    return;
  }
  if (what === "off") {
    const tag = (await db.problem.findUnique({ where: { number: Number(arg) }, select: { title: true } }))?.title.split(" ")[2];
    await db.problem.deleteMany({ where: { number: Number(arg), title: { startsWith: "E2E P348 " } } });
    // The release made alongside it, which My approvals lists before problems.
    if (tag) await db.release.deleteMany({ where: { title: `E2E P348 ${tag} release` } });
    console.log(`P348 ${JSON.stringify({ removed: Number(arg) })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p348 make | read N | off N");
  const tag = Date.now().toString(36);
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
  const p = await db.problem.create({ data: { number: Number(nextval), title: `E2E P348 ${tag} printer driver crashes`, approvalStatus: "PENDING" } });
  await db.problemApprovalLevel.create({
    data: { problemId: p.id, position: 1, name: "Lead review", rule: "ANYONE", isActive: true, sentAt: new Date(), approvals: { create: { approverId: tech.id } } },
  });
  // A release approval waiting on the same technician: without the email, My approvals lists it first.
  const releaseStatus = await db.stageStatus.findUniqueOrThrow({ where: { module_systemKey: { module: "RELEASE", systemKey: "submission.default" } } });
  const [{ nextval: rn }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('release_number_seq')`;
  await db.release.create({
    data: {
      number: Number(rn),
      title: `E2E P348 ${tag} release`,
      stage: "submission",
      statusId: releaseStatus.id,
      createdById: tech.id,
      approvalLevels: { create: { stage: "submission", position: 1, name: "Go-ahead", rule: "ANYONE", isActive: true, sentAt: new Date(), approvals: { create: { approverId: tech.id } } } },
    },
  });
  console.log(`P348 ${JSON.stringify({ number: p.number, title: p.title })}`);
}

async function p343(what: string | undefined, arg: string | undefined) {
  const [requester, colleague] = await Promise.all([db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } }), db.user.findUniqueOrThrow({ where: { email: E2E_OTHER_EMAIL } })]);
  if (what === "read") {
    const a = await db.approval.findFirst({ where: { approverId: colleague.id, stage: { request: { number: Number(arg) } } }, select: { status: true } });
    console.log(`P343 ${JSON.stringify({ status: a?.status ?? null })}`);
    return;
  }
  if (what === "off") {
    await db.approvalStage.deleteMany({ where: { request: { number: Number(arg) } } });
    await db.request.updateMany({ where: { number: Number(arg), subject: { startsWith: "E2E P343 " } }, data: { isDeleted: true } });
    console.log(`P343 ${JSON.stringify({ removed: Number(arg) })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p343 make | read N | off N");
  const status = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const r = await db.request.create({
    data: { number: Number(nextval), kind: "SERVICE_REQUEST", subject: `E2E P343 ${Date.now().toString(36)} new monitor`, requesterId: requester.id, createdById: requester.id, statusId: status.id, approvalStatus: "PENDING" },
  });
  await db.approvalStage.create({ data: { requestId: r.id, stage: 1, isActive: true, activatedAt: new Date(), approvals: { create: { approverId: colleague.id } } } });
  console.log(`P343 ${JSON.stringify({ number: r.number, subject: r.subject })}`);
}

/**
 * Phase 342's department view. "make": a department headed by the E2E requester, a printer assigned
 * to it and a projector lent to it (due in a week). "off <tag>": removes them, so the requester heads
 * nothing again. Each prints its JSON after "P342 ".
 */
async function p342(what: string | undefined, arg: string | undefined) {
  if (what === "off") {
    const prefix = `E2E P342 ${arg ?? "-"}`;
    await db.asset.deleteMany({ where: { name: { startsWith: prefix } } });
    await db.department.deleteMany({ where: { name: { startsWith: prefix } } });
    console.log(`P342 ${JSON.stringify({ removed: prefix })}`);
    return;
  }
  if (what !== "make") throw new Error("Usage: p342 make | off TAG");
  const requester = await db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } });
  const tag = Date.now().toString(36);
  const [product, inUse] = await Promise.all([db.product.findFirstOrThrow(), db.assetState.findFirstOrThrow({ where: { systemKey: "in_use" } })]);
  const dept = await db.department.create({ data: { name: `E2E P342 ${tag} Finance`, headId: requester.id } });
  const printer = await db.asset.create({ data: { name: `E2E P342 ${tag} Printer`, tag: `P342P-${tag}`, productId: product.id, stateId: inUse.id, departmentId: dept.id } });
  const projector = await db.asset.create({ data: { name: `E2E P342 ${tag} Projector`, tag: `P342J-${tag}`, productId: product.id, stateId: inUse.id } });
  await db.assetLoan.create({ data: { assetId: projector.id, departmentId: dept.id, dueAt: new Date(Date.now() + 7 * 864e5) } });
  console.log(`P342 ${JSON.stringify({ tag, department: dept.name, printer: printer.name, projector: projector.name })}`);
}

/**
 * Phase 362's catalog layouts. "make <tag>": a service category with a description holding one
 * template every requester may use (described, with a cost), and a second category holding a
 * template only a department the E2E requester is not in may use; all named with the tag.
 * "costs on" / "costs off": the portal's "show costs" setting (the setting is kept aside first).
 * "off": puts the setting back, removes the records and takes the E2E requester's catalog layout
 * away again. Each prints its JSON after "P362 ".
 */
async function p362(what: string | undefined, tag: string | undefined) {
  const SAVED = "e2e.p362.portal";
  const restore = async () => {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (!saved) return;
    const value = (saved.value as { value?: unknown }).value;
    if (value === undefined) await db.setting.deleteMany({ where: { key: "portal" } });
    else await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value: value as never }, update: { value: value as never } });
    await db.setting.delete({ where: { key: SAVED } });
  };
  if (what === "costs") {
    if (tag !== "on" && tag !== "off") throw new Error("Usage: p362 costs on | off");
    const row = await db.setting.findUnique({ where: { key: "portal" } });
    if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { value: (row?.value ?? undefined) as never } } });
    const value = { ...((row?.value as object | null) ?? {}), showCosts: tag === "on" };
    await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value }, update: { value } });
    console.log(`P362 ${JSON.stringify({ showCosts: tag === "on" })}`);
    return;
  }
  const prefix = "E2E P362 ";
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: prefix } } });
  await db.serviceCategory.deleteMany({ where: { name: { startsWith: prefix } } });
  await db.department.deleteMany({ where: { name: { startsWith: prefix } } });
  if (what === "off") {
    await restore();
    const requester = await db.user.findUnique({ where: { email: E2E_REQUESTER_EMAIL } });
    if (requester) {
      const rest = { ...(requester.listDensity && typeof requester.listDensity === "object" && !Array.isArray(requester.listDensity) ? (requester.listDensity as Record<string, unknown>) : {}) };
      delete rest.portalCatalog;
      await db.user.update({ where: { id: requester.id }, data: { listDensity: rest as object } });
    }
    console.log(`P362 ${JSON.stringify({ reset: true })}`);
    return;
  }
  if (what !== "make" || !tag || !/^[a-z0-9]{1,16}$/.test(tag)) throw new Error("Usage: p362 make <tag> | costs on | costs off | off");
  const dept = await db.department.create({ data: { name: `${prefix}Vault ${tag}` } });
  const [gadgets, secret] = await Promise.all([
    db.serviceCategory.create({ data: { name: `${prefix}Gadgets ${tag}`, icon: "laptop", description: `${prefix}things to hold ${tag}` } }),
    db.serviceCategory.create({ data: { name: `${prefix}Secret ${tag}`, icon: "key" } }),
  ]);
  const open = await db.requestTemplate.create({
    data: { name: `${prefix}Tablet ${tag}`, kind: "SERVICE_REQUEST", serviceCategoryId: gadgets.id, description: `${prefix}a small device ${tag}`, cost: 12.5, costNote: "per month" },
  });
  const hidden = await db.requestTemplate.create({
    data: { name: `${prefix}Hidden ${tag}`, kind: "SERVICE_REQUEST", serviceCategoryId: secret.id, description: `${prefix}not for everyone ${tag}`, visibility: { userGroupIds: [], siteIds: [], departmentIds: [dept.id] } },
  });
  console.log(`P362 ${JSON.stringify({ open: { id: open.id, name: open.name, description: open.description }, hidden: { id: hidden.id, name: hidden.name }, gadgets: { id: gadgets.id, name: gadgets.name, description: gadgets.description }, secret: { id: secret.id, name: secret.name } })}`);
}

/**
 * Phase 363's asset self-audit. "make <tag>": a site holding a laptop assigned to the E2E requester
 * and a dock assigned to the second requester, all named with the tag. "off <tag>": removes the
 * tag's audits (with their notices), assets and site. Each prints its JSON after "P363 ".
 */
async function p363(what: string | undefined, tag: string | undefined) {
  if (!tag || !/^[a-z0-9]{1,16}$/.test(tag) || (what !== "make" && what !== "off")) throw new Error("Usage: p363 make <tag> | off <tag>");
  const prefix = `E2E P363 ${tag} `;
  if (what === "off") {
    const audits = (await db.assetAudit.findMany({ where: { name: { startsWith: prefix } }, select: { id: true } })).map((a) => a.id);
    const assets = (await db.asset.findMany({ where: { name: { startsWith: prefix } }, select: { id: true } })).map((a) => a.id);
    await db.notification.deleteMany({ where: { entityType: "AssetAudit", entityId: { in: audits } } });
    await db.auditLog.deleteMany({ where: { OR: [{ entityType: "AssetAudit", entityId: { in: audits } }, { entityType: "Asset", entityId: { in: assets } }] } });
    await db.assetAudit.deleteMany({ where: { id: { in: audits } } });
    await db.asset.deleteMany({ where: { id: { in: assets } } });
    await db.site.deleteMany({ where: { name: { startsWith: prefix } } });
    console.log(`P363 ${JSON.stringify({ removed: prefix })}`);
    return;
  }
  const [requester, other, product, inUse] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL } }),
    db.user.findUniqueOrThrow({ where: { email: E2E_OTHER_EMAIL } }),
    db.product.findFirstOrThrow(),
    db.assetState.findFirstOrThrow({ where: { systemKey: "in_use" } }),
  ]);
  const site = await db.site.create({ data: { name: `${prefix}Branch` } });
  const asset = (name: string, code: string, userId: string) =>
    db.asset.create({ data: { name: `${prefix}${name}`, tag: `P363${code}-${tag}`, productId: product.id, stateId: inUse.id, siteId: site.id, userId, assignedAt: new Date() } });
  const [laptop, dock] = await Promise.all([asset("Laptop", "L", requester.id), asset("Dock", "D", other.id)]);
  console.log(
    `P363 ${JSON.stringify({ audit: `${prefix}audit`, site: site.name, requester: requester.name, laptop: { name: laptop.name, tag: laptop.tag }, dock: { name: dock.name, tag: dock.tag } })}`,
  );
}

/**
 * Phase 364's changes in the portal. "start A B": two requesters of the run alone (addresses A and
 * B, the password in E2E_TMP_PASSWORD), each named with their address's tag, and the portal's tabs
 * kept aside with Changes unticked. "revoke A": takes the Change requester role from A again.
 * "off": puts the portal's tabs back and removes the run's changes. Each prints its JSON after "P364 ".
 */
async function p364(what: string | undefined, a: string | undefined, b: string | undefined) {
  const SAVED = "e2e.p364.portal";
  if (what === "revoke") {
    if (!a?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
    const { count } = await db.userRole.deleteMany({ where: { user: { email: a }, role: { name: "Change requester" } } });
    console.log(`P364 ${JSON.stringify({ revoked: count })}`);
    return;
  }
  if (what === "off") {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (saved) {
      const value = (saved.value as { value?: unknown }).value;
      if (value === undefined) await db.setting.deleteMany({ where: { key: "portal" } });
      else await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value: value as never }, update: { value: value as never } });
      await db.setting.delete({ where: { key: SAVED } });
    }
    const ids = (await db.change.findMany({ where: { title: { startsWith: "E2E P364 " } }, select: { id: true } })).map((c) => c.id);
    await db.auditLog.deleteMany({ where: { entityType: "Change", entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: "Change", entityId: { in: ids } } });
    await db.notification.deleteMany({ where: { entityType: "Change", entityId: { in: ids } } });
    await db.change.deleteMany({ where: { id: { in: ids } } });
    console.log(`P364 ${JSON.stringify({ reset: true, changes: ids.length })}`);
    return;
  }
  if (what !== "start" || !a || !b) throw new Error("Usage: p364 start A B | revoke A | off");
  const people = [];
  for (const [email, who] of [[a, "Raiser"], [b, "Onlooker"]] as const) {
    await throwawayUser(email);
    const tag = email.split("@")[0].split("-").pop();
    people.push(await db.user.update({ where: { email }, data: { name: `E2E P364 ${who} ${tag}` }, select: { id: true, name: true } }));
  }
  const row = await db.setting.findUnique({ where: { key: "portal" } });
  if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { value: (row?.value ?? undefined) as never } } });
  const stored = (row?.value as { navTabs?: unknown } | null)?.navTabs;
  const navTabs = (Array.isArray(stored) ? stored : ["catalog", "requests", "assets", "solutions", "announcements", "reminders", "approvals"]).filter((t) => t !== "changes");
  const value = { ...((row?.value as object | null) ?? {}), navTabs };
  await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value }, update: { value } });
  console.log(`P364 ${JSON.stringify({ raiser: people[0], onlooker: people[1] })}`);
}

/**
 * Phase 371: the Helpdesk dashboard's links. "on RUN": a site "E2E P371 RUN" with three requests
 * (open and unassigned, due in half an hour, received two days ago; open with the E2E technician,
 * due in two and a half hours; resolved yesterday), and the administrator's own Time Filter on the
 * request list set to Last 24 hours (their choice kept aside). Prints the site after "P371 ".
 * "off": removes the run's requests and site and puts the Time Filter back.
 */
async function p371(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P371";
  const SAVED = "e2e.p371";
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true, listTimeFilter: true } });
  if (what === "off") {
    const reqs = await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
    await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
    await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
    const kept = await db.setting.findUnique({ where: { key: SAVED } });
    if (kept) await db.user.update({ where: { id: admin.id }, data: { listTimeFilter: (kept.value as { v: unknown }).v ?? Prisma.DbNull } });
    await db.setting.deleteMany({ where: { key: SAVED } });
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p371 on RUN | off");
  if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { v: admin.listTimeFilter } as never } });
  await db.user.update({ where: { id: admin.id }, data: { listTimeFilter: { requests: "last_24_hours" } } });
  const label = `${NAME} ${run}`;
  const site = await db.site.create({ data: { name: label } });
  const requester = await db.user.findFirstOrThrow({ where: { userType: "REQUESTER", isActive: true }, select: { id: true } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
  const now = Date.now();
  const day = 86_400_000;
  const rows = [
    { name: "soon", statusId: open.id, technicianId: null, createdAt: new Date(now - 2 * day), resolutionDueAt: new Date(now + 30 * 60_000), lastActivityAt: new Date(now - 10 * day) },
    { name: "later", statusId: open.id, technicianId: tech.id, createdAt: new Date(now - 3 * day), resolutionDueAt: new Date(now + 150 * 60_000), lastActivityAt: new Date(now - 10 * day) },
    { name: "done", statusId: resolved.id, technicianId: tech.id, createdAt: new Date(now - 5 * day), resolvedAt: new Date(now - day), resolutionDueAt: null, lastActivityAt: new Date(now - 10 * day) },
  ];
  for (const { name, ...r } of rows) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({ data: { ...r, number: Number(nextval), subject: `${label} ${name}`, requesterId: requester.id, siteId: site.id, priorityId: null, isOverdue: false } });
  }
  console.log(`P371 ${JSON.stringify({ site: site.id, name: label })}`);
}

/**
 * Phase 369: standard dashboard layouts. "on RUN": a technician group "E2E P369 RUN" with the E2E
 * technician in it (not the editor); the Helpdesk's standard layouts set before are kept aside.
 * Prints the group's id after "P369 ". "off": removes the run's group (its layouts go with it) and
 * the Helpdesk's layout for everyone, and puts back what was kept aside.
 */
async function p369(what: string | undefined, run: string | undefined) {
  const SAVED = "e2e.p369";
  if (what === "off") {
    await db.technicianGroup.deleteMany({ where: { name: { startsWith: "E2E P369" } } });
    await db.dashboardDefault.deleteMany({ where: { dashboard: "helpdesk", target: "everyone" } });
    const kept = await db.setting.findUnique({ where: { key: SAVED } });
    for (const r of (kept?.value as { target: string; roleId: string | null; groupId: string | null; rank: number; layout: unknown }[] | undefined) ?? [])
      await db.dashboardDefault.upsert({ where: { dashboard_target: { dashboard: "helpdesk", target: r.target } }, create: { ...r, dashboard: "helpdesk", layout: r.layout as never }, update: {} });
    await db.setting.deleteMany({ where: { key: SAVED } });
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p369 on RUN | off");
  const rows = await db.dashboardDefault.findMany({ where: { dashboard: "helpdesk" }, select: { target: true, roleId: true, groupId: true, rank: true, layout: true } });
  await db.setting.upsert({ where: { key: SAVED }, create: { key: SAVED, value: rows as never }, update: { value: rows as never } });
  await db.dashboardDefault.deleteMany({ where: { dashboard: "helpdesk" } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true } });
  const group = await db.technicianGroup.create({ data: { name: `E2E P369 ${run}`, members: { create: { userId: tech.id } } } });
  // The technician and the editor start from no layout of their own.
  await db.user.updateMany({ where: { email: { in: [E2E_TECH_EMAIL, E2E_EDITOR_EMAIL] } }, data: { dashboardLayout: Prisma.DbNull } });
  console.log(`P369 ${JSON.stringify({ group: group.id, name: group.name })}`);
}

/**
 * Phase 367: the Problems, Changes, Assets and Projects dashboards. "on RUN": a site and a technician
 * group named "E2E P367 RUN", in that site three open problems (two in the group, one of them
 * assigned to the E2E technician), a closed one and one in no group; two open changes in the group,
 * one waiting for the CAB; two assets and a pending project. Prints the site's and group's ids after
 * "P367 ". "off": removes everything named "E2E P367" and the E2E administrator's own Projects layout.
 */
async function p367(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P367";
  if (what === "off") {
    await db.problem.deleteMany({ where: { title: { startsWith: NAME } } });
    await db.change.deleteMany({ where: { title: { startsWith: NAME } } });
    await db.project.deleteMany({ where: { title: { startsWith: NAME } } });
    await db.asset.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.product.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.productType.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.technicianGroup.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
    const admin = await db.user.findUnique({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true, dashboardLayout: true } });
    const stored = admin?.dashboardLayout;
    if (admin && stored && typeof stored === "object" && !Array.isArray(stored) && "projects" in stored) {
      const rest = { ...(stored as Record<string, unknown>) };
      delete rest.projects;
      await db.user.update({ where: { id: admin.id }, data: { dashboardLayout: Object.keys(rest).length ? (rest as never) : Prisma.DbNull } });
    }
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p367 on RUN | off");
  const label = `${NAME} ${run}`;
  const site = await db.site.create({ data: { name: label } });
  const group = await db.technicianGroup.create({ data: { name: label } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true } });
  const top = (await db.problem.aggregate({ _max: { number: true } }))._max.number ?? 0;
  const problems = [
    { status: "OPEN", groupId: group.id },
    { status: "OPEN", groupId: group.id, technicianId: tech.id },
    { status: "CLOSED", groupId: group.id },
    { status: "OPEN", groupId: null },
  ] as const;
  for (const [i, p] of problems.entries()) await db.problem.create({ data: { ...p, siteId: site.id, number: top + 1 + i, title: `${label} problem ${i + 1}` } });
  const workflow = await db.changeWorkflow.findFirstOrThrow();
  const status = await db.stageStatus.findFirstOrThrow({ where: { module: "CHANGE" } });
  const topChange = (await db.change.aggregate({ _max: { number: true } }))._max.number ?? 0;
  for (const [i, cabStatus] of (["PENDING", "NOT_REQUESTED"] as const).entries())
    await db.change.create({ data: { workflowId: workflow.id, stage: status.stage, statusId: status.id, siteId: site.id, groupId: group.id, cabStatus, number: topChange + 1 + i, title: `${label} change ${i + 1}` } });
  const type = await db.productType.create({ data: { name: label, kind: "IT" } });
  const product = await db.product.create({ data: { name: label, productTypeId: type.id } });
  const state = await db.assetState.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  for (const i of [1, 2]) await db.asset.create({ data: { name: `${label} asset ${i}`, tag: `P367-${run}-${i}`, productId: product.id, stateId: state.id, siteId: site.id } });
  const pending = await db.projectStatus.findFirstOrThrow({ where: { statusType: "PENDING" } });
  const topProject = (await db.project.aggregate({ _max: { number: true } }))._max.number ?? 0;
  await db.project.create({ data: { number: topProject + 1, title: `${label} project`, statusId: pending.id, siteId: site.id } });
  console.log(`P367 ${JSON.stringify({ site: site.id, group: group.id, siteName: label })}`);
}

/**
 * Phase 432's malware scan. "off": scanning is off again (the stored setting removed, and what
 * System status remembers of it). "read RUN": what was written down about that run's files, and
 * which of them are attached to anything.
 */
async function p432(what: string | undefined, run: string | undefined) {
  if (what === "off") {
    await db.setting.deleteMany({ where: { key: "malwareScan" } });
    await db.monitorState.deleteMany({ where: { check: "malwareScan" } });
    return;
  }
  if (what !== "read" || !run || !/^[a-z0-9]{4,12}$/.test(run)) throw new Error("Usage: p432 off | read <run>");
  const prefix = `e2e-p432-${run}-`;
  const found = await db.auditLog.findMany({ where: { action: "malware.found", changes: { path: ["fileName"], string_starts_with: prefix } }, orderBy: { createdAt: "asc" } });
  const logged = await db.systemLog.count({ where: { subModule: "Malware scan", action: "Found", message: { contains: prefix } } });
  const told = await db.notification.count({ where: { entityType: "MalwareScan", body: { contains: prefix } } });
  const kept = await db.attachment.findMany({ where: { fileName: { startsWith: prefix } }, orderBy: { fileName: "asc" }, select: { fileName: true } });
  console.log(
    `P432 ${JSON.stringify({
      found: found.map((a) => [(a.changes as { fileName: string }).fileName, (a.changes as { signature: string }).signature, a.actorId !== null]),
      logged,
      told: told > 0,
      kept: kept.map((k) => k.fileName),
    })}`,
  );
}

/**
 * Phase 381's Setup > Data retention. "on": keeps the saved periods aside, starts from the defaults
 * and adds a System log entry from the year 2000 (so a shorter System log period has something to
 * delete). "off": puts the periods back and removes the entry. Nothing is ever purged here.
 */
async function p381(what: string | undefined) {
  const SAVED = "e2e.p381";
  const MESSAGE = "E2E P381 old entry";
  if (what === "on") {
    if (!(await db.setting.findUnique({ where: { key: SAVED } }))) {
      const row = await db.setting.findUnique({ where: { key: "retention" } });
      await db.setting.create({ data: { key: SAVED, value: { retention: (row?.value ?? null) as never } } });
    }
    await db.setting.deleteMany({ where: { key: "retention" } });
    await db.systemLog.deleteMany({ where: { message: MESSAGE } });
    await db.systemLog.create({ data: { message: MESSAGE, module: "Admin", createdAt: new Date("2000-01-01T00:00:00Z") } });
    return;
  }
  if (what !== "off") throw new Error("Usage: p381 on | off");
  await db.systemLog.deleteMany({ where: { message: MESSAGE } });
  const saved = await db.setting.findUnique({ where: { key: SAVED } });
  if (!saved) return;
  const value = (saved.value as { retention: unknown }).retention;
  if (value === null || value === undefined) await db.setting.deleteMany({ where: { key: "retention" } });
  else await db.setting.upsert({ where: { key: "retention" }, create: { key: "retention", value: value as never }, update: { value: value as never } });
  await db.setting.delete({ where: { key: SAVED } });
}

/**
 * Phase 377: the dashboard's drill-down pop-up. "on RUN": two open, unassigned requests of the E2E
 * requester with no group; prints their subjects and the E2E technician's id after "P377 ".
 * "who RUN": prints who holds each of the run's requests. "off RUN": removes them.
 */
async function p377(what: string | undefined, run: string | undefined) {
  const prefix = `E2E P377 ${run ?? "-"}`;
  if (what === "off") {
    const ids = (await db.request.findMany({ where: { subject: { startsWith: prefix } }, select: { id: true } })).map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
    await db.request.deleteMany({ where: { id: { in: ids } } });
    return;
  }
  if (what === "who") {
    const rows = await db.request.findMany({ where: { subject: { startsWith: prefix } }, select: { subject: true, technician: { select: { email: true } } } });
    console.log(`P377 ${JSON.stringify(Object.fromEntries(rows.map((r) => [r.subject, r.technician?.email ?? null])))}`);
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p377 on RUN | who RUN | off RUN");
  const [requester, tech, open] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { email: E2E_REQUESTER_EMAIL }, select: { id: true } }),
    db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true } }),
    db.status.findUniqueOrThrow({ where: { systemKey: "open" }, select: { id: true } }),
  ]);
  const raise = async (name: string) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const subject = `${prefix} ${name}`;
    await db.request.create({ data: { number: Number(nextval), subject, requesterId: requester.id, createdById: requester.id, statusId: open.id } });
    return subject;
  };
  const pick = await raise("Printer jams");
  const give = await raise("Mouse broken");
  console.log(`P377 ${JSON.stringify({ pick, give, tech: tech.id })}`);
}

/**
 * Phase 376: the portal dashboard's executive views. "make EMAIL": a throwaway requester (password
 * from E2E_TMP_PASSWORD) in a department of their own, allowed their department's requests and
 * their team's; two colleagues reporting to them (one in the department, one elsewhere), one more
 * colleague in the department; requests of each, and one of the requester's own. Turns the portal's
 * Dashboard tab on (the setting is kept aside first). Prints the run's tag and the subjects of each
 * view after "P376 ". "off TAG": puts the setting back and removes the run's people and requests.
 */
async function p376(what: string | undefined, arg: string | undefined) {
  const SAVED = "e2e.p376.portal";
  if (what === "off") {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (saved) {
      const value = (saved.value as { value?: unknown }).value;
      if (value === undefined) await db.setting.deleteMany({ where: { key: "portal" } });
      else await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value: value as never }, update: { value: value as never } });
      await db.setting.delete({ where: { key: SAVED } });
    }
    const prefix = `E2E P376 ${arg ?? "-"}`;
    await db.request.deleteMany({ where: { subject: { startsWith: prefix } } });
    await db.user.deleteMany({ where: { email: { startsWith: `e2e-p376-${arg ?? "-"}` } } });
    await db.department.deleteMany({ where: { name: { startsWith: prefix } } });
    return;
  }
  if (what !== "make") throw new Error("Usage: p376 make EMAIL | off TAG");
  await throwawayUser(arg);
  const tag = Date.now().toString(36);
  const prefix = `E2E P376 ${tag}`;
  const [dept, elsewhere] = [await db.department.create({ data: { name: `${prefix} Finance` } }), await db.department.create({ data: { name: `${prefix} Sales` } })];
  const person = await db.user.update({ where: { email: arg }, data: { departmentId: dept.id, requestViewScope: "department", seesReporteeRequests: true } });
  const colleague = (key: string, departmentId: string, reports: boolean) =>
    db.user.create({ data: { email: `e2e-p376-${tag}-${key}${E2E_DOMAIN}`, name: `E2E P376 ${key}`, userType: "REQUESTER", departmentId, reportingToId: reports ? person.id : null } });
  const [ann, bob, cy] = [await colleague("ann", dept.id, true), await colleague("bob", elsewhere.id, true), await colleague("cy", dept.id, false)];
  const status = async (systemKey: string) => (await db.status.findUniqueOrThrow({ where: { systemKey } })).id;
  const [open, closed] = [await status("open"), await status("closed")];
  const HOUR = 3_600_000;
  const raise = async (name: string, requesterId: string, departmentId: string, statusId: string) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const subject = `${prefix} ${name}`;
    const done = statusId === closed ? { resolvedAt: new Date(Date.now() - HOUR), closedAt: new Date(Date.now() - HOUR / 2) } : {};
    await db.request.create({ data: { number: Number(nextval), subject, requesterId, createdById: requesterId, departmentId, statusId, createdAt: new Date(Date.now() - 2 * HOUR), ...done } });
    return subject;
  };
  const subjects = {
    own: await raise("My own printer", person.id, dept.id, open),
    ann1: await raise("Ann's monitor", ann.id, dept.id, open),
    ann2: await raise("Ann's licence", ann.id, dept.id, closed),
    bob: await raise("Bob's phone", bob.id, elsewhere.id, open),
    cy: await raise("Cy's badge", cy.id, dept.id, open),
  };
  const row = await db.setting.findUnique({ where: { key: "portal" } });
  if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { value: (row?.value ?? undefined) as never } } });
  const stored = (row?.value as { navTabs?: unknown } | null)?.navTabs;
  const others = (Array.isArray(stored) ? stored : ["catalog", "requests", "assets", "solutions", "announcements", "reminders", "approvals"]).filter((t) => t !== "dashboard");
  const value = { ...((row?.value as object | null) ?? {}), navTabs: ["dashboard", ...others] };
  await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value }, update: { value } });
  console.log(`P376 ${JSON.stringify({ tag, subjects, department: [subjects.ann1, subjects.ann2, subjects.cy], team: [subjects.ann1, subjects.ann2, subjects.bob] })}`);
}

/** Phase 375: link, note and group widgets. "off" removes the phase's custom dashboards. */
/**
 * Phase 383: the Helpdesk key numbers. "on RUN": a site "E2E P383 RUN" with three requests: "now"
 * raised an hour ago and resolved within target half an hour later; "late" raised two days ago,
 * open, unassigned and past its target; "before" raised nine days ago and resolved a day later
 * within target (the 7 days before). Prints { site, name } after "P383 ". "off": removes them.
 */
async function p383(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P383";
  if (what === "off") {
    const reqs = await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
    await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
    await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p383 on RUN | off");
  const label = `${NAME} ${run}`;
  const site = await db.site.create({ data: { name: label } });
  const requester = await db.user.findFirstOrThrow({ where: { userType: "REQUESTER", isActive: true }, select: { id: true } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
  const now = Date.now();
  const hour = 3_600_000;
  const rows = [
    { name: "now", statusId: resolved.id, technicianId: tech.id, createdAt: new Date(now - hour), resolvedAt: new Date(now - hour / 2), resolutionDueAt: new Date(now + 2 * hour), isOverdue: false },
    { name: "late", statusId: open.id, technicianId: null, createdAt: new Date(now - 48 * hour), resolvedAt: null, resolutionDueAt: new Date(now - 24 * hour), isOverdue: true },
    { name: "before", statusId: resolved.id, technicianId: tech.id, createdAt: new Date(now - 9 * 24 * hour), resolvedAt: new Date(now - 8 * 24 * hour), resolutionDueAt: new Date(now - 7 * 24 * hour), isOverdue: false },
  ];
  for (const { name, ...r } of rows) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({ data: { ...r, number: Number(nextval), subject: `${label} ${name}`, requesterId: requester.id, siteId: site.id, priorityId: null, lastActivityAt: r.createdAt } });
  }
  console.log(`P383 ${JSON.stringify({ site: site.id, name: label })}`);
}

/**
 * Phase 387: "What stands out" and the alert levels. "on RUN": keeps the saved alert levels
 * aside (and clears them), then a site of its own with four open, unassigned requests raised two
 * days ago and past their target ("o1" to "o4"); prints the site and the run's name. "off" removes
 * the requests and puts the alert levels back as they were.
 */
async function p387(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P387";
  const SAVED = "e2e.p387";
  if (what === "off") {
    const reqs = await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
    await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
    await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (!saved) return;
    const value = (saved.value as { levels: unknown }).levels;
    if (value === null || value === undefined) await db.setting.deleteMany({ where: { key: "dashboardAlerts" } });
    else await db.setting.upsert({ where: { key: "dashboardAlerts" }, create: { key: "dashboardAlerts", value: value as never }, update: { value: value as never } });
    await db.setting.delete({ where: { key: SAVED } });
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p387 on RUN | off");
  if (!(await db.setting.findUnique({ where: { key: SAVED } }))) {
    const row = await db.setting.findUnique({ where: { key: "dashboardAlerts" } });
    await db.setting.create({ data: { key: SAVED, value: { levels: (row?.value ?? null) as never } } });
  }
  await db.setting.deleteMany({ where: { key: "dashboardAlerts" } });
  const label = `${NAME} ${run}`;
  const site = await db.site.create({ data: { name: label } });
  const requester = await db.user.findFirstOrThrow({ where: { userType: "REQUESTER", isActive: true }, select: { id: true } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const now = Date.now();
  const day = 86_400_000;
  for (const name of ["o1", "o2", "o3", "o4"]) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const createdAt = new Date(now - 2 * day);
    await db.request.create({ data: { statusId: open.id, number: Number(nextval), subject: `${label} ${name}`, requesterId: requester.id, siteId: site.id, priorityId: null, technicianId: null, createdAt, lastActivityAt: createdAt, resolutionDueAt: new Date(now - day), isOverdue: true } });
  }
  console.log(`P387 ${JSON.stringify({ site: site.id, name: label })}`);
}

/**
 * Phase 386: cross-filtering and live updates. "on RUN": a site of its own with three open
 * requests raised today: two of High priority with the E2E technician ("h1", "h2"), one of Low
 * priority unassigned ("l1"); prints the site, the run's name and the technician's name.
 * "add RUN" adds one more of High priority with the technician ("h3"). "off" removes them.
 */
async function p386(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P386";
  if (what === "off") {
    const reqs = await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
    await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
    await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
    return;
  }
  if ((what !== "on" && what !== "add") || !run) throw new Error("Usage: p386 on|add RUN | off");
  const label = `${NAME} ${run}`;
  const site = what === "on" ? await db.site.create({ data: { name: label } }) : await db.site.findFirstOrThrow({ where: { name: label } });
  const requester = await db.user.findFirstOrThrow({ where: { userType: "REQUESTER", isActive: true }, select: { id: true } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true, name: true } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const high = await db.priority.findFirstOrThrow({ where: { name: "High" } });
  const low = await db.priority.findFirstOrThrow({ where: { name: "Low" } });
  const now = Date.now();
  const rows =
    what === "on"
      ? [
          { name: "h1", priorityId: high.id, technicianId: tech.id },
          { name: "h2", priorityId: high.id, technicianId: tech.id },
          { name: "l1", priorityId: low.id, technicianId: null },
        ]
      : [{ name: "h3", priorityId: high.id, technicianId: tech.id }];
  for (const { name, ...r } of rows) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const createdAt = new Date(now - 60_000);
    await db.request.create({ data: { ...r, statusId: open.id, number: Number(nextval), subject: `${label} ${name}`, requesterId: requester.id, siteId: site.id, createdAt, lastActivityAt: createdAt, resolutionDueAt: new Date(now + 86_400_000) } });
  }
  console.log(`P386 ${JSON.stringify({ site: site.id, name: label, tech: tech.name })}`);
}

/**
 * Phase 385: the dashboard's period. "on RUN": a site of its own with three requests: open and
 * raised 2 hours ago ("now"), raised 10 days ago and resolved 9 days ago ("ten"), open and raised
 * 40 days ago ("forty"); prints the site, the run's name and the days 12 and 8 days ago in the
 * desk's time zone (a custom period around "ten"). "off" removes them.
 */
async function p385(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P385";
  if (what === "off") {
    const reqs = await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
    await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
    await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p385 on RUN | off");
  const label = `${NAME} ${run}`;
  const site = await db.site.create({ data: { name: label } });
  const requester = await db.user.findFirstOrThrow({ where: { userType: "REQUESTER", isActive: true }, select: { id: true } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
  const now = Date.now();
  const hour = 3_600_000;
  const day = 24 * hour;
  const rows = [
    { name: "now", statusId: open.id, createdAt: new Date(now - 2 * hour), resolvedAt: null, resolutionDueAt: new Date(now + day), isOverdue: false },
    { name: "ten", statusId: resolved.id, createdAt: new Date(now - 10 * day), resolvedAt: new Date(now - 9 * day), resolutionDueAt: new Date(now - 8 * day), isOverdue: false },
    { name: "forty", statusId: open.id, createdAt: new Date(now - 40 * day), resolvedAt: null, resolutionDueAt: new Date(now + day), isOverdue: false },
  ];
  for (const { name, ...r } of rows) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({ data: { ...r, number: Number(nextval), subject: `${label} ${name}`, requesterId: requester.id, siteId: site.id, priorityId: null, lastActivityAt: r.createdAt } });
  }
  const zone = process.env.APP_TIME_ZONE || process.env.TZ || "Asia/Kolkata";
  const dayOf = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  console.log(`P385 ${JSON.stringify({ site: site.id, name: label, start: dayOf(now - 12 * day), end: dayOf(now - 8 * day) })}`);
}

/**
 * Phase 384: the Helpdesk analytics. "on RUN": a site of its own with four open requests, three
 * the E2E technician's (raised today and overdue, 4 days ago, 20 days ago) and one the E2E
 * administrator's (40 days ago); prints the site, the run's name and the technician's name.
 * "off" removes them.
 */
async function p384(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P384";
  if (what === "off") {
    const reqs = await db.request.findMany({ where: { subject: { startsWith: NAME } }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
    await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
    await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p384 on RUN | off");
  const label = `${NAME} ${run}`;
  const site = await db.site.create({ data: { name: label } });
  const requester = await db.user.findFirstOrThrow({ where: { userType: "REQUESTER", isActive: true }, select: { id: true } });
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true, name: true } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } });
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  const now = Date.now();
  const hour = 3_600_000;
  const day = 24 * hour;
  // "Today" is raised an hour ago, or since midnight when the day is younger than that.
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: process.env.APP_TIME_ZONE || process.env.TZ || "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const part = (type: string) => Number(clock.find((p) => p.type === type)?.value ?? 0);
  const sinceMidnight = (part("hour") * 60 + part("minute")) * 60_000 + part("second") * 1000;
  const ago = Math.min(hour, Math.floor(sinceMidnight / 2));
  const rows = [
    { name: "today", technicianId: tech.id, createdAt: new Date(now - ago), resolutionDueAt: new Date(now - Math.floor(ago / 2)), isOverdue: true },
    { name: "four", technicianId: tech.id, createdAt: new Date(now - 4 * day), resolutionDueAt: new Date(now + day), isOverdue: false },
    { name: "twenty", technicianId: tech.id, createdAt: new Date(now - 20 * day), resolutionDueAt: new Date(now + day), isOverdue: false },
    { name: "forty", technicianId: admin.id, createdAt: new Date(now - 40 * day), resolutionDueAt: new Date(now + day), isOverdue: false },
  ];
  for (const { name, ...r } of rows) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({ data: { ...r, statusId: open.id, number: Number(nextval), subject: `${label} ${name}`, requesterId: requester.id, siteId: site.id, priorityId: null, lastActivityAt: r.createdAt } });
  }
  console.log(`P384 ${JSON.stringify({ site: site.id, name: label, tech: tech.name })}`);
}

/**
 * Phase 380: saved reports on custom dashboards. "on RUN": a private saved report of the E2E
 * administrator's (requests by priority, all time); prints its id and name. "share RUN" shares it.
 * "off" removes the phase's reports and custom dashboards.
 */
async function p380(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P380";
  if (what === "off") {
    await db.dashboard.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.report.deleteMany({ where: { name: { startsWith: NAME } } });
    return;
  }
  if (!run) throw new Error("Usage: p380 on|share RUN | off");
  const name = `${NAME} ${run} report`;
  if (what === "share") {
    await db.report.updateMany({ where: { name }, data: { isShared: true } });
    return;
  }
  if (what !== "on") throw new Error("Usage: p380 on|share RUN | off");
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } });
  const report = await db.report.create({ data: { name, ownerId: admin.id, config: { dataset: "requests", type: "summary", groupBy: "priority", measure: "count", period: "all" } } });
  console.log(`P380 ${JSON.stringify({ report: report.id, name })}`);
}

/**
 * Phase 379: "off" takes every star and pin off the E2E administrator and technician, and removes
 * the custom dashboards named after the phase.
 */
async function p379(what: string | undefined) {
  if (what !== "off") throw new Error("Usage: p379 off");
  await db.user.updateMany({ where: { email: { in: [E2E_ADMIN_EMAIL, E2E_TECH_EMAIL] } }, data: { dashboardMarks: Prisma.DbNull } });
  await db.dashboard.deleteMany({ where: { name: { startsWith: "E2E P379" } } });
}

/** Phase 378: "off" removes the custom dashboards named after the phase (copies included). */
/**
 * Phase 389: the drill-down pop-up for problems. "on RUN": a site of the run's own with two open,
 * unassigned problems; prints the site's id, both titles and the E2E technician's id after "P389 ".
 * "who RUN": each problem's technician's email. "off RUN": removes the problems and the site.
 */
async function p389(what: string | undefined, run: string | undefined) {
  const prefix = `E2E P389 ${run ?? "-"}`;
  if (what === "off") {
    const ids = (await db.problem.findMany({ where: { title: { startsWith: prefix } }, select: { id: true } })).map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: "Problem", entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: "Problem", entityId: { in: ids } } });
    await db.problem.deleteMany({ where: { id: { in: ids } } });
    await db.site.deleteMany({ where: { name: prefix } });
    return;
  }
  if (what === "who") {
    const rows = await db.problem.findMany({ where: { title: { startsWith: prefix } }, select: { title: true, technician: { select: { email: true } } } });
    console.log(`P389 ${JSON.stringify(Object.fromEntries(rows.map((r) => [r.title, r.technician?.email ?? null])))}`);
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p389 on RUN | who RUN | off RUN");
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true } });
  const site = await db.site.create({ data: { name: prefix } });
  const raise = async (name: string) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('problem_number_seq')`;
    const title = `${prefix} ${name}`;
    await db.problem.create({ data: { number: Number(nextval), title, status: "OPEN", siteId: site.id } });
    return title;
  };
  const pick = await raise("Mail server crashes");
  const give = await raise("Backups fail");
  console.log(`P389 ${JSON.stringify({ site: site.id, pick, give, tech: tech.id })}`);
}

async function p388(what: string | undefined) {
  if (what !== "off") throw new Error("Usage: p388 off");
  await db.dashboard.deleteMany({ where: { name: { startsWith: "E2E P388" } } });
}

async function p390(what: string | undefined) {
  if (what !== "off") throw new Error("Usage: p390 off");
  await db.dashboard.deleteMany({ where: { name: { startsWith: "E2E P390" } } });
}

/**
 * Phase 404: the Standard change request workflow. "on": a change type and a CAB of the test's own
 * (the E2E technician decides both as the line manager and as the CAB), and prints whether the
 * workflow is there already, in which case the type is given it. "plan NUMBER": fills in what the
 * workflow asks for before "Submitted for Review". "off [installed]": removes the test's changes,
 * type and CAB and, when the spec added the workflow itself, the workflow with the statuses it brought.
 */
async function p404(what: string | undefined, arg: string | undefined) {
  const NAME = "E2E P404";
  if (what === "plan") {
    const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
    const cab = await db.cab.findFirstOrThrow({ where: { name: `${NAME} board` } });
    await db.change.update({
      where: { number: Number(arg) },
      data: { description: "Replace the core switch", rolloutPlan: "Swap at night", backoutPlan: "Put the old switch back", scheduledStart: new Date("2031-03-04T22:00:00Z"), scheduledEnd: new Date("2031-03-05T02:00:00Z"), lineManagerId: tech.id, cabId: cab.id },
    });
    return;
  }
  if (what !== "on" && what !== "off") throw new Error("Usage: p404 on | plan NUMBER | off [installed]");
  const changes = (await db.change.findMany({ where: { title: { startsWith: NAME } }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { entityType: "Change", entityId: { in: changes } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Change", entityId: { in: changes } } });
  await db.change.deleteMany({ where: { id: { in: changes } } });
  await db.changeType.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.cab.deleteMany({ where: { name: { startsWith: NAME } } });
  const wf = await db.changeWorkflow.findUnique({ where: { name: "Standard change request" } });
  if (what === "off") {
    if (arg !== "installed" || !wf || (await db.change.count({ where: { workflowId: wf.id } }))) return;
    await db.changeWorkflow.delete({ where: { id: wf.id } });
    const listed = (wf.flow as { statusIds?: string[] } | null)?.statusIds ?? [];
    await db.stageStatus.deleteMany({ where: { id: { in: listed }, listedOnly: true, changes: { none: {} } } });
    return;
  }
  const tech = await db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL } });
  await db.cab.create({ data: { name: `${NAME} board`, members: { create: [{ userId: tech.id }] } } });
  await db.changeType.create({ data: { name: `${NAME} Standard`, sortOrder: 9999, workflowId: wf?.id ?? null } });
  console.log(`P404 ${JSON.stringify({ present: Boolean(wf) })}`);
}

async function p391(what: string | undefined) {
  if (what !== "off") throw new Error("Usage: p391 off");
  await db.dashboard.deleteMany({ where: { name: { startsWith: "E2E P391" } } });
}

async function p378(what: string | undefined) {
  if (what !== "off") throw new Error("Usage: p378 off");
  await db.dashboard.deleteMany({ where: { name: { startsWith: "E2E P378" } } });
}

async function p375(what: string | undefined) {
  if (what !== "off") throw new Error("Usage: p375 off");
  await db.dashboard.deleteMany({ where: { name: { startsWith: "E2E P375" } } });
}

/**
 * Phase 374: custom dashboards. "on RUN": a technician group with the E2E technician in it; prints
 * its id and name and the administrator's name. "off" removes the group and every custom dashboard
 * named after the phase (copies included).
 */
async function p374(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P374";
  if (what === "off") {
    await db.dashboard.deleteMany({ where: { OR: [{ name: { startsWith: NAME } }, { name: { startsWith: `Copy of ${NAME}` } }] } });
    await db.technicianGroup.deleteMany({ where: { name: { startsWith: NAME } } });
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p374 on RUN | off");
  const label = `${NAME} ${run}`;
  const [tech, admin] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { email: E2E_TECH_EMAIL }, select: { id: true } }),
    db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { name: true } }),
  ]);
  const group = await db.technicianGroup.create({ data: { name: label, members: { create: { userId: tech.id } } } });
  console.log(`P374 ${JSON.stringify({ group: group.id, groupName: label, adminName: admin.name })}`);
}

/**
 * Phase 373: the Releases, Purchases, Contracts, CMDB and Software dashboards. "on RUN": a site and a
 * group, with two releases (one open, one completed), two purchase orders (one waiting for approval,
 * one ordered), a contract at the site ending in 5 days, a CI at the site, and a software title in a
 * new category with a licence expiring in 10 days. "off" removes them.
 */
async function p373(what: string | undefined, run: string | undefined) {
  const NAME = "E2E P373";
  if (what === "off") {
    await db.release.deleteMany({ where: { title: { startsWith: NAME } } });
    await db.purchaseOrder.deleteMany({ where: { title: { startsWith: NAME } } });
    await db.contract.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.ci.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.softwareLicense.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.software.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.softwareCategory.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.ciType.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.technicianGroup.deleteMany({ where: { name: { startsWith: NAME } } });
    await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
    return;
  }
  if (what !== "on" || !run) throw new Error("Usage: p373 on RUN | off");
  const label = `${NAME} ${run}`;
  const day = 86_400_000;
  const site = await db.site.create({ data: { name: label } });
  const group = await db.technicianGroup.create({ data: { name: label } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true } });
  const planning = await db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", stage: "planning" } });
  const completed = await db.stageStatus.findFirstOrThrow({ where: { module: "RELEASE", stage: "closure", name: "Completed" } });
  const topRelease = (await db.release.aggregate({ _max: { number: true } }))._max.number ?? 0;
  await db.release.create({ data: { number: topRelease + 1, title: `${label} release 1`, stage: "planning", statusId: planning.id, siteId: site.id, groupId: group.id } });
  await db.release.create({ data: { number: topRelease + 2, title: `${label} release 2`, stage: "closure", statusId: completed.id, siteId: site.id, groupId: group.id, completedAt: new Date() } });
  const topPo = (await db.purchaseOrder.aggregate({ _max: { number: true } }))._max.number ?? 0;
  await db.purchaseOrder.create({ data: { number: topPo + 1, title: `${label} order 1`, requestedById: admin.id, status: "PENDING_APPROVAL", siteId: site.id } });
  await db.purchaseOrder.create({ data: { number: topPo + 2, title: `${label} order 2`, requestedById: admin.id, status: "ORDERED", siteId: site.id } });
  const topContract = (await db.contract.aggregate({ _max: { number: true } }))._max.number ?? 0;
  await db.contract.create({ data: { number: topContract + 1, name: `${label} contract`, startDate: new Date(Date.now() - 100 * day), endDate: new Date(Date.now() + 5 * day), sites: { create: { siteId: site.id } } } });
  const ciType = await db.ciType.create({ data: { name: label } });
  await db.ci.create({ data: { name: `${label} server`, ciTypeId: ciType.id, siteId: site.id } });
  const category = await db.softwareCategory.create({ data: { name: label } });
  const software = await db.software.create({ data: { name: `${label} editor`, categoryId: category.id } });
  await db.softwareLicense.create({ data: { softwareId: software.id, name: `${label} licence`, seats: 5, expiresAt: new Date(Date.now() + 10 * day) } });
  console.log(`P373 ${JSON.stringify({ site: site.id, group: group.id, siteName: label })}`);
}

/**
 * Phase 366: Setup > Backups. "on": keeps the backup settings and the timer's check-in aside and
 * starts from the defaults. "timer": the server's backup timer checks in now. "finish DONE|FAILED":
 * the timer finishes the oldest backup waiting (a made-up name, or a reason). "off": removes the
 * backups asked for since "on" and puts the settings back.
 */
async function p366(what: string | undefined, arg: string | undefined) {
  const SAVED = "e2e.p366";
  const saved = await db.setting.findUnique({ where: { key: SAVED } });
  const kept = (saved?.value ?? null) as { since: string; backups?: unknown; backupTimer?: unknown } | null;
  if (what === "on") {
    if (!kept) {
      const [b, t] = await Promise.all([db.setting.findUnique({ where: { key: "backups" } }), db.setting.findUnique({ where: { key: "backupTimer" } })]);
      await db.setting.create({ data: { key: SAVED, value: { since: new Date().toISOString(), backups: (b?.value ?? undefined) as never, backupTimer: (t?.value ?? undefined) as never } } });
    }
    await db.setting.deleteMany({ where: { key: { in: ["backups", "backupTimer"] } } });
    return;
  }
  if (what === "timer") {
    const value = { lastSeenAt: new Date().toISOString() };
    await db.setting.upsert({ where: { key: "backupTimer" }, create: { key: "backupTimer", value }, update: { value } });
    return;
  }
  if (what === "finish") {
    const job = await db.backupJob.findFirst({ where: { status: { in: ["PENDING", "RUNNING"] } }, orderBy: { requestedAt: "asc" } });
    if (!job) throw new Error("p366 finish: no backup is waiting");
    const now = new Date();
    await db.backupJob.update({
      where: { id: job.id },
      data: arg === "FAILED" ? { status: "FAILED", startedAt: now, finishedAt: now, error: "E2E: the backup folder is full." } : { status: "DONE", startedAt: now, finishedAt: now, runName: `E2E-${now.getTime()}` },
    });
    return;
  }
  if (what !== "off") throw new Error("Usage: p366 on | timer | finish DONE|FAILED | off");
  if (!kept) return;
  await db.backupJob.deleteMany({ where: { requestedAt: { gte: new Date(kept.since) } } });
  for (const key of ["backups", "backupTimer"] as const) {
    const value = kept[key];
    if (value === undefined || value === null) await db.setting.deleteMany({ where: { key } });
    else await db.setting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
  }
  await db.setting.delete({ where: { key: SAVED } });
}

/**
 * Phase 365's projects in the portal. "start A B": two requesters of the run alone (addresses A and
 * B, the password in E2E_TMP_PASSWORD), each named with their address's tag; a project of the E2E
 * administrator's with a milestone, a task of A's in it and a task of the manager's, a comment and
 * an estimated cost; and the portal's tabs kept aside with Projects unticked. A is no member yet:
 * the test adds them in the Members tab. "bench A": puts A on the bench of the run's projects.
 * "off": puts the portal's tabs back and removes the run's projects. Each prints its JSON after "P365 ".
 */
async function p365(what: string | undefined, a: string | undefined, b: string | undefined) {
  const SAVED = "e2e.p365.portal";
  if (what === "bench") {
    if (!a?.endsWith(E2E_DOMAIN)) throw new Error("Only addresses of the run's own domain.");
    const { count } = await db.projectMember.updateMany({ where: { user: { email: a }, project: { title: { startsWith: "E2E P365 " } } }, data: { isActive: false } });
    console.log(`P365 ${JSON.stringify({ benched: count })}`);
    return;
  }
  if (what === "off") {
    const saved = await db.setting.findUnique({ where: { key: SAVED } });
    if (saved) {
      const value = (saved.value as { value?: unknown }).value;
      if (value === undefined) await db.setting.deleteMany({ where: { key: "portal" } });
      else await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value: value as never }, update: { value: value as never } });
      await db.setting.delete({ where: { key: SAVED } });
    }
    const found = await db.project.findMany({ where: { title: { startsWith: "E2E P365 " } }, select: { id: true, milestones: { select: { id: true } }, tasks: { select: { id: true } } } });
    const ids = found.flatMap((p) => [p.id, ...p.milestones.map((m) => m.id), ...p.tasks.map((t) => t.id)]);
    await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
    await db.notification.deleteMany({ where: { entityId: { in: ids } } });
    await db.project.deleteMany({ where: { id: { in: found.map((p) => p.id) } } });
    console.log(`P365 ${JSON.stringify({ reset: true, projects: found.length })}`);
    return;
  }
  if (what !== "start" || !a || !b) throw new Error("Usage: p365 start A B | bench A | off");
  const people = [];
  for (const [email, who] of [[a, "Member"], [b, "Onlooker"]] as const) {
    await throwawayUser(email);
    const tag = email.split("@")[0].split("-").pop();
    people.push(await db.user.update({ where: { email }, data: { name: `E2E P365 ${who} ${tag}` }, select: { id: true, name: true } }));
  }
  const tag = a.split("@")[0].split("-").pop();
  const row = await db.setting.findUnique({ where: { key: "portal" } });
  if (!(await db.setting.findUnique({ where: { key: SAVED } }))) await db.setting.create({ data: { key: SAVED, value: { value: (row?.value ?? undefined) as never } } });
  const stored = (row?.value as { navTabs?: unknown } | null)?.navTabs;
  const navTabs = (Array.isArray(stored) ? stored : ["catalog", "requests", "assets", "solutions", "announcements", "reminders", "approvals"]).filter((t) => t !== "projects");
  const value = { ...((row?.value as object | null) ?? {}), navTabs };
  await db.setting.upsert({ where: { key: "portal" }, create: { key: "portal", value }, update: { value } });

  const admin = await db.user.findUniqueOrThrow({ where: { email: E2E_ADMIN_EMAIL }, select: { id: true, name: true } });
  const status = await db.projectStatus.findFirstOrThrow({ where: { isActive: true, statusType: "PENDING" }, orderBy: { sortOrder: "asc" } });
  const manager = await db.projectRole.findUniqueOrThrow({ where: { systemKey: "manager" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('project_number_seq')`;
  const day = (s: string) => new Date(`${s}T00:00:00Z`);
  const names = { title: `E2E P365 ${tag} Office move`, milestone: `E2E P365 ${tag} Pack`, mine: `E2E P365 ${tag} Label the boxes`, theirs: `E2E P365 ${tag} Hire a van`, comment: `E2E P365 ${tag} a comment for the team only` };
  const project = await db.project.create({
    data: {
      number: Number(nextval),
      title: names.title,
      description: `E2E P365 ${tag}: everyone moves to the fourth floor.`,
      code: `OM-${tag}`.slice(0, 60),
      ownerId: admin.id,
      statusId: status.id,
      startDate: day("2031-02-03"),
      endDate: day("2031-06-30"),
      estimatedCost: 98765,
      createdById: admin.id,
      members: { create: { userId: admin.id, roleId: manager.id } },
      comments: { create: { authorId: admin.id, body: names.comment } },
    },
  });
  const milestone = await db.projectMilestone.create({ data: { projectId: project.id, title: names.milestone, statusId: status.id, dueDate: day("2031-03-01"), sortOrder: 0, createdById: admin.id } });
  await db.projectTask.create({ data: { projectId: project.id, milestoneId: milestone.id, title: names.mine, ownerId: people[0].id, dueDate: day("2031-02-20"), sortOrder: 0, createdById: admin.id } });
  await db.projectTask.create({ data: { projectId: project.id, title: names.theirs, ownerId: admin.id, startDate: day("2031-05-02"), sortOrder: 1, createdById: admin.id } });
  console.log(`P365 ${JSON.stringify({ member: people[0], onlooker: people[1], manager: admin.name, status: status.name, project: { id: project.id, number: project.number, code: project.code }, ...names })}`);
}

/**
 * Phase 396: "watch-save" keeps the alert channel, the watched dates and the kept errors aside and
 * starts with none; "watch-restore" puts them back.
 */
async function watchKept(step: string) {
  const SAVED = "e2e.p396.kept";
  const KEYS = ["alertChannel", "watchDates"];
  const saved = await db.setting.findUnique({ where: { key: SAVED } });
  // A run that broke off left the real ones aside: they stay the ones to put back.
  if (step === "watch-save" && !saved) {
    const settings = await db.setting.findMany({ where: { key: { in: KEYS } }, select: { key: true, value: true } });
    const errors = await db.appError.findMany();
    await db.setting.create({ data: { key: SAVED, value: JSON.parse(JSON.stringify({ settings, errors })) as never } });
  }
  if (step === "watch-restore" && !saved) return;
  await db.setting.deleteMany({ where: { key: { in: KEYS } } });
  await db.appError.deleteMany({});
  if (step !== "watch-restore" || !saved) return;
  const kept = saved.value as unknown as { settings: { key: string; value: unknown }[]; errors: Prisma.AppErrorCreateManyInput[] };
  for (const s of kept.settings) await db.setting.create({ data: { key: s.key, value: s.value as never } });
  if (kept.errors.length) await db.appError.createMany({ data: kept.errors });
  await db.setting.delete({ where: { key: SAVED } });
}

/** Phase 396: one kept error with this text. */
async function appError(message: string | undefined) {
  const now = new Date();
  await db.appError.create({
    data: { fingerprint: `e2e-${randomBytes(8).toString("hex")}`, source: "web", kind: "render", place: "/e2e/place", name: "Error", message: message ?? "E2E error", hourStart: now, firstAt: now, lastAt: now },
  });
}

const task = process.argv[2];(task === "setup"
  ? setup()
  : task === "user"
    ? throwawayUser(process.argv[3])
  : task === "watch-save" || task === "watch-restore"
    ? watchKept(task)
  : task === "app-error"
    ? appError(process.argv[3])
  : task === "sec27"
    ? sec27(process.argv[3])
    : task === "backup"
      ? backupRun(process.argv[3], process.argv[4])
      : task === "backups-clear"
        ? clearBackupRuns()
        : task === "load-copy"
          ? loadCopy(process.argv[3], process.argv[4])
          : task === "drill"
            ? restoreDrill(process.argv[3], process.argv[4], process.argv[5])
            : task === "drills-clear"
              ? db.restoreDrill.deleteMany({ where: { backupName: { startsWith: "E2E-" } } }).then(() => undefined)
              : task === "days-ago"
                ? daysAgo(process.argv[3], process.argv[4], process.argv[5])
                : task === "history-days-ago"
                  ? historyDaysAgo(process.argv[3], process.argv[4], process.argv[5])
                  : task === "po-lines"
                    ? purchaseLines(process.argv[3], process.argv[4], process.argv.slice(5).join(" ") || undefined)
                    : task === "involved"
                      ? involvedSetup(process.argv[3])
                      : task === "memberships"
                        ? membershipSetup(process.argv[3])
                        : task === "members-of"
                          ? membershipRead(process.argv[3])
                          : task === "matrix"
                            ? matrixSetup()
                            : task === "matrix-read"
                              ? matrixRead()
                              : task === "matrix-clear"
                                ? matrixClear()
                                : task === "answers"
                                  ? answersSetup()
                                  : task === "inactive"
                                    ? inactiveSetup(process.argv[3])
                                    : task === "inactive-read"
                                      ? inactiveRead()
                                      : task === "kept-choices"
                                        ? keptChoices(process.argv[3], process.argv[4])
                                        : task === "removed-choice"
                                          ? removedChoice(process.argv[3])
                                          : task === "template-kept"
                                            ? templateKept(process.argv[3], process.argv[4])
                                            : task === "template-fields"
                                              ? templateFields(process.argv[3])
                                              : task === "kept-288"
                                                ? kept288(process.argv[3], process.argv[4])
                                                : task === "unreadable-trigger"
                                                  ? unreadableTrigger(process.argv[3])
                                                  : task === "sla-kept"
                                                    ? slaKept(process.argv[3], process.argv[4])
                                                    : task === "chosen-criteria"
                                                      ? chosenCriteria(process.argv[3])
                                                      : task === "action-kept"
                                                        ? actionKept(process.argv[3], process.argv[4])
                                                        : task === "site-kept"
                                                          ? siteKept(process.argv[3], process.argv[4], process.argv[5])
                                                          : task === "unreadable-actions"
                                                            ? unreadableActions(process.argv[3])
                                                            : task === "select-kept"
                                                              ? selectKept(process.argv[3], process.argv[4])
                                                              : task === "stage-status-kept"
                                                                ? stageStatusKept(process.argv[3], process.argv[4])
                                                                : task === "window-kept"
                                                                  ? windowKept(process.argv[3])
                                                                  : task === "work-with"
                                                                    ? workWith(process.argv[3], process.argv[4])
                                                                    : task === "to-requester"
                                                                      ? toRequester(process.argv[3], process.argv[4])
                                                                      : task === "person-list"
                                                                        ? personList(process.argv[3], process.argv[4])
                                                                        : task === "pickup-held"
                                                                          ? pickUpHeld(process.argv[3])
                                                                          : task === "pickup-problem"
                                                                            ? pickUpProblem(process.argv[3])
                                                                            : task === "pickup-record"
                                                                              ? pickUpRecord(process.argv[3], process.argv[4], process.argv[5])
                                                                              : task === "work-purchase"
                                                                                ? workPurchase(process.argv[3], process.argv[4])
                                                                                : task === "work-votes"
                                                                                  ? workVotes(process.argv[3], process.argv[4], process.argv[5])
                                                                                  : task === "downtime-kept"
                                                                                    ? downtimeKept(process.argv[3])
                                                                                    : task === "downtime-kept-read"
                                                                                      ? downtimeKeptRead(process.argv[3])
                                                                                      : task === "work-listed"
                                                                                        ? workListed(process.argv[3], process.argv[4])
                                                                                        : task === "downtime-cis"
                                                                                          ? downtimeCis()
                                                                                          : task === "downtime-cis-read"
                                                                                            ? downtimeCisRead(process.argv[3])
                                                                                            : task === "request-files"
                                                                                              ? requestFiles(process.argv[3], process.argv[4])
                                                                                              : task === "solution-files"
                                                                                                ? solutionFiles(process.argv[3], process.argv[4])
                                                                                                : task === "request-notes"
                                                                                                  ? requestNotes(process.argv[3], process.argv[4])
                                                                                                  : task === "change-notes"
                                                                                                    ? changeNotes(process.argv[3], process.argv[4])
                                                                                                    : task === "note-files"
                                                                                                      ? noteFiles(process.argv[3], process.argv[4])
                                                                                                      : task === "project-work"
                                                                                                        ? projectWork(process.argv[3], process.argv[4])
                                                                                                        : task === "person-projects"
                                                                                                          ? personProjects(process.argv[3], process.argv[4])
                                                                                                          : task === "stale-answers"
                                                                                                            ? staleAnswers(process.argv[3], process.argv[4])
                                                                                                            : task === "rule-moved"
                                                                                                              ? ruleMoved()
                                                                                                              : task === "stamped-milestone"
                                                                                                                ? stampedMilestone(process.argv[3] === "read" ? process.argv[4] : undefined)
                                                                                                                : task === "base-currency-order"
                                                                                                                  ? baseCurrencyOrder(process.argv[3] === "read" ? process.argv[4] : undefined)
                                                                                                                  : task === "stale-assignment"
                                                                                                                    ? staleAssignment(process.argv[3], process.argv[4], process.argv[5])
                                                                                                                    : task === "p404"
                                                                                                                    ? p404(process.argv[3], process.argv[4])
                                                                                                                    : task === "p355"
                                                                                                                    ? p355(process.argv[3], process.argv[4])
                                                                                                                    : task === "p358"
                                                                                                                    ? p358(process.argv[3], process.argv[4])
                                                                                                                    : task === "p354"
                                                                                                                    ? p354(process.argv[3], process.argv[4])
                                                                                                                    : task === "p353"
                                                                                                                    ? p353(process.argv[3], process.argv[4])
                                                                                                                    : task === "p352"
                                                                                                                    ? p352(process.argv[3], process.argv[4])
                                                                                                                    : task === "p350"
                                                                                                                    ? p350(process.argv[3], process.argv[4])
                                                                                                                    : task === "p349"
                                                                                                                    ? p349(process.argv[3], process.argv[4])
                                                                                                                    : task === "p348"
                                                                                                                    ? p348(process.argv[3], process.argv[4])
                                                                                                                    : task === "p347"
                                                                                                                    ? p347(process.argv[3])
                                                                                                                    : task === "p345"
                                                                                                                    ? p345(process.argv[3])
                                                                                                                    : task === "p344"
                                                                                                                    ? p344(process.argv[3])
                                                                                                                  : task === "p343"
                                                                                                                      ? p343(process.argv[3], process.argv[4])
                                                                                                                    : task === "p342"
                                                                                                                      ? p342(process.argv[3], process.argv[4])
                                                                                                                    : task === "p341"
                                                                                                                      ? p341(process.argv[3], process.argv[4])
                                                                                                                    : task === "p357"
                                                                                                                      ? p357(process.argv[3], process.argv[4])
                                                                                                                    : task === "p391"
                                                                                                                      ? p391(process.argv[3])
                                                                                                                    : task === "p390"
                                                                                                                      ? p390(process.argv[3])
                                                                                                                    : task === "p389"
                                                                                                                      ? p389(process.argv[3], process.argv[4])
                                                                                                                    : task === "p388"
                                                                                                                      ? p388(process.argv[3])
                                                                                                                    : task === "p387"
                                                                                                                      ? p387(process.argv[3], process.argv[4])
                                                                                                                    : task === "p386"
                                                                                                                      ? p386(process.argv[3], process.argv[4])
                                                                                                                    : task === "p385"
                                                                                                                      ? p385(process.argv[3], process.argv[4])
                                                                                                                    : task === "p384"
                                                                                                                      ? p384(process.argv[3], process.argv[4])
                                                                                                                    : task === "p383"
                                                                                                                      ? p383(process.argv[3], process.argv[4])
                                                                                                                    : task === "p380"
                                                                                                                      ? p380(process.argv[3], process.argv[4])
                                                                                                                    : task === "p379"
                                                                                                                      ? p379(process.argv[3])
                                                                                                                    : task === "p378"
                                                                                                                      ? p378(process.argv[3])
                                                                                                                    : task === "p377"
                                                                                                                      ? p377(process.argv[3], process.argv[4])
                                                                                                                      : task === "p376"
                                                                                                                      ? p376(process.argv[3], process.argv[4])
                                                                                                                      : task === "p375"
                                                                                                                      ? p375(process.argv[3])
                                                                                                                      : task === "p374"
                                                                                                                      ? p374(process.argv[3], process.argv[4])
                                                                                                                      : task === "p373"
                                                                                                                      ? p373(process.argv[3], process.argv[4])
                                                                                                                      : task === "p371"
                                                                                                                      ? p371(process.argv[3], process.argv[4])
                                                                                                                    : task === "p369"
                                                                                                                      ? p369(process.argv[3], process.argv[4])
                                                                                                                    : task === "p367"
                                                                                                                      ? p367(process.argv[3], process.argv[4])
                                                                                                                    : task === "p381"
    ? p381(process.argv[3])
  : task === "p366"
                                                                                                                      ? p366(process.argv[3], process.argv[4])
                                                                                                                    : task === "p365"
                                                                                                                      ? p365(process.argv[3], process.argv[4], process.argv[5])
                                                                                                                    : task === "p364"
                                                                                                                      ? p364(process.argv[3], process.argv[4], process.argv[5])
                                                                                                                    : task === "p363"
                                                                                                                      ? p363(process.argv[3], process.argv[4])
                                                                                                                    : task === "p362"
                                                                                                                      ? p362(process.argv[3], process.argv[4])
                                                                                                                    : task === "p356"
                                                                                                                      ? p356(process.argv[3])
                                                                                                                    : task === "p340"
                                                                                                                      ? p340(process.argv[3])
                                                                                                                    : task === "p339"
                                                                                      ? p339(process.argv[3], process.argv[4])
                                                                                    : task === "p416"
  ? p416(process.argv[3])
  : task === "p421"
  ? p421(process.argv[3], process.argv[4])
  : task === "p422"
  ? p422(process.argv[3], process.argv[4], process.argv[5])
  : task === "p512"
  ? p512(process.argv[3])
  : task === "p512-later"
  ? p512Later(process.argv[3])
  : task === "p513"
  ? p513(process.argv[3])
  : task === "p515"
  ? p515(process.argv[3], process.argv[4])
  : task === "p423"
  ? p423(process.argv[3], process.argv[4])
  : task === "p447"
  ? p447(process.argv[3])
  : task === "p448"
  ? p448(process.argv[3])
  : task === "p437"
  ? p437(process.argv[3])
  : task === "p435"
  ? p435(process.argv[3])
  : task === "p425"
  ? p425(process.argv[3])
  : task === "p432"
  ? p432(process.argv[3], process.argv[4])
  : task === "loan-day"
                                                                                                                      ? loanDay(process.argv[3], process.argv[4])
                                                                                                                      : cleanup())
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
