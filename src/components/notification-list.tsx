import { ConfirmButton } from "@/components/action-form";
import { ListScreen, Paging, ViewSelector } from "@/components/screens";
import { cx } from "@/components/ui";
import { deleteReadNotifications, markAllNotificationsRead, openNotification, toggleDoNotDisturb } from "@/app/notifications-actions";
import { db } from "@/lib/db";
import { recentNotifications } from "@/lib/notifications";
import { formatDateTime } from "@/lib/time";

/** The person's recent notices, newest first, as a list screen. Opening one marks it read. */
export async function NotificationList({ userId, listPath }: { userId: string; listPath: string }) {
  const [rows, me] = await Promise.all([recentNotifications(userId, 100), db.user.findUnique({ where: { id: userId }, select: { notificationsPaused: true } })]);
  const unread = rows.filter((r) => !r.readAt).length;
  const paused = me?.notificationsPaused ?? false;
  return (
    <ListScreen
      selector={<ViewSelector title="Notifications" label="Notification views" />}
      toolbar={
        <>
          {unread ? <ConfirmButton action={markAllNotificationsRead.bind(null, listPath)} label="Mark all as read" variant="tool" /> : null}
          {rows.length > unread ? <ConfirmButton action={deleteReadNotifications.bind(null, listPath)} label="Delete all read" variant="tool" confirm="Delete every notice you have read?" /> : null}
          <ConfirmButton action={toggleDoNotDisturb.bind(null, listPath)} label={paused ? "Turn off do not disturb" : "Do not disturb"} variant="tool" />
        </>
      }
      paging={<Paging total={rows.length} page={1} size={Math.max(1, rows.length)} hrefFor={() => listPath} />}
    >
      <p className="px-4 pb-2 text-[0.8rem] text-sd-muted md:px-6">
        {unread ? `${unread} unread.` : "You are all caught up."}
        {paused ? " Do not disturb is on: new notices are not added here (emails still arrive)." : ""}
      </p>
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-[0.8667rem] text-sd-muted md:px-6">Nothing yet. Updates about your work appear here as well as by email.</p>
      ) : (
        <ul className="border-t border-sd-border">
          {rows.map((n) => (
            <li key={n.id} className="border-b border-sd-border">
              <form action={openNotification.bind(null, n.id, listPath)}>
                <button type="submit" className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-slate-50 md:px-6">
                  <span aria-hidden className={cx("mt-[0.4rem] h-[6px] w-[6px] shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-indigo-600")} />
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className={cx("block text-[0.8667rem]", n.readAt ? "text-sd-text" : "font-semibold text-sd-title")}>
                      {n.readAt ? null : <span className="sr-only">Unread: </span>}
                      {n.title}
                    </span>
                    {n.body ? <span className="mt-0.5 block text-[0.8rem] text-sd-muted">{n.body}</span> : null}
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[0.8rem] text-sd-muted">{formatDateTime(n.createdAt)}</span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </ListScreen>
  );
}
