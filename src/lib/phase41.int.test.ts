// Phase 41: reminders and announcements on problems, changes and releases.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readEmailTo } from "@/lib/announcement-form";
import { createChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { addRecordAnnouncement, announcementAbout, deleteRecordAnnouncement, recordAnnouncements } from "@/lib/record-announcements";
import { createRelease } from "@/lib/releases/service";
import { addReminder, myReminders, sendDueReminders } from "@/lib/reminders";

const MARK = "@p41.int.test";
const P = "INTP41 ";
let tech: { id: string; name: string; type: "user" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ subject: { contains: P } }, { toAddresses: { has: `watcher${MARK}` } }] } });
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: changes.map((c) => c.id) } } });
  await db.change.deleteMany({ where: { id: { in: changes.map((c) => c.id) } } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: releases.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P41 Tech", userType: "TECHNICIAN" } });
  tech = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("reminders about changes and releases", () => {
  it("are listed on the record and email a link to it", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Rotate keys`, workflowId: standard }, tech, { canChooseWorkflow: true });
    const release = await createRelease({ title: `${P}Payroll 6` }, tech);
    const soon = new Date(Date.now() + 120_000);
    await addReminder(tech.id, { note: `${P}check the change`, remindAt: soon, emailBefore: 0 }, null, null, { changeId: change.id });
    await addReminder(tech.id, { note: `${P}check the release`, remindAt: soon }, null, null, { releaseId: release.id });
    expect((await myReminders(tech.id, { changeId: change.id })).map((r) => r.change?.number)).toEqual([change.number]);
    expect((await myReminders(tech.id, { releaseId: release.id })).map((r) => r.release?.number)).toEqual([release.number]);

    await sendDueReminders(new Date(Date.now() + 180_000));
    const mail = await db.emailMessage.findFirst({ where: { subject: { contains: `${P}check the change` } } });
    expect(mail?.textBody).toContain(`/changes/${change.number}`);
  });
});

describe("announcements made from a record", () => {
  it("are kept with the record, noted in its history, emailed, and point back to it", async () => {
    const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
    const { change } = await createChange({ title: `${P}Mail outage`, workflowId: standard }, tech, { canChooseWorkflow: true });
    const a = await addRecordAnnouncement(
      "change",
      change,
      { title: `${P}Mail down tonight`, body: "22:00 to 23:00.", access: "PUBLIC", isBanner: false, startsAt: new Date(), endsAt: null, typeId: null, priorityId: null },
      tech,
      [`watcher${MARK}`],
    );
    expect((await recordAnnouncements("change", change.id, { id: tech.id, userType: "TECHNICIAN" })).map((x) => x.id)).toEqual([a.id]);
    expect(await db.auditLog.count({ where: { entityId: change.id, action: "announcement.added" } })).toBe(1);
    expect(await db.emailMessage.count({ where: { toAddresses: { has: `watcher${MARK}` }, subject: { contains: `${P}Mail down tonight` } } })).toBe(1);
    expect(await announcementAbout(a)).toMatchObject({ href: `/changes/${change.number}`, title: `${P}Mail outage` });

    await deleteRecordAnnouncement("change", change.id, a.id, tech);
    expect(await recordAnnouncements("change", change.id, { id: tech.id, userType: "TECHNICIAN" })).toEqual([]);
  });

  it("check the addresses to email", () => {
    expect(readEmailTo("a@x.test, b@x.test;A@X.test")).toEqual({ emails: ["a@x.test", "b@x.test"] });
    expect(readEmailTo("not-an-address").error).toMatch(/not an email address/);
    expect(readEmailTo("")).toEqual({ emails: [] });
  });
});
