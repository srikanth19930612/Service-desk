import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { unknownCustomFieldError } from "@/lib/requests/criteria-fields";
import { matchSla } from "@/lib/requests/sla";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p8.int.test";
let requesterId: string;
let actor: Actor;
let groupId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  const changes = await db.change.findMany({ where: { title: { startsWith: "INTP8 " } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.changeTemplate.deleteMany({ where: { name: { startsWith: "INTP8 " } } });
  await db.businessRule.deleteMany({ where: { name: { startsWith: "INTP8 " } } });
  await db.sla.deleteMany({ where: { name: { startsWith: "INTP8 " } } });
  await db.customField.deleteMany({ where: { key: { startsWith: "intp8_" } } });
  await db.technicianGroup.deleteMany({ where: { name: "INTP8 group" } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P8 Requester" } })).id;
  const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P8 Tech", userType: "TECHNICIAN" } });
  actor = { id: tech.id, name: tech.name, type: "user" };
  groupId = (await db.technicianGroup.create({ data: { name: "INTP8 group" } })).id;
  await db.customField.createMany({
    data: [
      { key: "intp8_os", label: "P8 OS", type: "SELECT", options: [{ key: "win", label: "Windows" }, { key: "mac", label: "macOS" }] },
      { key: "intp8_apps", label: "P8 Apps", type: "MULTI_SELECT", options: [{ key: "vpn", label: "VPN" }, { key: "crm", label: "CRM" }] },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("conditions on additional fields", () => {
  it("drive business rules on create and on edit", async () => {
    await db.businessRule.create({
      data: {
        name: "INTP8 macs to the group",
        sortOrder: -1,
        onCreate: true,
        onUpdate: true,
        criteria: { match: "all", conditions: [{ field: "cf.intp8_os", operator: "is", value: ["mac"] }] },
        actions: [{ type: "set", field: "groupId", value: groupId }],
      },
    });
    const mac = await createRequest({ kind: "INCIDENT", subject: "INTP8 mac", requesterId, customFields: { intp8_os: "mac" } }, actor, { source: "console" });
    expect(mac.groupId).toBe(groupId);
    const win = await createRequest({ kind: "INCIDENT", subject: "INTP8 win", requesterId, customFields: { intp8_os: "win" } }, actor, { source: "console" });
    expect(win.groupId).not.toBe(groupId);
    const edited = await updateRequest(win.id, { customFields: { intp8_os: "mac" } }, actor, { form: true });
    expect(edited.groupId).toBe(groupId);
  });

  it("match SLAs on multi-select values", async () => {
    await db.sla.create({
      data: {
        name: "INTP8 VPN users",
        kind: "INCIDENT",
        sortOrder: -1,
        responseMinutes: 5,
        resolutionMinutes: 60,
        criteria: { match: "all", conditions: [{ field: "cf.intp8_apps", operator: "is", value: ["vpn"] }] },
      },
    });
    const vpn = await createRequest({ kind: "INCIDENT", subject: "INTP8 vpn", requesterId, customFields: { intp8_apps: ["crm", "vpn"] } }, actor, { source: "console" });
    const sla = await db.sla.findUnique({ where: { id: vpn.slaId ?? "" } });
    expect(sla?.name).toBe("INTP8 VPN users");
    expect((await matchSla(db as never, "INCIDENT", null, { "cf.intp8_apps": ["crm"] }))?.name).not.toBe("INTP8 VPN users");

    // Editing the field moves the request onto the SLA, and off it again.
    const crm = await createRequest({ kind: "INCIDENT", subject: "INTP8 crm", requesterId, customFields: { intp8_apps: ["crm"] } }, actor, { source: "console" });
    const slaName = async (id: string) => (await db.request.findUniqueOrThrow({ where: { id }, include: { sla: true } })).sla?.name ?? null;
    expect(await slaName(crm.id)).not.toBe("INTP8 VPN users");
    await updateRequest(crm.id, { customFields: { intp8_apps: ["crm", "vpn"] } }, actor, { form: true });
    expect(await slaName(crm.id)).toBe("INTP8 VPN users");
    await updateRequest(crm.id, { customFields: { intp8_apps: ["crm"] } }, actor, { form: true });
    expect(await slaName(crm.id)).not.toBe("INTP8 VPN users");
  });

  it("refuse conditions on fields that do not exist when saved", async () => {
    expect(await unknownCustomFieldError({ match: "all", conditions: [{ field: "cf.intp8_os", operator: "isEmpty" }] })).toBeNull();
    expect(await unknownCustomFieldError({ match: "all", conditions: [{ field: "cf.intp8_nope", operator: "isEmpty" }] })).toMatch(/intp8_nope/);
  });
});

describe("reports on additional fields", () => {
  it("group, filter and list requests by an additional field", async () => {
    const { ReportConfigSchema } = await import("@/lib/reports/config");
    const { runReport } = await import("@/lib/reports/run");
    const viewer = {
      id: actor.id!,
      email: `tech${MARK}`,
      name: "P8 Tech",
      userType: "TECHNICIAN" as const,
      siteId: null,
      groupIds: [],
      siteIds: [],
      grants: [
        { module: "requests", action: "view", scope: "ALL" as const },
        { module: "reports", action: "view", scope: "ALL" as const },
      ],
    };
    const base = { dataset: "requests", period: "all" as const };
    // Only this test file puts requests in the INTP8 group.
    const summary = await runReport(ReportConfigSchema.parse({ ...base, type: "summary", groupBy: "cf.intp8_os", filters: { group: [groupId] } }), viewer);
    expect(summary.ok).toBe(true);
    if (!summary.ok || summary.result.kind !== "summary") throw new Error("expected a summary");
    const byLabel = Object.fromEntries(summary.result.rows.map((r) => [r.label, r.value]));
    // From the tests above: two requests became macOS (one created, one edited), none stayed Windows.
    expect(byLabel["macOS"]).toBe(2);

    const filtered = await runReport(
      ReportConfigSchema.parse({ ...base, type: "tabular", columns: ["subject", "cf.intp8_apps"], filters: { "cf.intp8_apps": ["vpn"] } }),
      viewer,
    );
    if (!filtered.ok || filtered.result.kind !== "tabular") throw new Error("expected a table");
    expect(filtered.result.rows.map((r) => r.cells)).toEqual([["INTP8 vpn", "CRM, VPN"]]);
  });
});

describe("change templates", () => {
  it("make pre-approved standard changes skip CAB, and nothing else can", async () => {
    const { createChange, updateChange } = await import("@/lib/changes/service");
    const standard = await db.changeWorkflow.findFirstOrThrow({ where: { name: "Standard change" } });
    const high = await db.priority.findUniqueOrThrow({ where: { name: "High" } });
    const who = { ...actor, id: actor.id!, type: "user" as const };

    const std = await db.changeTemplate.create({
      data: {
        name: "INTP8 Restart print spooler",
        preApproved: true,
        workflowId: standard.id,
        defaults: { title: "INTP8 Restart the print spooler", priorityId: high.id, rolloutPlan: "Restart the service." },
        tasks: [
          { stage: "implementation", title: "Restart the spooler" },
          { stage: "uat", title: "Not in this workflow" },
          { stage: null, title: "Tell the user" },
        ],
      },
    });
    const { change } = await createChange({ title: "" }, who, { templateId: std.id, canChooseWorkflow: false });
    expect(change.workflowId).toBe(standard.id);
    expect(change.templateId).toBe(std.id);
    expect(change.title).toBe("INTP8 Restart the print spooler");
    expect(change.priorityId).toBe(high.id);
    expect(change.rolloutPlan).toBe("Restart the service.");
    const tasks = await db.workTask.findMany({ where: { changeId: change.id }, orderBy: { sortOrder: "asc" } });
    expect(tasks.map((t) => [t.title, t.stage])).toEqual([
      ["Restart the spooler", "implementation"],
      ["Not in this workflow", null],
      ["Tell the user", null],
    ]);

    // A template that is not pre-approved cannot hand out the no-CAB workflow, even if its
    // workflow was set behind the admin form's back.
    const sneaky = await db.changeTemplate.create({ data: { name: "INTP8 Sneaky", preApproved: false, workflowId: standard.id } });
    const { change: normal } = await createChange({ title: "INTP8 from sneaky" }, who, { templateId: sneaky.id, canChooseWorkflow: false });
    expect(normal.workflowId).not.toBe(standard.id);
    const wf = await db.changeWorkflow.findUniqueOrThrow({ where: { id: normal.workflowId } });
    expect(wf.stages).toContain("cab");

    // Editing a change later cannot switch it onto the standard workflow or a template.
    const { change: after } = await updateChange(normal.id, { workflowId: standard.id, templateId: std.id } as never, who, { canChooseWorkflow: false });
    expect(after.workflowId).toBe(normal.workflowId);
    expect((await db.change.findUniqueOrThrow({ where: { id: normal.id } })).templateId).toBe(sneaky.id);

    // Choosing a change type never skips CAB: type defaults must include it, even the
    // "Standard" type, and saving a type with a no-CAB default is refused.
    const standardType = await db.changeType.findUniqueOrThrow({ where: { name: "Standard" } });
    const { change: typed } = await createChange({ title: "INTP8 standard type", changeTypeId: standardType.id }, who, { canChooseWorkflow: false });
    expect((await db.changeWorkflow.findUniqueOrThrow({ where: { id: typed.workflowId } })).stages).toContain("cab");
    const { LOOKUPS } = await import("@/lib/lookups");
    expect(await LOOKUPS["change-types"].validate!({ workflowId: standard.id })).toMatchObject({ workflowId: expect.stringMatching(/must include CAB/) });
    const normalWf = await db.changeWorkflow.findFirstOrThrow({ where: { name: "Normal change" } });
    expect(await LOOKUPS["change-types"].validate!({ workflowId: normalWf.id })).toBeNull();

    await db.changeTemplate.update({ where: { id: std.id }, data: { isActive: false } });
    await expect(createChange({ title: "INTP8 inactive" }, who, { templateId: std.id })).rejects.toThrow(/no longer available/);
  });
});

describe("department requests in the portal", () => {
  it("are readable by colleagues only when switched on, and never actionable", async () => {
    const { colleagueRequests, portalRequestWhere, portalVisibleWhere } = await import("@/lib/portal");
    const { getSetting, saveSetting } = await import("@/lib/settings");
    const dept = await db.department.create({ data: { name: "INTP8 Department" } });
    const [a, b, outsider] = await Promise.all([
      db.user.create({ data: { email: `deptA${MARK}`, name: "P8 A", departmentId: dept.id } }),
      db.user.create({ data: { email: `deptB${MARK}`, name: "P8 B", departmentId: dept.id } }),
      db.user.create({ data: { email: `deptC${MARK}`, name: "P8 C" } }),
    ]);
    const r = await createRequest({ kind: "INCIDENT", subject: "INTP8 dept", requesterId: a.id }, actor, { source: "console" });
    expect(r.departmentId).toBe(dept.id);
    const sees = async (userId: string) => (await db.request.count({ where: { AND: [await portalVisibleWhere(userId), { id: r.id }] } })) === 1;
    const saved = await getSetting("portal");
    try {
      await saveSetting("portal", { ...saved, showDepartmentRequests: false });
      expect([await sees(a.id), await sees(b.id), await sees(outsider.id)]).toEqual([true, false, false]);
      expect(await colleagueRequests(b.id)).toBeNull();

      await saveSetting("portal", { ...saved, showDepartmentRequests: true });
      expect([await sees(a.id), await sees(b.id), await sees(outsider.id)]).toEqual([true, true, false]);
      // Colleagues read it, but the "own" rule behind reply, close and cancel still excludes them.
      expect(await db.request.count({ where: { AND: [portalRequestWhere(b.id), { id: r.id }] } })).toBe(0);
      const deptTab = await db.request.findMany({ where: { AND: [(await colleagueRequests(b.id))!.where, { id: r.id }] } });
      expect(deptTab).toHaveLength(1);
      expect(await db.request.count({ where: { AND: [(await colleagueRequests(a.id))!.where, { id: r.id }] } })).toBe(0);
    } finally {
      await saveSetting("portal", saved);
      await db.auditLog.deleteMany({ where: { entityId: r.id } });
      await db.emailMessage.deleteMany({ where: { entityId: r.id } });
      await db.request.deleteMany({ where: { id: r.id } });
      await db.user.deleteMany({ where: { id: { in: [a.id, b.id, outsider.id] } } });
      await db.department.delete({ where: { id: dept.id } });
    }
  });
});

describe("expiry reminders", () => {
  it("remind once per end date and again when the date moves", async () => {
    const { sendExpiryReminders } = await import("@/lib/assets/reminders");
    const product = await db.product.findFirstOrThrow();
    const inStore = await db.assetState.findUniqueOrThrow({ where: { systemKey: "in_store" } });
    const soon = (days: number) => new Date(Date.now() + days * 86_400_000);
    const asset = await db.asset.create({ data: { name: "INTP8 Laptop", tag: "INTP8-0001", productId: product.id, stateId: inStore.id, warrantyExpiry: soon(10) } });
    const software = await db.software.create({ data: { name: "INTP8 Diagram tool" } });
    const licence = await db.softwareLicense.create({ data: { softwareId: software.id, name: "INTP8 annual", expiresAt: soon(5) } });
    // The warranty and licence rules (Setup > Notification rules > Asset), restored afterwards.
    const EVENTS = ["asset.warranty.soon", "asset.license.soon"];
    const saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
    const setRules = async (leadDays: number | null) => {
      for (const event of EVENTS) {
        const data = { enabled: true, subject: event, body: "{{asset.lines}}", recipients: [actor.id!], leadDays };
        await db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
      }
    };
    const mails = () => db.emailMessage.count({ where: { entityType: "AssetReminder", toAddresses: { has: `tech${MARK}` } } });
    try {
      await setRules(30);
      const before = await mails();
      await sendExpiryReminders();
      // One mail per rule.
      expect(await mails()).toBe(before + 2);
      const warranty = await db.emailMessage.findFirstOrThrow({ where: { entityType: "AssetReminder", subject: "asset.warranty.soon", toAddresses: { has: `tech${MARK}` } }, orderBy: { createdAt: "desc" } });
      expect(warranty.textBody).toContain("INTP8-0001 INTP8 Laptop");
      const licenceMail = await db.emailMessage.findFirstOrThrow({ where: { entityType: "AssetReminder", subject: "asset.license.soon", toAddresses: { has: `tech${MARK}` } }, orderBy: { createdAt: "desc" } });
      expect(licenceMail.textBody).toContain("INTP8 Diagram tool, INTP8 annual");

      // Same dates: nothing new to say.
      await sendExpiryReminders();
      expect(await mails()).toBe(before + 2);

      // A new warranty date is reminded again; the licence is not.
      await db.asset.update({ where: { id: asset.id }, data: { warrantyExpiry: soon(20) } });
      await sendExpiryReminders();
      expect(await mails()).toBe(before + 3);
      const second = await db.emailMessage.findFirstOrThrow({ where: { entityType: "AssetReminder", toAddresses: { has: `tech${MARK}` } }, orderBy: { createdAt: "desc" } });
      expect(second.textBody).toContain("INTP8-0001");
      expect(second.textBody).not.toContain("INTP8 annual");

      // No days: nothing is looked at.
      await setRules(null);
      await db.asset.update({ where: { id: asset.id }, data: { warrantyExpiry: soon(25) } });
      expect(await sendExpiryReminders()).toEqual({ assets: 0, licences: 0 });
    } finally {
      await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
      for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
      await db.emailMessage.deleteMany({ where: { entityType: "AssetReminder", toAddresses: { has: `tech${MARK}` } } });
      await db.softwareLicense.delete({ where: { id: licence.id } });
      await db.software.delete({ where: { id: software.id } });
      await db.asset.delete({ where: { id: asset.id } });
    }
  });
});

describe("form rules on check-box fields", () => {
  it("read a ticked box posted as \"on\" the way the browser does", async () => {
    await db.customField.createMany({
      data: [
        { key: "intp8_vip", label: "P8 VIP", type: "CHECKBOX" },
        { key: "intp8_reason", label: "P8 VIP reason", type: "TEXT" },
      ],
    });
    const rule = await db.formRule.create({
      data: {
        name: "INTP8 VIP needs a reason",
        conditions: { match: "all", conditions: [{ field: "cf.intp8_vip", operator: "is", value: ["true"] }] },
        actions: [{ type: "require", field: "cf.intp8_reason" }],
      },
    });
    try {
      const base = { kind: "INCIDENT" as const, subject: "INTP8 vip", requesterId };
      await expect(createRequest({ ...base, customFields: { intp8_vip: "on" } }, actor, { source: "console" })).rejects.toMatchObject({
        fieldErrors: { "cf.intp8_reason": ["Required."] },
      });
      const ok = await createRequest({ ...base, customFields: { intp8_vip: "on", intp8_reason: "Board member" } }, actor, { source: "console" });
      expect(ok.customFields).toMatchObject({ intp8_vip: true, intp8_reason: "Board member" });
      // Unticked: the rule does not apply.
      await createRequest({ ...base, customFields: {} }, actor, { source: "console" });
    } finally {
      await db.formRule.delete({ where: { id: rule.id } });
    }
  });
});
