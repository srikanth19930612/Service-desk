import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { notifyEvent } from "@/lib/notify-event";
import { createRequest, SYSTEM_ACTOR } from "@/lib/requests/service";
import { decideApproval, submitForApproval } from "@/lib/requests/service-extras";
import { tickTimers } from "./timers";
import { deliverWebhooks } from "./webhooks";
import { resolveItemNames, setTemplateItems } from "@/lib/checklist-items";

const MARK = "@p29.int.test";
const P = "INTP29 ";
const actor = { id: null, name: "Test", type: "system" as const };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { toAddresses: { hasSome: [`me${MARK}`] } }] } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.trigger.deleteMany({ where: { name: { startsWith: P } } });
  await db.customAction.deleteMany({ where: { name: { startsWith: P } } });
  await db.taskTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.checklistTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.checklistItemDef.deleteMany({ where: { name: { startsWith: P } } });
  await db.notificationTemplate.deleteMany({ where: { event: "problem.assigned.technician", subject: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

let me: { id: string; name: string; email: string };
let high: string;
let notifyId: string;

beforeAll(async () => {
  await cleanup();
  me = await db.user.create({ data: { email: `me${MARK}`, name: "P29 Me" } });
  high = (await db.priority.findFirstOrThrow({ where: { name: "High" } })).id;
  const task = await db.taskTemplate.create({ data: { name: `${P}task`, title: "Call the requester", dueInHours: 4 } });
  const checklist = await db.checklistTemplate.create({ data: { name: `${P}checklist` } });
  await setTemplateItems(checklist.id, await resolveItemNames([`${P}Ask`, `${P}Check`]));
  const notify = await db.customAction.create({ data: { name: `${P}notify`, kind: "NOTIFICATION", config: { to: ["requester"], subject: `${P}hello {{request.ref}}`, body: "We are on it: {{request.subject}}" } } });
  notifyId = notify.id;
  const acts = await Promise.all([
    db.customAction.create({ data: { name: `${P}priority`, kind: "FIELD_UPDATE", config: { set: [{ field: "priorityId", value: high }], override: true } } }),
    db.customAction.create({ data: { name: `${P}task action`, kind: "TASK", config: { templateId: task.id, title: "Call back" } } }),
    db.customAction.create({ data: { name: `${P}checklist action`, kind: "CHECKLIST", config: { templateId: checklist.id } } }),
    db.customAction.create({ data: { name: `${P}hook`, kind: "WEBHOOK", config: { url: "http://127.0.0.1:1/hook", method: "POST", headers: [], params: [{ name: "ref", value: "{{request.ref}}" }] } } }),
    db.customAction.create({ data: { name: `${P}timer`, kind: "TIMER", config: { minutes: 1, onEnd: [notify.id], clearOnClose: true, abortWhen: null } } }),
  ]);
  await db.trigger.create({
    data: {
      name: `${P}on create`,
      onCreate: true,
      criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: `${P}fire` }] },
      actionIds: [...acts.map((a) => a.id), notify.id],
    },
  });
});
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("triggers and custom actions", () => {
  it("run every kind of action when a new request matches, and nothing otherwise", async () => {
    const quiet = await createRequest({ kind: "INCIDENT", subject: `${P}quiet`, requesterId: me.id }, actor);
    expect(await db.auditLog.count({ where: { entityId: quiet.id, action: "automation.ran" } })).toBe(0);

    const r = await createRequest({ kind: "INCIDENT", subject: `${P}fire away`, requesterId: me.id }, actor);
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { tasks: true, checklists: true, timers: true } });
    expect(after.priorityId).toBe(high);
    expect(after.tasks.map((t) => t.title)).toEqual(["Call back"]);
    expect(after.tasks[0].dueAt).not.toBeNull();
    expect(after.checklists).toHaveLength(1);
    expect(after.timers).toHaveLength(1);
    expect(after.timers[0].status).toBe("RUNNING");
    const mail = await db.emailMessage.findFirst({ where: { entityId: r.id, subject: { startsWith: `${P}hello` } } });
    expect(mail?.toAddresses).toEqual([me.email]);
    const call = await db.webhookCall.findFirstOrThrow({ where: { requestId: r.id } });
    expect(call.attemptedAt).toBeNull();
    expect(JSON.parse(call.body!).ref).toMatch(/\d+$/);
    const log = await db.auditLog.findFirst({ where: { entityId: r.id, action: "automation.ran" } });
    expect(JSON.stringify(log?.changes)).toContain("on create");

    // The worker: the call is refused (this server's own address), the timer ends and sends its email.
    const delivered = await deliverWebhooks();
    expect(delivered.sent).toBeGreaterThanOrEqual(1);
    const tried = await db.webhookCall.findUniqueOrThrow({ where: { id: call.id } });
    expect(tried.error).toMatch(/own address/);
    const ticked = await tickTimers(new Date(Date.now() + 2 * 60_000));
    expect(ticked.ended).toBeGreaterThanOrEqual(1);
    expect((await db.requestTimer.findFirstOrThrow({ where: { requestId: r.id } })).status).toBe("ENDED");
    expect(await db.emailMessage.count({ where: { entityId: r.id, subject: { startsWith: `${P}hello` } } })).toBe(2);
  });

  it("clear a timer when the request is closed, and let one approver finish an 'anyone' stage", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}fire and close`, requesterId: me.id }, actor);
    const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
    await db.request.update({ where: { id: r.id }, data: { statusId: closed.id } });
    await tickTimers(new Date(Date.now() + 5 * 60_000));
    expect((await db.requestTimer.findFirstOrThrow({ where: { requestId: r.id } })).status).toBe("CLEARED");

    const [a, b] = await Promise.all([
      db.user.create({ data: { email: `a${MARK}`, name: "P29 A", userType: "TECHNICIAN" } }),
      db.user.create({ data: { email: `b${MARK}`, name: "P29 B", userType: "TECHNICIAN" } }),
    ]);
    const sr = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}approve me`, requesterId: me.id }, actor);
    await submitForApproval(sr.id, [[a.id, b.id]], SYSTEM_ACTOR, { anyone: true });
    const mine = await db.approval.findFirstOrThrow({ where: { approverId: a.id, stage: { requestId: sr.id } } });
    await decideApproval(mine.id, "APPROVED", "Fine by me", { id: a.id, name: a.name, type: "user" });
    expect((await db.request.findUniqueOrThrow({ where: { id: sr.id } })).approvalStatus).toBe("APPROVED");
  });

  it("send module emails through editable rules that can be switched off", async () => {
    const values = { "problem.ref": "PRB-1", "problem.title": "Slow wifi", "technician.name": "T", "actor.name": "A" };
    expect(await notifyEvent(db, "problem.assigned.technician", values, [me.email], { entityType: "Problem", entityId: "p29-test" })).toBe(true);
    const sent = await db.emailMessage.findFirstOrThrow({ where: { entityId: "p29-test" } });
    expect(sent.subject).toBe("[PRB-1] Problem assigned to you: Slow wifi");
    await db.notificationTemplate.upsert({ where: { event: "problem.assigned.technician" }, update: { enabled: false, subject: `${P}off`, body: "x" }, create: { event: "problem.assigned.technician", enabled: false, subject: `${P}off`, body: "x" } });
    expect(await notifyEvent(db, "problem.assigned.technician", values, [me.email], { entityType: "Problem", entityId: "p29-test" })).toBe(false);
    expect(await db.emailMessage.count({ where: { entityId: "p29-test" } })).toBe(1);
    await db.emailMessage.deleteMany({ where: { entityId: "p29-test" } });
    expect(notifyId).toBeTruthy();
  });
});
