import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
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
    <div className="space-y-4">
      <PageHeader
        title="Activities"
        description="Standalone team activities, and tasks on requests, problems, changes, releases and projects you can see, soonest due first."
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/scheduler" variant="secondary">
              Scheduler
            </ButtonLink>
            <ButtonLink href="/timesheets" variant="secondary">
              My timesheet
            </ButtonLink>
            <ButtonLink href="/reminders" variant="secondary">
              My reminders
            </ButtonLink>
            <ButtonLink href="/activities/new">New activity</ButtonLink>
          </div>
        }
      />
      <nav aria-label="Task views" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={`/activities?view=${v.key}`}
            aria-current={v.key === view.key ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${v.key === view.key ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-300 text-slate-700 hover:bg-slate-50"}`}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      <Table head={["Task", "On", "Status", "Owner", "Due"]} empty="No tasks here.">
        {rows.map((t) => (
          <tr key={`${t.module}-${t.id}`}>
            <Td className="font-medium">
              {t.module === "Activity" ? (
                <Link href={t.href} className="text-indigo-700 hover:underline">
                  {t.title}
                </Link>
              ) : (
                t.title
              )}
            </Td>
            <Td>
              {t.module === "Activity" ? (
                <span className="text-slate-500">Standalone activity</span>
              ) : (
                <Link href={t.href} className="text-indigo-700 hover:underline">
                  <span className="text-slate-500">{t.ref}</span> {t.parentTitle}
                </Link>
              )}
            </Td>
            <Td>
              <Badge>{TASK_STATUS_LABEL[t.status] ?? t.status}</Badge>
            </Td>
            <Td>{t.owner ?? "—"}</Td>
            <Td className={t.overdue ? "font-medium text-red-700" : ""}>{t.dueAt ? formatDateTime(t.dueAt) : "—"}</Td>
          </tr>
        ))}
      </Table>
      {more ? <p className="text-sm text-slate-500">Showing the first 200. Open a record to see the rest of its tasks.</p> : null}
    </div>
  );
}
