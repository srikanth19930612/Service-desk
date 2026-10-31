// Phase 118: a reminder mail shows its time in the person's own date and time format (My
// account), while a person without one gets the organisation's.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setDateTimeFormat } from "@/lib/date-format";
import { addReminder, sendDueReminders } from "@/lib/reminders";

const MARK = "@p118.int.test";
const P = "INTP118 ";
let ownId = "";
let plainId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.emailMessage.deleteMany({ where: { subject: { contains: P } } });
  await db.reminder.deleteMany({ where: { userId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  ownId = (await db.user.create({ data: { email: `own${MARK}`, name: "P118 Own format", userType: "TECHNICIAN", dateTimeFormat: "yyyy-MM-dd HH:mm:ss" } })).id;
  plainId = (await db.user.create({ data: { email: `plain${MARK}`, name: "P118 Plain", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  setDateTimeFormat("default");
  await cleanup();
  await db.$disconnect();
});

describe("reminder mails", () => {
  it("show the time in the person's own format, else the organisation's", async () => {
    setDateTimeFormat("dd-MM-yyyy HH:mm:ss");
    const remindAt = new Date(Date.now() + 120_000);
    await addReminder(ownId, { note: `${P}own`, remindAt, emailBefore: 0 });
    await addReminder(plainId, { note: `${P}plain`, remindAt, emailBefore: 0 });
    await sendDueReminders(new Date(Date.now() + 180_000));
    const own = await db.emailMessage.findFirstOrThrow({ where: { subject: { contains: `${P}own` } } });
    const plain = await db.emailMessage.findFirstOrThrow({ where: { subject: { contains: `${P}plain` } } });
    expect(own.textBody).toMatch(/Set for \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\./);
    expect(plain.textBody).toMatch(/Set for \d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}\./);
  });
});
