import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { ListScreen, Paging, ViewSelector } from "@/components/screens";
import { Table, Td } from "@/components/ui";
import { deleteReminderAction } from "@/app/(console)/reminders/actions";
import { requireUser } from "@/lib/auth/session";
import { myReminders } from "@/lib/reminders";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 25;

/** The requester's waiting reminders, set from their requests. */
export default async function PortalReminders({ searchParams }: PageProps<"/portal/reminders">) {
  const user = await requireUser();
  if (!(await getSetting("portal")).requesterReminders) notFound();
  const sp = await searchParams;
  const [all, settings] = await Promise.all([myReminders(user.id, { take: 200 }), getSetting("requests")]);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const page = Math.min(pages, pageNumber(sp.page));
  const rows = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <ListScreen
      selector={<ViewSelector title="My reminders" label="Reminder views" />}
      paging={<Paging total={all.length} page={page} size={PAGE_SIZE} hrefFor={(n) => `/portal/reminders?page=${n}`} />}
      below={<p className="text-[0.8rem] text-sd-muted">We email you at the time you chose. Set them from one of your requests.</p>}
    >
      <Table flush head={["Summary", "Date", "Request", <span key="remove" className="sr-only">Remove</span>]} empty="No reminders waiting.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td className="break-words">{r.note}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(r.remindAt)}</Td>
            <Td className="whitespace-nowrap">
              {r.request ? (
                <Link href={`/portal/requests/${r.request.number}`} title={r.request.subject} className="text-indigo-700 hover:underline">
                  {formatRef(r.request, settings)}
                </Link>
              ) : (
                "—"
              )}
            </Td>
            <Td className="w-24 py-2">
              <ConfirmButton action={deleteReminderAction.bind(null, r.id)} label="Remove" variant="ghost" />
            </Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
