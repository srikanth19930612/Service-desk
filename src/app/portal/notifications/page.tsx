import { NotificationList } from "@/components/notification-list";
import { requireUser } from "@/lib/auth/session";

export default async function PortalNotificationsPage() {
  const user = await requireUser();
  return <NotificationList userId={user.id} listPath="/portal/notifications" />;
}
