// Reminders before asset warranties and software licences end (Setup > Notification rules >
// Asset): one email per rule listing what ends within its days, to the technicians picked on
// it, sent once per end date (a changed date is reminded again). Run daily by the worker.
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { NOTIFICATION_EVENTS, pickedFor } from "@/lib/requests/notification-events";

const day = (d: Date) => d.toISOString().slice(0, 10); // for the mails' keys; people read dayText
const DAY = 86_400_000;

/** The rule's days and picked technicians' addresses, or null when it is off or has no days. */
async function rule(event: string) {
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
  const row = await db.notificationTemplate.findUnique({ where: { event }, select: { enabled: true, recipients: true, leadDays: true } });
  if (!(row ? row.enabled : def.defaultEnabled !== false) || !row?.leadDays) return null;
  const users = await db.user.findMany({ where: { id: { in: pickedFor(def, row) }, isActive: true, userType: "TECHNICIAN" }, select: { email: true } });
  return { days: row.leadDays, to: users.map((u) => u.email) };
}

export async function sendExpiryReminders(now = new Date()) {
  const result = { assets: 0, licences: 0 };
  const warranty = await rule("asset.warranty.soon");
  if (warranty) {
    // Claim each item first, so two workers never remind about the same date twice.
    const lines: string[] = [];
    for (const a of await db.asset.findMany({
      where: { isDeleted: false, warrantyExpiry: { gte: now, lte: new Date(now.getTime() + warranty.days * DAY) }, state: { systemKey: { not: "disposed" } } },
      select: { id: true, name: true, tag: true, warrantyExpiry: true, warrantyRemindedFor: true },
      orderBy: { warrantyExpiry: "asc" },
    })) {
      const end = a.warrantyExpiry!;
      if (a.warrantyRemindedFor?.getTime() === end.getTime()) continue;
      const claim = await db.asset.updateMany({ where: { id: a.id, OR: [{ warrantyRemindedFor: null }, { warrantyRemindedFor: { not: end } }] }, data: { warrantyRemindedFor: end } });
      if (claim.count === 1) lines.push(`${a.tag} ${a.name}, warranty ends ${dayText(end)}.`);
    }
    result.assets = lines.length;
    if (lines.length && warranty.to.length) {
      await notifyEvent(db, "asset.warranty.soon", { "asset.days": String(warranty.days), "asset.lines": lines.join("\n") }, warranty.to, {
        entityType: "AssetReminder",
        entityId: `warranty-${day(now)}`,
        link: { label: "Open assets", url: `${appUrl()}/assets` },
      });
    }
  }
  const licence = await rule("asset.license.soon");
  if (licence) {
    const lines: string[] = [];
    for (const l of await db.softwareLicense.findMany({
      where: { expiresAt: { gte: now, lte: new Date(now.getTime() + licence.days * DAY) } },
      select: { id: true, name: true, expiresAt: true, remindedForExpiry: true, software: { select: { name: true } } },
      orderBy: { expiresAt: "asc" },
    })) {
      const end = l.expiresAt!;
      if (l.remindedForExpiry?.getTime() === end.getTime()) continue;
      const claim = await db.softwareLicense.updateMany({ where: { id: l.id, OR: [{ remindedForExpiry: null }, { remindedForExpiry: { not: end } }] }, data: { remindedForExpiry: end } });
      if (claim.count === 1) lines.push(`${l.software.name}, ${l.name}, ends ${dayText(end)}.`);
    }
    result.licences = lines.length;
    if (lines.length && licence.to.length) {
      await notifyEvent(db, "asset.license.soon", { "asset.days": String(licence.days), "asset.lines": lines.join("\n") }, licence.to, {
        entityType: "AssetReminder",
        entityId: `licence-${day(now)}`,
        link: { label: "Open software", url: `${appUrl()}/assets/software` },
      });
    }
  }
  return result;
}
