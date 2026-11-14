// A milestone's own page, as in the reference: Details, Tasks, Time sheet, Comments and History, with
// Edit, Close or Reopen, and Delete; its own files in the side panel (Phase 181).
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { ProjectComments } from "@/components/project-comments";
import { RecordAttachments } from "@/components/record-attachments";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MetaField, ModuleIcon, PropertiesPanel, PropRow, RecordScreen } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { HistoryTab, TimeSheetSummary } from "@/components/work-tabs";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectAccess, projectProgress, projectRef, seesMilestone, seesTask } from "@/lib/projects/service";
import { daysAgo } from "@/lib/time";
import { toggleMilestoneAction } from "../../../actions";
import { deleteMilestoneAction } from "../../../milestone-actions";

const TABS = [
  ["details", "Details"],
  ["tasks", "Tasks"],
  ["timesheet", "Time sheet"],
  ["comments", "Comments"],
  ["history", "History"],
] as const;
const HISTORY = { "milestone.created": "Milestone created", "milestone.updated": "Updated" };
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export default async function MilestonePage({ params, searchParams }: PageProps<"/projects/[id]/milestones/[milestoneId]">) {
  const user = await requireUser();
  const { id, milestoneId } = await params;
  const tab = String((await searchParams).tab ?? "details");
  const access = await projectAccess(user, id);
  const m = access
    ? await db.projectMilestone.findFirst({
        where: { id: milestoneId, projectId: id },
        include: {
          project: { select: { number: true, title: true } },
          owner: { select: { name: true } },
          status: { select: { name: true, color: true } },
          priority: { select: { name: true, color: true } },
          tasks: { orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }], include: { owner: { select: { name: true } } } },
        },
      })
    : null;
  // A role that sees only its own milestones does not reach anyone else's.
  if (!m || !access || !seesMilestone(access, user.id, m)) notFound();
  const tasks = m.tasks.filter((t) => seesTask(access, user.id, { ...t, milestone: { ownerId: m.ownerId } }));
  // Its place in the project's milestone order, as the project page numbers it (older data may have gaps).
  const position = (await db.projectMilestone.findMany({ where: { projectId: id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } })).findIndex((x) => x.id === m.id) + 1;
  const done = tasks.filter((t) => t.percent >= 100).length;
  const today = daysAgo(0);
  const base = `/projects/${id}/milestones/${m.id}`;
  const details: [string, string | number | null][] = [
    ["Owner", m.owner?.name ?? null],
    ["Priority", m.priority?.name ?? null],
    ["Schedule start", day(m.startDate)],
    ["Schedule end", day(m.dueDate)],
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
          {access.milestones.edit ? (
            <ActionGroup>
              <Link href={`${base}/edit`} className={groupItem}>
                Edit
              </Link>
            </ActionGroup>
          ) : null}
          {access.milestones.edit ? <ConfirmButton action={toggleMilestoneAction.bind(null, id, m.id)} label={m.done ? "Reopen" : "Close"} variant="secondary" /> : null}
        </>
      }
      menu={
        access.milestones.delete ? (
          <ActionsMenu>
            <ConfirmButton action={deleteMilestoneAction.bind(null, id, m.id)} label="Delete milestone" variant="menu" confirm="Delete this milestone with its comments and files? Its tasks stay on the project." />
          </ActionsMenu>
        ) : null
      }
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
            <PropRow label="Tasks">
              {done}/{tasks.length} · {projectProgress(tasks)}% completed
            </PropRow>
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
              <Td className={t.dueDate && t.dueDate < today && t.percent < 100 ? "text-red-700" : ""}>{day(t.dueDate) ?? "—"}</Td>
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
