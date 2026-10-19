import Link from "next/link";
import { HomeTabs } from "@/components/home-tabs";
import { ListScreen, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { listConsoleAnnouncements } from "@/lib/announcements";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/time";

/** The Home module's Announcements tab: every announcement running now. */
export default async function AnnouncementsPage() {
  const user = await requireUser();
  const rows = await listConsoleAnnouncements(user);
  return (
    <ListScreen
      above={<HomeTabs />}
      selector={<ViewSelector title="Announcements" label="Announcement views" />}
      paging={<Paging total={rows.length} page={1} size={Math.max(1, rows.length)} hrefFor={() => "/announcements"} />}
    >
      <Table flush head={["Title", "Type", "Starts", "Ends"]} empty="No announcements right now.">
        {rows.map((a) => (
          <tr key={a.id}>
            <Td>
              <Link href={`/announcements/${a.id}`} className={rowTitleLink}>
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
