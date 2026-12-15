import Link from "next/link";
import { FollowButton } from "@/components/announcement-discussion";
import { ListScreen, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { listPortalAnnouncements } from "@/lib/announcements";
import { formatDateTime } from "@/lib/time";

/**
 * The announcements running now that the requester may read; each opens on its own page, and is
 * followed or unfollowed from its row (Phase 351), as in the reference.
 */
export default async function PortalAnnouncements() {
  const user = await requireUser();
  const rows = await listPortalAnnouncements(user);
  return (
    <ListScreen
      selector={<ViewSelector title="Announcements" label="Announcement views" />}
      paging={<Paging total={rows.length} page={1} size={Math.max(1, rows.length)} hrefFor={() => "/portal/announcements"} />}
    >
      <Table flush head={["Title", "Type", "Starts", "Ends", "Follow"]} empty="No announcements right now.">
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
            <Td>
              <div className="flex justify-start">
                <FollowButton id={a.id} where="portal" following={a.followers.length > 0} title={a.title} />
              </div>
            </Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
