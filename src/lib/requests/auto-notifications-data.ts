// Phase 239: a request's Auto notifications, read for its conversation (auto-notifications.ts says
// which mails they are). Server only.
import { db } from "@/lib/db";
import { groupAutoNotifications, NOT_AUTO_NOTIFICATION_EVENTS, type AutoNotification } from "./auto-notifications";

/** The notifications sent about a request by its rules, oldest first (the latest 500 mails at most). */
export async function requestAutoNotifications(requestId: string): Promise<AutoNotification[]> {
  const rows = await db.emailMessage.findMany({
    where: { direction: "OUTBOUND", entityType: "Request", entityId: requestId, notificationEvent: { not: null, notIn: NOT_AUTO_NOTIFICATION_EVENTS } },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { id: true, notificationEvent: true, subject: true, textBody: true, toAddresses: true, ccAddresses: true, createdAt: true },
  });
  return groupAutoNotifications(rows);
}
