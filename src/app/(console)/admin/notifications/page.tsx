import Link from "next/link";
import { Badge, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";

export default async function NotificationsPage() {
  await requireAdmin("admin.automation");
  const rows = await db.notificationTemplate.findMany();
  return (
    <div>
      <PageHeader title="Notification templates" description="Emails sent automatically when something happens to a request." />
      <Table head={["Event", "Sent to", "Subject", "Status"]}>
        {NOTIFICATION_EVENTS.map((e) => {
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
