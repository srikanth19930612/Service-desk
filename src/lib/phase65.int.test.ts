// Phase 65: a work task's end reminder links to its own page.
import { afterAll, beforeAll, expect, it } from "vitest";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { sendTaskEndReminders } from "@/lib/tasks/end-reminders";
import { addTask } from "@/lib/work/items";

const MARK = "@p65.int.test";
const P = "INTP65 ";
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let actor: { id: string; name: string; type: "user" };
let ownerId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: changes.map((c) => c.id) } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: changes.map((c) => c.id) } }, { subject: { startsWith: P } }] } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: "task.end.owner" } });
  await cleanup();
  const a = await db.user.create({ data: { email: `actor${MARK}`, name: "P65 Actor", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
  ownerId = (await db.user.create({ data: { email: `owner${MARK}`, name: "P65 Owner", userType: "TECHNICIAN" } })).id;
  const data = { enabled: true, subject: `${P}{{task.title}}`, body: "{{task.end}}" };
  await db.notificationTemplate.upsert({ where: { event: "task.end.owner" }, update: data, create: { event: "task.end.owner", ...data } });
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: "task.end.owner" } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

it("a change task's end reminder opens its task page", async () => {
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const { change } = await createChange({ title: `${P}Upgrade`, workflowId: standard }, actor, { canChooseWorkflow: true });
  const now = new Date();
  const t = await addTask({ kind: "change", id: change.id }, { title: `${P}Patch`, ownerId, scheduledEnd: new Date(now.getTime() + 30 * 60_000), notifyBeforeEndMinutes: 60 }, actor);
  await sendTaskEndReminders(now);
  const mail = await db.emailMessage.findFirstOrThrow({ where: { subject: `${P}${P}Patch` } });
  expect(mail.textBody).toContain(`/tasks/work/${t.id}`);
});
