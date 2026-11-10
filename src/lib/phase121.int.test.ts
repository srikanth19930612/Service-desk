// Phase 121: a mail to several people goes out once per date format and time zone among them,
// each copy showing its dates the way its readers chose on My account; people without a choice,
// and addresses of nobody known, share the organisation's copy, which carries the cc.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setDateTimeFormat } from "@/lib/date-format";
import { groupByPersonal } from "@/lib/mail/personal";
import { addRecordAnnouncement } from "@/lib/record-announcements";
import { createRelease } from "@/lib/releases/service";
import { notifyRequest, NOTIFY_INCLUDE } from "@/lib/requests/notify";
import { createRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p121.int.test";
const P = "INTP121 ";
let requester: Actor;
let ownEmail = "";
let tokyoEmail = "";
let plainEmail = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { subject: { contains: P } }] } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  const releases = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: releases.map((r) => r.id) } } });
  await db.release.deleteMany({ where: { id: { in: releases.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `req${MARK}`, name: "P121 Requester" } });
  requester = { id: u.id, name: u.name, type: "user" };
  ownEmail = (await db.user.create({ data: { email: `own${MARK}`, name: "P121 Own", userType: "TECHNICIAN", dateTimeFormat: "yyyy-MM-dd HH:mm:ss" } })).email;
  tokyoEmail = (await db.user.create({ data: { email: `tokyo${MARK}`, name: "P121 Tokyo", userType: "TECHNICIAN", dateTimeFormat: "yyyy-MM-dd HH:mm:ss", timeZone: "Asia/Tokyo" } })).email;
  plainEmail = (await db.user.create({ data: { email: `plain${MARK}`, name: "P121 Plain", userType: "TECHNICIAN" } })).email;
});

afterAll(async () => {
  setDateTimeFormat("default");
  await cleanup();
  await db.$disconnect();
});

describe("a mail to several people", () => {
  it("groups the readers by their own format and zone, the organisation's first", async () => {
    const groups = await groupByPersonal(db, [plainEmail, ownEmail, `nobody${MARK}`, tokyoEmail, ownEmail.toUpperCase()]);
    expect(groups.map((g) => [g.person, g.to])).toEqual([
      [null, [plainEmail, `nobody${MARK}`]],
      [{ dateTimeFormat: "yyyy-MM-dd HH:mm:ss", timeZone: null }, [ownEmail]],
      [{ dateTimeFormat: "yyyy-MM-dd HH:mm:ss", timeZone: "Asia/Tokyo" }, [tokyoEmail]],
    ]);
    expect(await groupByPersonal(db, [null, ""])).toEqual([]);
  });

  it("about a request goes out once per group, the due date in each one's format and zone", async () => {
    setDateTimeFormat("dd-MM-yyyy HH:mm:ss");
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Due`, requesterId: requester.id! }, requester);
    const due = new Date("2026-11-20T01:30:00Z");
    await db.request.update({ where: { id: r.id }, data: { resolutionDueAt: due } });
    const full = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: NOTIFY_INCLUDE });
    const settings = await (await import("@/lib/settings")).getSetting("requests");
    const sent = await notifyRequest(db, "request.updated.followers", full, [plainEmail, ownEmail, tokyoEmail], settings, {}, {
      cc: [`cc${MARK}`],
      overrideSubject: `${P}Due {{request.dueBy}}`,
      overrideBody: "Due {{request.dueBy}}.",
    });
    expect(sent.sort()).toEqual([plainEmail, ownEmail, tokyoEmail].sort());
    const mails = await db.emailMessage.findMany({ where: { entityId: r.id, subject: { startsWith: `${P}Due` } }, orderBy: { createdAt: "asc" } });
    expect(mails).toHaveLength(3);
    const byTo = (email: string) => mails.find((m) => m.toAddresses.includes(email))!;
    expect(byTo(plainEmail).textBody).toMatch(/^Due \d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}\.$/);
    expect(byTo(plainEmail).ccAddresses).toEqual([`cc${MARK}`]);
    expect(byTo(ownEmail).textBody).toMatch(/^Due 2026-11-\d{2} \d{2}:\d{2}:00\.$/);
    expect(byTo(ownEmail).ccAddresses).toEqual([]);
    // 01:30 UTC is 10:30 in Tokyo, whatever the organisation's zone.
    expect(byTo(tokyoEmail).textBody).toBe("Due 2026-11-20 10:30:00.");
  });

  it("about an announcement shows its window each reader's way", async () => {
    setDateTimeFormat("dd-MM-yyyy HH:mm:ss");
    const tech = (await db.user.findUniqueOrThrow({ where: { email: plainEmail } }));
    const actor = { id: tech.id, name: tech.name, type: "user" as const };
    const release = await createRelease({ title: `${P}Payroll` }, actor);
    await addRecordAnnouncement("release", release, { title: `${P}Window`, body: "Down for a while.", isBanner: false, startsAt: new Date("2026-11-20T01:30:00Z"), endsAt: null, access: "PUBLIC", typeId: null, priorityId: null }, actor, [plainEmail, tokyoEmail]);
    const mails = await db.emailMessage.findMany({ where: { subject: `Announcement: ${P}Window` } });
    expect(mails).toHaveLength(2);
    expect(mails.find((m) => m.toAddresses.includes(plainEmail))!.textBody).toMatch(/From \d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}\./);
    expect(mails.find((m) => m.toAddresses.includes(tokyoEmail))!.textBody).toContain("From 2026-11-20 10:30:00.");
  });
});
