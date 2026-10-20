import Link from "next/link";
import { ConfirmButton } from "@/components/action-form";
import { HomeTabs } from "@/components/home-tabs";
import { ReminderForm } from "@/components/reminders";
import { listToolButton, ListScreen, Paging, ViewSelector } from "@/components/screens";
import { cx, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { myReminders } from "@/lib/reminders";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { deleteReminderAction } from "./actions";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 25;

/** The Home module's Reminders tab: the person's waiting reminders as a list. */
export default async function RemindersPage({ searchParams }: PageProps<"/reminders">) {
  const user = await requireUser();
  const sp = await searchParams;
  const [all, settings, itsm] = await Promise.all([myReminders(user.id, { take: 200 }), getSetting("requests"), getSetting("itsm")]);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const page = Math.min(pages, pageNumber(sp.page));
  const rows = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <ListScreen
      above={<HomeTabs />}
      selector={<ViewSelector title="My reminders" label="Reminder views" />}
      toolbar={
        <details className="relative">
          <summary className={cx(listToolButton, "cursor-pointer list-none")}>New reminder</summary>
          <div className="absolute left-0 top-full z-30 mt-1 w-80 rounded-md border border-sd-border bg-white p-3 shadow-lg">
            <ReminderForm />
          </div>
        </details>
      }
      paging={<Paging total={all.length} page={page} size={PAGE_SIZE} hrefFor={(n) => `/reminders?page=${n}`} />}
      below={<p className="text-[0.8rem] text-sd-muted">You get an email and a notice when each one is due. Only you see your reminders.</p>}
    >
      <Table flush head={["Summary", "Date", "Module", "Link", <span key="remove" className="sr-only">Remove</span>]} empty="No reminders waiting.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td className="break-words">{r.note}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(r.remindAt)}</Td>
            <Td>{r.request ? (r.request.kind === "INCIDENT" ? "Incident" : "Service request") : r.problem ? "Problem" : r.change ? "Change" : r.release ? "Release" : "—"}</Td>
            <Td className="whitespace-nowrap">
              {r.request ? (
                <Link href={`/requests/${r.request.number}`} title={r.request.subject} className="text-indigo-700 hover:underline">
                  {formatRef(r.request, settings)}
                </Link>
              ) : r.problem ? (
                <Link href={`/problems/${r.problem.number}`} title={r.problem.title} className="text-indigo-700 hover:underline">
                  {`${itsm.problemPrefix}${r.problem.number}`}
                </Link>
              ) : r.change ? (
                <Link href={`/changes/${r.change.number}`} title={r.change.title} className="text-indigo-700 hover:underline">
                  {`${itsm.changePrefix}${r.change.number}`}
                </Link>
              ) : r.release ? (
                <Link href={`/releases/${r.release.number}`} title={r.release.title} className="text-indigo-700 hover:underline">
                  {`${itsm.releasePrefix}${r.release.number}`}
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
