// Reminders before asset warranties and software licences end: one email listing what ends
// soon, sent once per end date (a changed date is reminded again). Run daily by the worker.
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Recipients: the chosen people, else every active technician who administers assets. */
async function recipients(userIds: string[]) {
  const where = userIds.length
    ? { id: { in: userIds } }
    : { roles: { some: { role: { permissions: { some: { module: "admin.assets" } } } } } };
  const users = await db.user.findMany({ where: { ...where, isActive: true, userType: "TECHNICIAN" }, select: { email: true } });
  return users.map((u) => u.email);
}

export async function sendExpiryReminders(now = new Date()) {
  const settings = await getSetting("assets");
  if (settings.expiryReminderDays === 0) return { assets: 0, licences: 0, skipped: "reminders are off" };
  const horizon = new Date(now.getTime() + settings.expiryReminderDays * 86_400_000);
  const window = { gte: now, lte: horizon };

  // Claim each item first, so two workers never remind about the same date twice.
  const assets: { id: string; name: string; tag: string; warrantyExpiry: Date }[] = [];
  for (const a of await db.asset.findMany({
    where: { isDeleted: false, warrantyExpiry: window, state: { systemKey: { not: "disposed" } } },
    select: { id: true, name: true, tag: true, warrantyExpiry: true, warrantyRemindedFor: true },
    orderBy: { warrantyExpiry: "asc" },
  })) {
    const end = a.warrantyExpiry!;
    if (a.warrantyRemindedFor?.getTime() === end.getTime()) continue;
    const claim = await db.asset.updateMany({ where: { id: a.id, OR: [{ warrantyRemindedFor: null }, { warrantyRemindedFor: { not: end } }] }, data: { warrantyRemindedFor: end } });
    if (claim.count === 1) assets.push({ id: a.id, name: a.name, tag: a.tag, warrantyExpiry: end });
  }
  const licences: { id: string; name: string; software: string; expiresAt: Date }[] = [];
  for (const l of await db.softwareLicense.findMany({
    where: { expiresAt: window },
    select: { id: true, name: true, expiresAt: true, remindedForExpiry: true, software: { select: { name: true } } },
    orderBy: { expiresAt: "asc" },
  })) {
    const end = l.expiresAt!;
    if (l.remindedForExpiry?.getTime() === end.getTime()) continue;
    const claim = await db.softwareLicense.updateMany({ where: { id: l.id, OR: [{ remindedForExpiry: null }, { remindedForExpiry: { not: end } }] }, data: { remindedForExpiry: end } });
    if (claim.count === 1) licences.push({ id: l.id, name: l.name, software: l.software.name, expiresAt: end });
  }
  if (!assets.length && !licences.length) return { assets: 0, licences: 0 };

  const to = await recipients(settings.expiryNotifyUserIds);
  if (!to.length) return { assets: assets.length, licences: licences.length, skipped: "no recipients" };
  const lines = [
    `These end within the next ${settings.expiryReminderDays} days:`,
    ...assets.map((a) => `Warranty: ${a.tag} ${a.name}, ends ${day(a.warrantyExpiry)}.`),
    ...licences.map((l) => `Licence: ${l.software}, ${l.name}, ends ${day(l.expiresAt)}.`),
    "Renew what is still needed, or plan the replacement.",
  ];
  const url = `${appUrl()}/assets`;
  await enqueueEmail({
    to,
    subject: `Ending soon: ${[assets.length ? `${assets.length} warrant${assets.length === 1 ? "y" : "ies"}` : "", licences.length ? `${licences.length} licence${licences.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ")}`,
    text: `${lines.join("\n")}\n\n${url}`,
    html: renderEmailHtml("Warranties and licences ending soon", lines, { label: "Open assets", url }),
    entityType: "AssetReminder",
    entityId: day(now),
  });
  return { assets: assets.length, licences: licences.length };
}
