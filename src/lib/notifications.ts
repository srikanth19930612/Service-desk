// In-app notifications (the bell). Every email the desk sends to a known, active person also
// leaves a notice for them, created in the same transaction as the email.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { notificationPurgeWhere, retentionSettings } from "@/lib/retention";
import { safeLocalPath } from "@/lib/safe-redirect";
import { noticeBody, noticeLink } from "./notification-text";

type Tx = Prisma.TransactionClient | typeof db;

/** Emails that are not news for the bell: sign-in and password links. */
const SKIP_ENTITY_TYPES = new Set(["User"]);

export async function noticesForEmail(
  tx: Tx,
  email: { to: string[]; subject: string; text: string; entityType?: string | null; entityId?: string | null },
  appUrl: string,
) {
  if (email.entityType && SKIP_ENTITY_TYPES.has(email.entityType)) return 0;
  // People on "do not disturb" get the email only.
  const users = await tx.user.findMany({ where: { email: { in: email.to }, isActive: true, notificationsPaused: false }, select: { id: true } });
  if (users.length === 0) return 0;
  const link = noticeLink(email.text, appUrl);
  const body = noticeBody(email.text);
  const { count } = await tx.notification.createMany({
    data: users.map((u) => ({
      userId: u.id,
      title: email.subject.slice(0, 300),
      body,
      link,
      entityType: email.entityType ?? null,
      entityId: email.entityId ?? null,
    })),
  });
  return count;
}

/**
 * A notice for one person without an email (a reminder set to "never" email). Skipped for
 * inactive people and people on "do not disturb"; the link must be a path on this site.
 */
export async function noticeFor(tx: Tx, userId: string, notice: { title: string; body?: string | null; link?: string | null; entityType?: string | null; entityId?: string | null }) {
  const user = await tx.user.findFirst({ where: { id: userId, isActive: true, notificationsPaused: false }, select: { id: true } });
  if (!user) return false;
  const link = notice.link ? safeLocalPath(notice.link) : null;
  await tx.notification.create({
    data: {
      userId,
      title: notice.title.slice(0, 300),
      body: notice.body ? notice.body.slice(0, 300) : null,
      link,
      entityType: notice.entityType ?? null,
      entityId: notice.entityId ?? null,
    },
  });
  return true;
}

export const unreadCount = (userId: string) => db.notification.count({ where: { userId, readAt: null } });

export const recentNotifications = (userId: string, take = 50) =>
  db.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take });

/** Marks one of the user's own notices read; returns its link (or null). */
export async function markRead(userId: string, id: string) {
  const n = await db.notification.findFirst({ where: { id, userId }, select: { link: true } });
  if (!n) return null;
  await db.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
  return n.link;
}

export const deleteRead = (userId: string) => db.notification.deleteMany({ where: { userId, readAt: { not: null } } });

export const markAllRead = (userId: string) => db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });

/** Worker housekeeping: read notices past their days, any past the longer limit (90 and 365 unless Setup > Data retention says otherwise, Phase 381). */
export async function purgeNotifications(now = new Date(), keep?: { notificationReadDays: number; notificationUnreadDays: number }) {
  const { count } = await db.notification.deleteMany({ where: notificationPurgeWhere(keep ?? (await retentionSettings()), now) });
  return count;
}
