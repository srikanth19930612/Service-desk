import { ConfirmButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { markAllNotificationsRead, openNotification } from "@/app/notifications-actions";
import { recentNotifications } from "@/lib/notifications";
import { formatDateTime } from "@/lib/time";

/** The person's recent notices, newest first. Opening one marks it read. */
export async function NotificationList({ userId, listPath }: { userId: string; listPath: string }) {
  const rows = await recentNotifications(userId, 100);
  const unread = rows.filter((r) => !r.readAt).length;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : "You are all caught up."}
        actions={unread ? <ConfirmButton action={markAllNotificationsRead.bind(null, listPath)} label="Mark all as read" variant="secondary" /> : null}
      />
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing yet. Updates about your work appear here as well as by email.</p>
      ) : (
        <Card className="divide-y divide-slate-100">
          {rows.map((n) => (
            <form key={n.id} action={openNotification.bind(null, n.id, listPath)}>
              <button type="submit" className={`block w-full px-4 py-3 text-left hover:bg-slate-50 ${n.readAt ? "" : "bg-indigo-50/50"}`}>
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className={`text-sm ${n.readAt ? "text-slate-700" : "font-semibold text-slate-900"}`}>
                    {n.readAt ? null : <span className="sr-only">Unread: </span>}
                    {n.title}
                  </span>
                  <span className="text-xs text-slate-500">{formatDateTime(n.createdAt)}</span>
                </span>
                {n.body ? <span className="mt-0.5 block text-sm text-slate-600">{n.body}</span> : null}
              </button>
            </form>
          ))}
        </Card>
      )}
    </div>
  );
}
