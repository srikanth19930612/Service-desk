import Link from "next/link";
import { Badge, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NOTIFICATION_EVENTS, NOTIFICATION_MODULES, type NotificationModule } from "@/lib/requests/notification-events";

export default async function NotificationsPage({ searchParams }: PageProps<"/admin/notifications">) {
  await requireAdmin("admin.automation");
  const sp = await searchParams;
  const mod = (Object.keys(NOTIFICATION_MODULES).includes(String(sp.module)) ? String(sp.module) : "request") as NotificationModule;
  const rows = await db.notificationTemplate.findMany();
  const events = NOTIFICATION_EVENTS.filter((e) => (e.module ?? "request") === mod);
  return (
    <div>
      <PageHeader title="Notification rules" description="Emails sent automatically when something happens. Switch each one on or off and edit its text." />
      <nav className="mb-3 flex flex-wrap gap-2 text-sm" aria-label="Modules">
        {(Object.keys(NOTIFICATION_MODULES) as NotificationModule[]).map((m) => (
          <Link key={m} href={m === "request" ? "/admin/notifications" : `/admin/notifications?module=${m}`} className={`rounded-md px-3 py-1 ${mod === m ? "bg-indigo-50 text-indigo-800" : "hover:bg-slate-100"}`}>
            {NOTIFICATION_MODULES[m]}
          </Link>
        ))}
      </nav>
      <Table head={["Event", "Sent to", "Subject", "Status"]}>
        {events.map((e) => {
          const row = rows.find((r) => r.event === e.event);
          return (
            <tr key={e.event} className="hover:bg-slate-50">
              <Td>
                <Link href={`/admin/notifications/${encodeURIComponent(e.event)}`} className="font-medium text-indigo-700 hover:underline">
                  {e.label}
                </Link>
              </Td>
              <Td>{e.audience}</Td>
              <Td className="text-slate-600">{row?.subject ?? e.subject}</Td>
              <Td>{row?.enabled === false ? <Badge color="#94a3b8">Off</Badge> : <Badge color="#16a34a">On</Badge>}</Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
