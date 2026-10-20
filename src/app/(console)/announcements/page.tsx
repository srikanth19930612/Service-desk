import Link from "next/link";
import { HomeTabs } from "@/components/home-tabs";
import { ListScreen, listToolButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { BulkForm } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Table, Td } from "@/components/ui";
import { bulkDeleteAnnouncementsAction } from "@/app/announcement-actions";
import { ACCESS_LABEL, listConsoleAnnouncements } from "@/lib/announcements";
import { can, requireUser } from "@/lib/auth/session";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const FORM = "announcements-bulk";

/** The Home module's Announcements tab: the announcements running now that the viewer may read. */
export default async function AnnouncementsPage() {
  const user = await requireUser();
  const [rows, settings, itsm] = await Promise.all([listConsoleAnnouncements(user), getSetting("requests"), getSetting("itsm")]);
  const manage = can(user, "admin.portal", "manage");
  // What it was made from: the request, problem, change or release, read with one settings lookup.
  const madeFrom = (a: (typeof rows)[number]) =>
    a.request
      ? { label: "Request", ref: formatRef(a.request, settings), href: `/requests/${a.request.number}`, title: a.request.subject }
      : a.problem
        ? { label: "Problem", ref: `${itsm.problemPrefix}${a.problem.number}`, href: `/problems/${a.problem.number}`, title: a.problem.title }
        : a.change
          ? { label: "Change", ref: `${itsm.changePrefix}${a.change.number}`, href: `/changes/${a.change.number}`, title: a.change.title }
          : a.release
            ? { label: "Release", ref: `${itsm.releasePrefix}${a.release.number}`, href: `/releases/${a.release.number}`, title: a.release.title }
            : null;
  return (
    <ListScreen
      above={<HomeTabs />}
      selector={<ViewSelector title="All announcements" label="Announcement views" />}
      toolbar={
        manage ? (
          <div className="flex flex-wrap items-center gap-1">
            <Link href="/admin/announcements/new" className={listToolButton}>
              New announcement
            </Link>
            <button type="submit" form={FORM} name="op" value="delete" className={listToolButton}>
              Delete
            </button>
          </div>
        ) : null
      }
      paging={<Paging total={rows.length} page={1} size={Math.max(1, rows.length)} hrefFor={() => "/announcements"} />}
    >
      {manage ? <BulkForm id={FORM} action={bulkDeleteAnnouncementsAction} confirm={{ delete: "Delete the selected announcements?" }} /> : null}
      <Table flush head={[manage ? <SelectAll key="all" name="ids" form={FORM} label="Select all announcements" /> : "", "Announcement", "Module", "Access level", "Comments"]} empty="No announcements right now.">
        {rows.map((a) => {
          const from = madeFrom(a);
          const meta: [string, string][] = [
            ["Created by", a.createdBy?.name ?? "System"],
            ["Banner", a.isBanner ? "Yes" : "No"],
            ["Start date", formatDateTime(a.startsAt)],
            ["End date", a.endsAt ? formatDateTime(a.endsAt) : "-"],
            ["Priority", a.priority?.name ?? "-"],
            ["Announcement type", a.type?.name ?? "-"],
            ["Views", String(a.viewCount)],
            ["Following", a.followers.length ? "Yes" : "-"],
          ];
          return (
            <tr key={a.id}>
              <Td className="w-[1%]">{manage ? <input type="checkbox" form={FORM} name="ids" value={a.id} aria-label={`Select ${a.title}`} className="h-4 w-4 accent-indigo-600" /> : null}</Td>
              <Td className="md:max-w-0 md:w-full">
                <Link href={`/announcements/${a.id}`} className={rowTitleLink}>
                  {a.title}
                </Link>
                <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[0.8rem] text-sd-muted">
                  {meta.map(([label, value]) => (
                    <span key={label} className="whitespace-nowrap">
                      {label}: <span className="text-sd-text">{value}</span>
                    </span>
                  ))}
                </p>
              </Td>
              <Td className="whitespace-nowrap">
                {from ? (
                  <>
                    {from.label}{" "}
                    <Link href={from.href} title={from.title} className="text-indigo-700 hover:underline">
                      {from.ref}
                    </Link>
                  </>
                ) : (
                  "-"
                )}
              </Td>
              <Td className="whitespace-nowrap">{ACCESS_LABEL[a.access]}</Td>
              <Td className="tabular-nums">{a._count.comments}</Td>
            </tr>
          );
        })}
      </Table>
    </ListScreen>
  );
}
