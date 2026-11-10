import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { ACCESS_LABEL } from "@/lib/announcements";
import { formatDateTime } from "@/lib/time";

export default async function AnnouncementsAdmin() {
  await requireAdmin("admin.portal");
  const rows = await db.announcement.findMany({ orderBy: { startsAt: "desc" }, take: 200 });
  const now = new Date();
  return (
    <div>
      <PageHeader
        title="Announcements"
        description="Notices shown on the portal home page, e.g. planned outages."
        actions={<ButtonLink href="/admin/announcements/new">New announcement</ButtonLink>}
      />
      <Table head={["Title", "Access level", "From", "Until", "Views", ""]} empty="No announcements yet.">
        {rows.map((a) => {
          const live = a.startsAt <= now && (!a.endsAt || a.endsAt > now);
          return (
            <tr key={a.id} className="hover:bg-slate-50">
              <Td>
                <Link href={`/admin/announcements/${a.id}`} className="font-medium text-indigo-700 hover:underline">
                  {a.title}
                </Link>
              </Td>
              <Td>
                {ACCESS_LABEL[a.access]}
                {a.isBanner ? " · banner" : ""}
              </Td>
              <Td>{formatDateTime(a.startsAt)}</Td>
              <Td>{a.endsAt ? formatDateTime(a.endsAt) : "—"}</Td>
              <Td className="tabular-nums">{a.viewCount}</Td>
              <Td>{live ? <Badge color="#16a34a">Live</Badge> : a.startsAt > now ? <Badge color="#0ea5e9">Scheduled</Badge> : <Badge color="#94a3b8">Ended</Badge>}</Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
