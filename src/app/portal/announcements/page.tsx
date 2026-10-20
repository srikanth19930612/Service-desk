import Link from "next/link";
import { ListScreen, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";

/** The announcements running now that are shown to requesters; each opens on its own page. */
export default async function PortalAnnouncements() {
  await requireUser();
  const now = new Date();
  const rows = await db.announcement.findMany({
    where: { showToRequesters: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    orderBy: { startsAt: "desc" },
    include: { type: { select: { name: true, color: true } } },
  });
  return (
    <ListScreen
      selector={<ViewSelector title="Announcements" label="Announcement views" />}
      paging={<Paging total={rows.length} page={1} size={Math.max(1, rows.length)} hrefFor={() => "/portal/announcements"} />}
    >
      <Table flush head={["Title", "Type", "Starts", "Ends"]} empty="No announcements right now.">
        {rows.map((a) => (
          <tr key={a.id}>
            <Td>
              <Link href={`/portal/announcements/${a.id}`} className={rowTitleLink}>
                {a.title}
              </Link>
            </Td>
            <Td>{a.type ? <Badge color={a.type.color}>{a.type.name}</Badge> : "—"}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(a.startsAt)}</Td>
            <Td className="whitespace-nowrap">{a.endsAt ? formatDateTime(a.endsAt) : "—"}</Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
