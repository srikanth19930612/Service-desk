// A milestone's own page, as in the reference: Details, Tasks, Time sheet, Comments and History, with
// Edit, Close or Reopen, and Delete; its own files in the side panel (Phase 181). Phase 184: the
// reference's Actions (Add task, Add task from template, Add comment), Previous and Next in the
// milestone order, and in the side panel its progress, the person's own tasks in it and the
// release it started, with Detach.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { ProjectComments } from "@/components/project-comments";
import { RecordAttachments } from "@/components/record-attachments";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MenuItem, MetaField, ModuleIcon, PrevNext, PropertiesPanel, PropRow, PropSection, RecordScreen } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { HistoryTab, TimeSheetSummary } from "@/components/work-tabs";
import { dayText } from "@/lib/history-values";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { scheduleNote } from "@/lib/projects/milestone-list";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { trashDays } from "@/lib/retention";
import { projectAccess, projectProgress, projectRef, seesMilestone, seesTask } from "@/lib/projects/service";
import { dayIn, myTaskCounts } from "@/lib/projects/summary";
import { releaseWhereFor } from "@/lib/releases/scope";
import { getSetting } from "@/lib/settings";
import { dayIsOver } from "@/lib/tasks/progress";
import { daysAgo, viewerTimeZone } from "@/lib/time";
import { toggleMilestoneAction } from "../../../actions";
import { deleteMilestoneAction, detachMilestoneReleaseAction } from "../../../milestone-actions";

const TABS = [
  ["details", "Details"],
  ["tasks", "Tasks"],
  ["timesheet", "Time sheet"],
  ["comments", "Comments"],
  ["history", "History"],
] as const;
const HISTORY = { "milestone.created": "Milestone created", "milestone.updated": "Updated" };
const day = (d: Date | null) => (d ? dayText(d) : null);

