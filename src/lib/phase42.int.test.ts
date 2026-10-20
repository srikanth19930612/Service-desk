// Phase 42: reminders with a state and "email me before", and a request's own announcements.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addRecordAnnouncement, announcementAbout, recordAnnouncements } from "@/lib/record-announcements";
import { addReminder, myReminders, ReminderEditSchema, ReminderError, ReminderSchema, sendDueReminders, setRemindersCompleted, updateReminder } from "@/lib/reminders";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p42.int.test";
const P = "INTP42 ";
let techId: string;
let otherId: string;
let requesterId: string;
let actor: Actor;
const hour = 3_600_000;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { toAddresses: { has: `tech${MARK}` } }] } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P42 Requester" } })).id;
  const tech = await db.user.create({ data: { email: `tech${MARK}`, name: "P42 Tech", userType: "TECHNICIAN" } });
  techId = tech.id;
  otherId = (await db.user.create({ data: { email: `other${MARK}`, name: "P42 Other", userType: "TECHNICIAN" } })).id;
  actor = { id: tech.id, name: tech.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const notices = (id: string) => db.notification.count({ where: { entityType: "Reminder", entityId: id } });
const mails = (id: string) => db.emailMessage.count({ where: { entityType: "Reminder", entityId: id } });

describe("reminder times", () => {
  it("email ahead when asked, ring the bell at the time, and do neither once completed", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}VPN drops`, requesterId }, actor, { source: "console" });
    const at = new Date(Date.now() + 2 * hour);
    const ahead = await addReminder(techId, { note: `${P}ahead`, remindAt: at, emailBefore: 60 }, r.id);
    const never = await addReminder(techId, { note: `${P}bell only`, remindAt: at, emailBefore: null }, r.id);
    const atTime = await addReminder(techId, { note: `${P}at the time`, remindAt: at, emailBefore: 0 });
    const done = await addReminder(techId, { note: `${P}done`, remindAt: at, emailBefore: 15 });
    expect(await setRemindersCompleted(otherId, [done.id], true)).toBe(0); // not theirs
    expect(await setRemindersCompleted(techId, [done.id], true)).toBe(1);

    // An hour and a minute ahead: only the early email.
    await sendDueReminders(new Date(at.getTime() - hour + 60_000));
    expect([await mails(ahead.id), await mails(never.id), await mails(atTime.id), await mails(done.id)]).toEqual([1, 0, 0, 0]);
    const early = await db.emailMessage.findFirstOrThrow({ where: { entityType: "Reminder", entityId: ahead.id } });
    expect(early.textBody).toContain("Due ");
    expect(early.textBody).toContain(`/requests/${r.number}`);

    // At the time: the bell for the early one and the bell-only one; the email for "at the time".
    const later = new Date(at.getTime() + 1000);
    await sendDueReminders(later);
    expect([await mails(ahead.id), await mails(never.id), await mails(atTime.id), await mails(done.id)]).toEqual([1, 0, 1, 0]);
    expect([await notices(ahead.id), await notices(never.id), await notices(atTime.id), await notices(done.id)]).toEqual([2, 1, 1, 0]);
    const bell = await db.notification.findFirstOrThrow({ where: { entityType: "Reminder", entityId: never.id } });
    expect(bell).toMatchObject({ userId: techId, link: `/requests/${r.number}` });
    expect((await sendDueReminders(later)).reminders).toBe(0);

    // Past due, still open, still listed; completed ones only in their view.
    const open = (await myReminders(techId, { state: "open" })).map((x) => x.note);
    expect(open).toEqual(expect.arrayContaining([`${P}ahead`, `${P}bell only`, `${P}at the time`]));
    expect(open).not.toContain(`${P}done`);
    expect((await myReminders(techId, { state: "completed" })).map((x) => x.note)).toEqual([`${P}done`]);
  });

  it("ring again when moved, keep a past time that is not changed, and refuse a new past time", async () => {
    const at = new Date(Date.now() + hour);
    const r = await addReminder(techId, { note: `${P}move me`, remindAt: at });
    await sendDueReminders(new Date(at.getTime() + 1000));
    expect(await notices(r.id)).toBe(1);
    // Rewording keeps it handled.
    await db.reminder.update({ where: { id: r.id }, data: { remindAt: new Date(Date.now() - 60_000) } });
    const past = (await db.reminder.findUniqueOrThrow({ where: { id: r.id } })).remindAt;
    expect(await updateReminder(techId, r.id, { note: `${P}moved`, remindAt: past, emailBefore: null })).toBe(true);
    expect((await db.reminder.findUniqueOrThrow({ where: { id: r.id } })).sentAt).not.toBeNull();
    await expect(updateReminder(techId, r.id, { note: `${P}moved`, remindAt: new Date(Date.now() - hour), emailBefore: null })).rejects.toBeInstanceOf(ReminderError);
    expect(await updateReminder(otherId, r.id, { note: "x", remindAt: at, emailBefore: null })).toBe(false);
    // A new time and an email: both again.
    const next = new Date(Date.now() + 3 * hour);
    await updateReminder(techId, r.id, { note: `${P}moved`, remindAt: next, emailBefore: 30 });
    expect(await db.reminder.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ sentAt: null, emailedAt: null, emailAt: new Date(next.getTime() - 30 * 60_000) });
  });

  it("close reminders sent before this phase (the follow-up migration)", async () => {
    const sent = new Date(Date.now() - hour);
    const legacy = await db.reminder.create({ data: { userId: techId, note: `${P}legacy`, remindAt: sent, sentAt: sent, emailBefore: 0, emailAt: sent, emailedAt: sent } });
    const waiting = await addReminder(techId, { note: `${P}waiting`, remindAt: new Date(Date.now() + hour), emailBefore: 0 });
    const sql = readFileSync("prisma/migrations/20261020233000_phase42_close_sent_reminders/migration.sql", "utf8");
    await db.$executeRawUnsafe(sql.replace(/^--.*$/gm, ""));
    expect((await db.reminder.findUniqueOrThrow({ where: { id: legacy.id } })).completedAt).toEqual(sent);
    expect((await db.reminder.findUniqueOrThrow({ where: { id: waiting.id } })).completedAt).toBeNull();
  });

  it("read the form's choices", () => {
    expect(ReminderSchema.safeParse({ note: "x", remindAt: "2001-01-01T09:00" }).success).toBe(false);
    expect(ReminderEditSchema.safeParse({ note: "x", remindAt: "2001-01-01T09:00", emailBefore: "" }).data?.emailBefore).toBeNull();
    expect(ReminderEditSchema.safeParse({ note: "x", remindAt: "2001-01-01T09:00", emailBefore: "1440" }).data?.emailBefore).toBe(1440);
    expect(ReminderEditSchema.safeParse({ note: "x", remindAt: "2001-01-01T09:00", emailBefore: "7" }).success).toBe(false);
  });

  it("skip the bell for people on do not disturb", async () => {
    await db.user.update({ where: { id: otherId }, data: { notificationsPaused: true } });
    const at = new Date(Date.now() + hour);
    const r = await addReminder(otherId, { note: `${P}quiet`, remindAt: at });
    await sendDueReminders(new Date(at.getTime() + 1000));
    expect(await notices(r.id)).toBe(0);
    expect((await db.reminder.findUniqueOrThrow({ where: { id: r.id } })).sentAt).not.toBeNull();
  });
});

describe("announcements made from a request", () => {
  it("are kept with the request, noted in its history and point back to it", async () => {
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}New laptops`, requesterId }, actor, { source: "console" });
    const a = await addRecordAnnouncement(
      "request",
      r,
      { title: `${P}Laptops arrive Monday`, body: "Collect them at the desk.", access: "PUBLIC", isBanner: false, startsAt: new Date(), endsAt: null, typeId: null, priorityId: null },
      { id: actor.id!, name: actor.name! },
      [],
    );
    expect((await recordAnnouncements("request", r.id, { id: techId, userType: "TECHNICIAN" })).map((x) => x.id)).toEqual([a.id]);
    expect(await db.auditLog.count({ where: { entityType: "Request", entityId: r.id, action: "announcement.added" } })).toBe(1);
    const about = await announcementAbout(a);
    expect(about).toMatchObject({ href: `/requests/${r.number}`, title: `${P}New laptops` });
    expect(about?.ref).toMatch(new RegExp(`${r.number}$`));
  });
});
