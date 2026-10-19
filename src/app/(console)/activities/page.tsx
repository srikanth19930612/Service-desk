import Link from "next/link";
import { ListScreen, listToolButton, NewSplitButton, rowTitleLink, ViewSelector } from "@/components/screens";
import { cx, Table, Td } from "@/components/ui";
import { TASK_STATUS_LABEL } from "@/lib/activities";
import { requireUser } from "@/lib/auth/session";
import { listTasks, type TaskFilter } from "@/lib/my-tasks";
import { formatDateTime } from "@/lib/time";

const VIEWS: { key: string; label: string; filter: TaskFilter }[] = [
  { key: "mine", label: "My open tasks", filter: { who: "mine", open: true } },
  { key: "all", label: "All open tasks", filter: { who: "all", open: true } },
  { key: "mine-any", label: "All my tasks", filter: { who: "mine", open: false } },
];

export default async function ActivitiesPage({ searchParams }: PageProps<"/activities">) {
  const user = await requireUser();
  const sp = await searchParams;
  const view = VIEWS.find((v) => v.key === sp.view) ?? VIEWS[0];
  const { rows, more } = await listTasks(user, view.filter);
  return (
    <ListScreen
      selector={<ViewSelector title="Activities" label="Activity views" />}
      right={
        <>
          <Link href="/scheduler" className={listToolButton}>
            Scheduler
          </Link>
          <Link href="/timesheets" className={listToolButton}>
            My timesheet
          </Link>
          <Link href="/reminders" className={listToolButton}>
            My reminders
          </Link>
        </>
      }
      toolbar={
        <>
          <NewSplitButton href="/activities/new" label="New activity" />
          <nav aria-label="Task views" className="inline-flex h-[1.6667rem] items-stretch divide-x divide-sd-input rounded border border-sd-input bg-white text-[0.8rem]">
            {VIEWS.map((v, i) => (
              <Link
                key={v.key}
                href={`/activities?view=${v.key}`}
                aria-current={v.key === view.key ? "page" : undefined}
                className={cx(
                  "inline-flex items-center whitespace-nowrap px-2.5",
                  i === 0 && "rounded-l-[3px]",
                  i === VIEWS.length - 1 && "rounded-r-[3px]",
                  v.key === view.key ? "bg-indigo-50 text-indigo-700" : "text-sd-text hover:bg-slate-50",
                )}
              >
                {v.label}
              </Link>
            ))}
          </nav>
        </>
      }
      below={more ? <p className="text-[0.8667rem] text-sd-muted">Showing the first 200. Open a record to see the rest of its tasks.</p> : null}
    >
      <Table flush head={["Task", "On", "Status", "Owner", "Due"]} empty="No tasks here.">
        {rows.map((t) => (
          <tr key={`${t.module}-${t.id}`}>
            <Td>
              {t.module === "Activity" ? (
                <Link href={t.href} className={rowTitleLink}>
                  {t.title}
                </Link>
              ) : (
                <span className="text-[0.9333rem] text-sd-title">{t.title}</span>
              )}
            </Td>
            <Td>
              {t.module === "Activity" ? (
                <span className="text-sd-muted">Standalone activity</span>
              ) : (
                <Link href={t.href} className="text-indigo-700 hover:underline">
                  <span className="text-sd-label">{t.ref}</span> {t.parentTitle}
                </Link>
              )}
            </Td>
            <Td>{TASK_STATUS_LABEL[t.status] ?? t.status}</Td>
            <Td>{t.owner ?? "—"}</Td>
            <Td className={t.overdue ? "font-medium text-red-700" : ""}>{t.dueAt ? formatDateTime(t.dueAt) : "—"}</Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
