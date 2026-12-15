import Link from "next/link";
import { ListScreen, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, ButtonLink, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { mayRaiseChanges, myChanges } from "@/lib/portal-changes";
import { pageNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { formatDate } from "@/lib/time";

const PAGE_SIZE = 25;

/**
 * Phase 364: the changes the signed-in person raised (they are the requester of), newest first.
 * Read by "requested by me" on the server; someone who may raise changes gets the button.
 */
export default async function PortalChanges({ searchParams }: PageProps<"/portal/changes">) {
  const user = await requireUser();
  const page = pageNumber((await searchParams).page);
  const [{ rows, total }, itsm] = await Promise.all([myChanges(user.id, { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }), getSetting("itsm")]);
  const mayRaise = mayRaiseChanges(user);
  return (
    <ListScreen
      selector={<ViewSelector title="My changes" label="Change views" />}
      right={mayRaise ? <ButtonLink href="/portal/changes/new">Raise a change</ButtonLink> : null}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/portal/changes?page=${n}`} noun="changes" />}
      below={<p className="text-[0.8rem] text-sd-muted">The changes you raised, and where each one stands. The service desk plans and carries them out.</p>}
    >
      <Table flush head={["Change", "Title", "Type", "Status", "Stage", "Raised on"]} empty={mayRaise ? "You have raised no changes yet." : "You have raised no changes."}>
        {rows.map((c) => (
          <tr key={c.id}>
            <Td className="whitespace-nowrap font-mono text-sd-ref">
              {itsm.changePrefix}
              {c.number}
            </Td>
            <Td>
              <Link href={`/portal/changes/${c.number}`} className={rowTitleLink}>
                {c.title}
              </Link>
            </Td>
            <Td>{c.changeType ? <Badge color={c.changeType.color}>{c.changeType.name}</Badge> : "—"}</Td>
            <Td>
              <Badge color={c.status.color}>{c.status.name}</Badge>
            </Td>
            <Td>{CHANGE_STAGE_LABEL[c.stage] ?? c.stage}</Td>
            <Td className="whitespace-nowrap">{formatDate(c.createdAt)}</Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