export default async function MilestonePage({ params, searchParams }: PageProps<"/projects/[id]/milestones/[milestoneId]">) {
  const user = await requireUser();
  const { id, milestoneId } = await params;
  const tab = String((await searchParams).tab ?? "details");
  const access = await projectAccess(user, id);
  const m = access
    ? await db.projectMilestone.findFirst({
        where: { id: milestoneId, projectId: id, ...LIVE_MILESTONE },
        include: {
          project: { select: { number: true, title: true } },
          owner: { select: { name: true } },
          status: { select: { name: true, color: true } },
          priority: { select: { name: true, color: true } },
          tasks: { where: LIVE_TASK, orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }], include: { owner: { select: { name: true } } } },
        },
      })
    : null;
  // A role that sees only its own milestones does not reach anyone else's.
  if (!m || !access || !seesMilestone(access, user.id, m)) notFound();
  const tasks = m.tasks.filter((t) => seesTask(access, user.id, { ...t, milestone: { ownerId: m.ownerId } }));
  // Its place in the project's milestone order, as the project page numbers it (older data may have gaps).
  const order = await db.projectMilestone.findMany({ where: { projectId: id, ...LIVE_MILESTONE }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, ownerId: true } });
  const position = order.findIndex((x) => x.id === m.id) + 1;
  // Previous and Next go through the milestones this person sees, in that order.
  const seen = order.filter((x) => seesMilestone(access, user.id, x));
  const at = seen.findIndex((x) => x.id === m.id);
  const [prevId, nextId] = [seen[at - 1]?.id ?? null, seen[at + 1]?.id ?? null];
  const done = tasks.filter((t) => t.percent >= 100).length;
  const today = daysAgo(0);
  const zone = viewerTimeZone();
  const progress = scheduleNote(m, dayIn(new Date(), zone), zone);
  const mine = myTaskCounts(tasks, user.id);
  // The releases this milestone started that the person may see (linked from the release's page).
  const relScope = releaseWhereFor(user, "view");
  const [releases, itsm] = await Promise.all([
    relScope ? db.releaseMilestoneLink.findMany({ where: { milestoneId: m.id, release: relScope }, orderBy: { createdAt: "asc" }, select: { release: { select: { id: true, number: true, title: true } } } }) : [],
    getSetting("itsm"),
  ]);
  const base = `/projects/${id}/milestones/${m.id}`;
  // The reference's Actions: a task for this milestone (by hand or from templates) and a comment on it.
  const addTask = access.tasks.add;
  const details: [string, string | number | null][] = [
    ["Owner", m.owner?.name ?? null],
    ["Priority", m.priority?.name ?? null],
    ["Schedule start", day(m.startDate)],
    ["Schedule end", day(m.dueDate)],
    // Actual times can be moments (a closing records when): the viewer's day, as the delay note reads it (Phase 191).
    ["Actual start", day(m.actualStart)],
    ["Actual end", day(m.actualEnd)],
    ["Estimated hours", m.estimatedHours],
    ["Actual hours", m.actualHours],
    ["Projected end", day(m.projectedEnd)],
  ];

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href={`/projects/${id}`} label="the project" />
          {/* Phase 197: the reference's Edit, Close and Delete Milestone, then Actions. */}
          {access.milestones.edit || access.milestones.delete ? (
            <ActionGroup>
              {access.milestones.edit ? (
                <Link href={`${base}/edit`} className={groupItem}>
                  Edit
                </Link>
              ) : null}
              {access.milestones.edit ? <ConfirmButton action={toggleMilestoneAction.bind(null, id, m.id)} label={m.done ? "Reopen" : "Close"} variant="group" /> : null}
              {access.milestones.delete ? (
                <ConfirmButton action={deleteMilestoneAction.bind(null, id, m.id)} label="Delete milestone" variant="group" confirm={`Move this milestone and its tasks to the trash? Dependencies between its tasks and other tasks, and its links to releases, are removed. It can be restored from Trashed milestones within ${await trashDays()} days.`} />
              ) : null}
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        <ActionsMenu>
          {addTask ? <MenuItem href={`/projects/${id}?tab=tasks&view=${encodeURIComponent(`m:${m.id}`)}#add-task`}>Add task</MenuItem> : null}
          {addTask ? <MenuItem href={`/projects/${id}/tasks/from-template?milestone=${m.id}`}>Add task from template</MenuItem> : null}
          <MenuItem href={`${base}?tab=comments#milestone-comments`}>Add comment</MenuItem>
        </ActionsMenu>
      }
      prevNext={<PrevNext prevHref={prevId ? `/projects/${id}/milestones/${prevId}` : null} nextHref={nextId ? `/projects/${id}/milestones/${nextId}` : null} noun="milestone" />}
      icon={<ModuleIcon module="project" size="lg" />}
      reference={`${await projectRef(m.project.number)} » Milestone`}
      title={m.title}
      meta={
        <MetaField label="Project">
          <Link href={`/projects/${id}`} className="text-indigo-700 hover:underline">
            {m.project.title}
          </Link>
        </MetaField>
      }
      tabs={TABS.map(([key, label]) => ({ key, label, href: `${base}?tab=${key}` }))}
      current={tab}
      aside={
        <>
          <PropertiesPanel>
            <PropRow label="Status">
              <Badge color={m.status.color ?? "#64748b"} shape="square">
                {m.status.name}
              </Badge>
            </PropRow>
            <PropRow label="Priority">
              {m.priority ? (
                <Badge color={m.priority.color} shape="square">
                  {m.priority.name}
                </Badge>
              ) : null}
            </PropRow>
            <PropRow label="Milestone order">{position}</PropRow>
            <PropRow label="Owner">{m.owner?.name}</PropRow>
            <PropRow label="Due date">{day(m.dueDate)}</PropRow>
            <PropRow label="Progress">{progress ? <span className={progress.late ? "text-red-700" : "text-green-700"}>{progress.text}</span> : null}</PropRow>
            <PropRow label="Tasks">
              {done}/{tasks.length} · {projectProgress(tasks)}% completed
            </PropRow>
          </PropertiesPanel>
          <PropertiesPanel
            title="My tasks"
            sections={
              <>
                <PropSection title="Associated project">
                  <Link href={`/projects/${id}`} className="text-sm text-indigo-700 hover:underline">
                    {m.project.title}
                  </Link>
                </PropSection>
                <PropSection title="Associated release">
                  {releases.length ? (
                    <ul aria-label="Associated releases" className="space-y-1.5 text-sm">
                      {releases.map(({ release: r }) => (
                        <li key={r.id} className="flex items-start justify-between gap-2">
                          <Link href={`/releases/${r.number}`} className="min-w-0 text-indigo-700 hover:underline">
                            {itsm.releasePrefix}
                            {r.number} {r.title}
                          </Link>
                          {access.milestones.edit ? (
                            <ConfirmButton action={detachMilestoneReleaseAction.bind(null, id, m.id, r.id)} label="Detach" variant="ghost" ariaLabel={`Detach ${itsm.releasePrefix}${r.number}`} confirm="Detach this release from the milestone?" />
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-sd-muted">None. A release links the milestones that started it on its own page.</p>
                  )}
                </PropSection>
              </>
            }
          >
            {/* The person's own tasks in this milestone. */}
            <dl className="grid grid-cols-3 gap-2 text-center">
              {(
                [
                  ["Total", mine.total],
                  ["Pending", mine.pending],
                  ["Completed", mine.completed],
                ] as const
              ).map(([label, n]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums text-slate-900">{n}</dd>
                </div>
              ))}
            </dl>
          </PropertiesPanel>
          {/* The milestone's own files; the project's stay on the project page. Closed milestones take files too. */}
          <RecordAttachments kind="milestone" recordId={m.id} canEdit={access.milestones.edit} />
        </>
      }
    >
      {tab === "tasks" ? (
        <Table head={["Task", "Owner", "Starts", "Due", "Done"]} empty="No tasks in this milestone.">
          {tasks.map((t) => (
            <tr key={t.id}>
              <Td>{t.title}</Td>
              <Td>{t.owner?.name ?? "—"}</Td>
              <Td>{day(t.startDate) ?? "—"}</Td>
              <Td className={t.dueDate && dayIsOver(t.dueDate, today, zone) && t.percent < 100 ? "text-red-700" : ""}>{day(t.dueDate) ?? "—"}</Td>
              <Td className="tabular-nums">{t.percent}%</Td>
            </tr>
          ))}
        </Table>
      ) : tab === "timesheet" ? (
        // Time logged on the milestone's tasks this person may see.
        <div className="space-y-4">
          <div className="flex justify-end">
            <Link href={`/print${base}/time-sheet`} className="text-sm text-indigo-700 hover:underline" target="_blank" rel="noopener">
              Export as PDF
            </Link>
          </div>
          <TimeSheetSummary where={{ projectTaskId: { in: tasks.map((t) => t.id) } }} />
        </div>
      ) : tab === "comments" ? (
        <ProjectComments projectId={id} milestoneId={m.id} readerId={user.id} access={access} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "ProjectMilestone", id: m.id }} labels={HISTORY} />
      ) : (
        <div className="space-y-4">
          <dl className="grid max-w-3xl gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label} className="flex gap-3">
                <dt className="w-32 shrink-0 text-slate-500">{label}</dt>
                <dd>{value ?? "—"}</dd>
              </div>
            ))}
          </dl>
          <section>
            <h2 className="text-sm font-semibold">Description</h2>
            <p className="mt-1 max-w-3xl text-sm whitespace-pre-wrap text-slate-700">{m.description ?? "No description."}</p>
          </section>
        </div>
      )}
    </RecordScreen>
  );
}
