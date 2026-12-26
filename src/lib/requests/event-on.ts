// Phase 443: whether a notification rule is switched on now, as the mails themselves work it out
// (a saved rule's own switch, else the event's default), so a page never promises a mail that is off.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { NOTIFICATION_EVENTS } from "./notification-events";

export async function eventIsOn(event: string, tx: Prisma.TransactionClient | typeof db = db): Promise<boolean> {
  const row = await tx.notificationTemplate.findUnique({ where: { event }, select: { enabled: true } });
  if (row) return row.enabled;
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  return Boolean(def) && def!.defaultEnabled !== false;
}