import { releaseWhereFor } from "@/lib/releases/scope";
import { linkProjectAction, unlinkProjectAction } from "../actions";
import { formatRef } from "@/lib/requests/ref";
import { changeWhereFor } from "@/lib/changes/scope";
import { requestWhereFor } from "@/lib/requests/scope";
import { moneyFormatter } from "@/lib/money";
import { totalCost } from "@/lib/costs";
import { RecordFieldValues } from "@/components/record-field-inputs";
import { trackView } from "@/lib/recent";
import { ResourceTable } from "@/components/resource-table";
import { resourceLoad } from "@/lib/projects/resources";
import { ResourceTimeline } from "@/components/resource-timeline";
import { resourcePlan } from "@/lib/projects/resource-plan-data";
import { barColour } from "@/lib/projects/resource-plan";
import { firstWeekday } from "@/lib/instance";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Gantt } from "@/components/gantt";
import { Badge, Card, Field, Input, Select, Table, Td } from "@/components/ui";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MenuItem, MetaChip, MetaField, ModuleIcon, PrevNext, PropertiesPanel, PropRow, PropSection, RecordScreen } from "@/components/screens";
import { Columns3, GanttChart, Users, Workflow } from "lucide-react";
import { SplitBar } from "@/components/charts";
import { TASK_STATUS_LABEL } from "@/lib/activities";
import { completedSplit, countBy, dayIn, dueSplit, myTaskCounts, percentOf, progressLabel, scheduleProgress } from "@/lib/projects/summary";
import { associationCounts } from "@/lib/projects/panel";
import { RecordBoard } from "@/components/record-board";
import { BOARD_GROUPS, BOARD_SORTS, BOARD_VIEWS, boardColumns, boardGroup, boardSort, boardView, inView, sortTasks, type BoardGroup, type BoardTask } from "@/lib/projects/board";
import { UserPicker } from "@/components/user-picker";
import { HistoryTab, NotesTab, TimeSheetSummary, TimeTab } from "@/components/work-tabs";
import { ProjectComments } from "@/components/project-comments";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { defaultMemberRoleId, projectAccess, projectNeighbours, projectProgress, projectRoleOptions, seesMilestone, seesTask } from "@/lib/projects/service";
import { getSetting } from "@/lib/settings";
import { daysAgo, viewerTimeZone } from "@/lib/time";
import {
  deleteTaskAction,
  memberAction,
  milestoneAction,
  milestoneOwnerAction,
  moveMilestoneAction,
  moveTaskAction,
  projectRuleAction,
  removeMemberAction,
  setProjectClosedAction,
  taskAction,
  toggleMilestoneAction,
  trashProjectAction,
} from "../actions";
import { RuleSwitch } from "@/components/rule-switch";
import { EXCLUSIVE, PROJECT_RULES, readRules, ruleLabel, type ProjectRules } from "@/lib/projects/rules";
import { ProjectTaskFields } from "@/components/project-task-fields";
import { PROJECT_HISTORY_LABELS } from "@/lib/projects/feeds";
import { recordFieldDefs } from "@/lib/record-fields";
import { defaultTaskLayout } from "@/lib/tasks/layout-store";
import { MilestonesTab } from "./milestones-tab";
import { RecordAttachments } from "@/components/record-attachments";

const TABS = [
  ["summary", "Summary"],
  ["plan", "Plan"],
  ["milestones", "Milestones"],
  ["tasks", "Tasks"],
  ["members", "Members"],
  ["resources", "Resources"],
  ["notes", "Notes"],
  ["time", "Time spent"],
  ["associations", "Associations"],
  ["comments", "Comments"],
  ["settings", "Settings"],
  ["history", "History"],
] as const;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
const HISTORY = PROJECT_HISTORY_LABELS;

export default async function ProjectPage({ params, searchParams }: PageProps<"/projects/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const tab = String(sp.tab ?? "plan");
  const access = await projectAccess(user, id);
  const p = access
    ? await db.project.findUnique({
        where: { id },
        include: {
          status: { select: { name: true, color: true, statusType: true } },
          owner: { select: { name: true } },
          priority: { select: { name: true, color: true } },
          requester: { select: { name: true } },
          department: { select: { name: true } },
          site: { select: { name: true } },
          // In the project's milestone order (Organize moves them).
          milestones: {
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            include: { owner: { select: { name: true } }, status: { select: { name: true, color: true, sortOrder: true } }, priority: { select: { name: true, color: true } } },
          },
          tasks: {
            orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }],
            include: { owner: { select: { name: true } }, milestone: { select: { title: true, ownerId: true } }, priority: { select: { sortOrder: true, name: true } } },
          },
          members: { include: { user: { select: { id: true, name: true, email: true } }, role: { select: { id: true, name: true } } }, orderBy: [{ role: { sortOrder: "asc" } }, { user: { name: "asc" } }] },
        },
      })
    : null;
  if (!p || !access) notFound();
  await trackView(user.id, "Project", p.id);
  // A role may see only its own milestones or tasks (Setup > Project roles).
  const milestones = p.milestones.filter((m) => seesMilestone(access, user.id, m));
  const tasks = p.tasks.filter((t) => seesTask(access, user.id, t));
  const canEdit = access.projects.edit;
  const canDelete = access.projects.delete;
  const managesPeople = access.manageMembers;
  // Notes and time go with working on the project or its tasks.
  const canWork = access.projects.edit || access.tasks.edit;
  const [settings, worklogTypes, money, logged, roleOpts, defaultRole, links] = await Promise.all([
    getSetting("operations"),
    db.worklogType.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    moneyFormatter(),
    db.timeEntry.findMany({ where: { projectId: id }, select: { minutes: true, cost: true, otherCharges: true } }),
    managesPeople ? projectRoleOptions(p.members.map((m) => m.roleId)) : Promise.resolve([]),
    managesPeople ? defaultMemberRoleId() : Promise.resolve(null),
    associationCounts(user, id),
  ]);
  const loggedHours = Math.round((logged.reduce((n, l) => n + l.minutes, 0) / 60) * 10) / 10;
  const canCopy = can(user, "projects", "create");
  // Saving a project as a template is a Setup change (as on the copy page).
  const canSaveTemplate = canCopy && can(user, "admin.assets", "manage");
  const neighbours = await projectNeighbours(user, p.number);
  const owner = { kind: "project" as const, id };
  const progress = projectProgress(p.tasks);
  const memberOpts = p.members.map((m) => ({ value: m.user.id, label: m.user.name }));
  // Option lists for the task fields every kind of task shares.
  const [priorityRows, taskTypeRows, groupRows] = access.tasks.add || access.tasks.edit
    ? await Promise.all([
        db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
        db.taskType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
        db.technicianGroup.findMany({ orderBy: { name: "asc" } }),
      ])
    : [[], [], []];
  const taskOpts = {
    priorities: priorityRows.map((r) => ({ value: r.id, label: r.name })),
    taskTypes: taskTypeRows.map((r) => ({ value: r.id, label: r.name })),
    groups: groupRows.map((r) => ({ value: r.id, label: r.name })),
  };
  const milestoneOpts = milestones.map((m) => ({ value: m.id, label: m.title }));
  // Project tasks follow the default task layout (they have no template).
  const taskLayout = await defaultTaskLayout();
  const taskDefs = await recordFieldDefs("TASK");
  const today = daysAgo(0);
  const zone = viewerTimeZone();
  const todayDay = dayIn(new Date(), zone);
  const milestonesDone = milestones.filter((m) => m.done).length;
  const tasksDone = tasks.filter((t) => t.status === "COMPLETED").length;
  const mine = myTaskCounts(tasks, user.id);
  const onSchedule = scheduleProgress(p.endDate, p.status.statusType === "COMPLETED", todayDay);

  const progressSections = (
    <>
      <PropSection title="My tasks">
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
      </PropSection>
      <PropSection title="Associations">
        <ul className="space-y-1 text-sm">
          {(
            [
              ["Requests", links.requests],
              ["Change that started the project", links.startedBy],
              ["Changes caused by the project", links.caused],
              ["Releases started by the project", links.releases],
              ["Releases started by its milestones", links.milestoneReleases],
            ] as const
          ).map(([label, n]) => (
            <li key={label} className="flex justify-between gap-2">
              <Link href={`/projects/${id}?tab=associations`} className="text-slate-700 hover:underline">
                {label}
              </Link>
              <span className="tabular-nums text-slate-900">{n}</span>
            </li>
          ))}
        </ul>
      </PropSection>
    </>
  );

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/projects" label="projects" />
          {canEdit ? (
            <ActionGroup>
              <Link href={`/projects/${id}/edit`} className={groupItem}>
                Edit
              </Link>
              {/* The reference's Close (asks first), and Reopen once the project is complete. */}
              {p.status.statusType === "COMPLETED" ? (
                <ConfirmButton action={setProjectClosedAction.bind(null, id, false)} label="Reopen" variant="group" confirm="Reopen this project?" />
              ) : (
                <ConfirmButton action={setProjectClosedAction.bind(null, id, true)} label="Close" variant="group" confirm="Do you want to close the project?" />
              )}
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        <>
          {/* The reference's view icons: the project in the Gantt chart, its task board, its resources, its task dependencies. */}
          <nav aria-label="Project views" className="inline-flex h-[2rem] divide-x divide-sd-input overflow-hidden rounded-[0.625rem] border border-sd-input bg-white">
            {(
              [
                [`/projects/gantt?project=${id}&open=${id}`, "Gantt view", GanttChart],
                [`/projects/${id}?tab=tasks&layout=board`, "Kanban view", Columns3],
                [`/projects/${id}?tab=resources`, "Resource management", Users],
                [`/projects/${id}/dependencies`, "Task dependency", Workflow],
              ] as const
            ).map(([href, label, Icon]) => (
              <Link key={label} href={href} title={label} aria-label={label} className="flex w-[2.25rem] items-center justify-center text-slate-600 hover:bg-slate-50 hover:text-indigo-700">
                <Icon className="h-4 w-4" aria-hidden />
              </Link>
            ))}
          </nav>
          <ActionsMenu>
            {access.milestones.add ? <MenuItem href={`/projects/${id}/milestones/new`}>Add milestone</MenuItem> : null}
            {access.tasks.add ? <MenuItem href={`/projects/${id}?tab=tasks#add-task`}>Add task</MenuItem> : null}
            {access.tasks.add ? <MenuItem href={`/projects/${id}/tasks/from-template`}>Add task from template</MenuItem> : null}
            <MenuItem href={`/projects/${id}?tab=comments`}>Add comment</MenuItem>
            {canCopy ? <MenuItem href={`/projects/${id}/copy`}>Copy project</MenuItem> : null}
            {canSaveTemplate ? <MenuItem href={`/projects/${id}/copy#as-template`}>Copy as project template</MenuItem> : null}
            {canDelete ? <ConfirmButton action={trashProjectAction.bind(null, id)} label="Delete" variant="menu" confirm="Delete this project?" /> : null}
          </ActionsMenu>
        </>
      }
      prevNext={<PrevNext prevHref={neighbours.newer ? `/projects/${neighbours.newer}` : null} nextHref={neighbours.older ? `/projects/${neighbours.older}` : null} noun="project" />}
      icon={<ModuleIcon module="project" size="lg" />}
      reference={`${settings.projectPrefix}${p.number}`}
      title={p.title}
      badges={
        <>
          {p.typeId ? <ProjectTypeBadge id={p.typeId} /> : null}
          <MetaChip>{progress}% done</MetaChip>
        </>
      }
      meta={p.estimatedHours ? <MetaField label="Estimated">{p.estimatedHours} h</MetaField> : null}
      tabs={TABS.map(([key, label]) => ({ key, label, href: `/projects/${id}?tab=${key}` }))}
      current={tab}
      aside={
        <>
          <PropertiesPanel>
            <PropRow label="Code">{p.code}</PropRow>
            <PropRow label="Status">
              <Badge color={p.status.color ?? "#64748b"} shape="square">
                {p.status.name}
              </Badge>
            </PropRow>
            <PropRow label="Priority">
              {p.priority ? (
                <Badge color={p.priority.color} shape="square">
                  {p.priority.name}
                </Badge>
              ) : null}
            </PropRow>
            <PropRow label="Manager">{p.owner?.name}</PropRow>
            <PropRow label="Requester">{p.requester?.name}</PropRow>
            <PropRow label="Department">{p.department?.name}</PropRow>
            <PropRow label="Site">{p.site?.name}</PropRow>
            <PropRow label="Start">{p.startDate ? day(p.startDate) : null}</PropRow>
            <PropRow label="End">{p.endDate ? day(p.endDate) : null}</PropRow>
            <PropRow label="Projected end">{p.projectedEnd ? day(p.projectedEnd) : null}</PropRow>
            {p.actualStart ? <PropRow label="Actual start">{day(p.actualStart)}</PropRow> : null}
            {p.actualEnd ? <PropRow label="Actual end">{day(p.actualEnd)}</PropRow> : null}
            <PropRow label="Estimated cost">{p.estimatedCost != null ? money(p.estimatedCost) : null}</PropRow>
            {/* Worked out at closure under "Calculate actual cost on closure", else the cost logged. */}
            <PropRow label="Actual cost">{p.actualCost != null ? money(p.actualCost) : logged.length ? money(totalCost(logged)) : null}</PropRow>
            <PropRow label="Actual hours">{logged.length ? `${loggedHours} h` : null}</PropRow>
            <PropRow label="% completed">{p.percentComplete != null ? `${p.percentComplete}%` : null}</PropRow>
          </PropertiesPanel>
          <PropertiesPanel title="Progress" sections={progressSections}>
            <PropRow label="Due date">{p.endDate ? day(p.endDate) : null}</PropRow>
            <PropRow label="Schedule">{onSchedule ? <span className={onSchedule.late ? "text-red-700" : "text-green-700"}>{progressLabel(onSchedule)}</span> : null}</PropRow>
            <PropRow label="Milestones">
              {milestonesDone}/{milestones.length} ({percentOf(milestonesDone, milestones.length)}% completed)
            </PropRow>
            <PropRow label="Tasks">
              {tasksDone}/{tasks.length} ({percentOf(tasksDone, tasks.length)}% completed)
            </PropRow>
          </PropertiesPanel>
          <RecordAttachments kind="project" recordId={id} canEdit={canEdit} />
        </>
      }
    >
          {p.description ? <p className="mt-2 max-w-3xl text-sm whitespace-pre-wrap text-slate-700">{p.description}</p> : null}
          <RecordFieldValues module="PROJECT" values={p.customFields} />


      {tab === "tasks" ? (
        <div className="space-y-4">
          {/* Back from Add task from template. */}
          {typeof sp.added === "string" && /^\d{1,2}$/.test(sp.added) ? (
            <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
              {sp.added} task(s) added from templates.
            </p>
          ) : null}
          {/* List or board, as the reference opens its task Kanban from the project. */}
          <nav aria-label="Task layout" className="flex gap-1 text-sm">
            {(
              [
                ["list", "List"],
                ["board", "Board"],
              ] as const
            ).map(([key, label]) => {
              const current = (sp.layout === "board" ? "board" : "list") === key;
              return (
                <Link
                  key={key}
                  href={`/projects/${id}?tab=tasks${key === "board" ? "&layout=board" : ""}`}
                  aria-current={current ? "page" : undefined}
                  className={current ? "rounded bg-indigo-600 px-3 py-1 text-white" : "rounded border border-slate-300 px-3 py-1 text-slate-700 hover:bg-slate-50"}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
          {sp.layout === "board" ? (
            <TaskBoard
              projectId={id}
              userId={user.id}
              tasks={tasks}
              milestones={milestones.map((m) => ({ value: m.id, label: m.title }))}
              members={memberOpts}
              canMove={access.tasks.edit}
              params={{ view: sp.view, group: sp.group, sort: sp.sort, dir: sp.dir }}
              today={todayDay}
            />
          ) : null}
          {sp.layout !== "board" && tasks.map((t) => (
            <details key={t.id} className="rounded-lg border border-slate-200 bg-white p-3">
              <summary className="flex cursor-pointer flex-wrap items-center gap-3 text-sm">
                <Link href={`/tasks/project/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                  {t.title}
                </Link>
                <span className="text-xs text-slate-500">
                  {t.owner?.name ?? "No owner"} · {day(t.startDate)} → {day(t.dueDate)} · {t.percent}%{t.milestone ? ` · ${t.milestone.title}` : ""}
                </span>
              </summary>
              {access.tasks.edit || access.tasks.delete ? (
                <div className="mt-3 space-y-2">
                  {access.tasks.edit ? (
                    <ProjectTaskFields action={taskAction.bind(null, id, t.id)} idp={`t-${t.id}-`} values={t} members={memberOpts} milestones={milestoneOpts} taskOpts={taskOpts} layout={taskLayout} defs={taskDefs} mode="edit" submitLabel="Save task" />
                  ) : null}
                  {access.tasks.delete ? <ConfirmButton action={deleteTaskAction.bind(null, id, t.id)} label="Delete task" variant="ghost" confirm="Delete this task?" /> : null}
                </div>
              ) : null}
            </details>
          ))}
          {!tasks.length && sp.layout !== "board" ? <p className="text-sm text-slate-500">{access.limit ? "No tasks of yours yet." : "No tasks yet."}</p> : null}
          {access.tasks.add && sp.layout !== "board" ? (
            <Card id="add-task" className="scroll-mt-4 p-4">
              <h3 className="mb-2 text-sm font-semibold">Add a task</h3>
              <ProjectTaskFields action={taskAction.bind(null, id, null)} idp="new-" values={null} members={memberOpts} milestones={milestoneOpts} taskOpts={taskOpts} layout={taskLayout} defs={taskDefs} mode="add" submitLabel="Add task" />
            </Card>
          ) : null}
        </div>
      ) : tab === "members" ? (
        <div className="space-y-4">
          <Table head={["Person", "Role", ""]}>
            {p.members.map((m) => (
              <tr key={m.userId}>
                <Td>
                  {m.user.name} <span className="text-xs text-slate-500">{m.user.email}</span>
                </Td>
                <Td>{m.role.name}</Td>
                <Td className="text-right">{managesPeople ? <ConfirmButton action={removeMemberAction.bind(null, id, m.userId)} label="Remove" variant="ghost" /> : null}</Td>
              </tr>
            ))}
          </Table>
          {managesPeople ? (
            <Card className="p-4">
              <ActionForm action={memberAction.bind(null, id)} submitLabel="Add or change member" className="grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="block text-sm font-medium text-slate-700">Person</span>
                  <UserPicker name="userId" label="Person" />
                  <FieldError name="userId" />
                </div>
                <Field label="Role" name="roleId" id="member-role" hint="What the role allows is set in Setup > Project management > Project roles.">
                  <Select name="roleId" id="member-role" options={roleOpts} defaultValue={defaultRole ?? ""} />
                  <FieldError name="roleId" />
                </Field>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      ) : tab === "milestones" ? (
        <MilestonesTab projectId={id} milestones={milestones} tasks={tasks} access={access} userId={user.id} members={memberOpts} params={sp} today={todayDay} zone={zone} />
      ) : tab === "summary" ? (
        <ProjectSummary tasks={tasks} milestones={milestones} today={todayDay} zone={zone} />
      ) : tab === "resources" ? (
        <ProjectResources user={user} projectId={id} params={sp} zone={zone} />
      ) : tab === "notes" ? (
        <NotesTab owner={owner} userId={user.id} canEdit={canWork} />
      ) : tab === "time" ? (
        <div className="space-y-6">
          {/* The reference's Time Sheet: per member, the project's own time and its tasks' (both carry the project). */}
          <div className="flex justify-end">
            <Link href={`/print/projects/${id}/time-sheet`} className="text-sm text-indigo-700 hover:underline" target="_blank" rel="noopener">
              Export as PDF
            </Link>
          </div>
          <TimeSheetSummary where={{ projectId: id }} />
          <TimeTab owner={owner} userId={user.id} canEdit={canWork} types={worklogTypes.map((t) => ({ value: t.id, label: t.name }))} />
        </div>
      ) : tab === "associations" ? (
        <ProjectAssociations projectId={p.id} canEdit={canEdit} />
      ) : tab === "comments" ? (
        <ProjectComments projectId={id} milestoneId={null} readerId={user.id} access={access} />
      ) : tab === "settings" ? (
        <ProjectSettings id={id} rules={readRules(p.settings)} canEdit={canEdit} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Project", id }} labels={HISTORY} />
      ) : (
        <div className="space-y-4">
          <Card className="overflow-x-auto p-3">
            <Gantt tasks={tasks} milestones={milestones} today={today} />
          </Card>
          <Table head={["Task", "Owner", "Starts", "Due", "Done"]} empty={access.limit ? "No tasks of yours yet." : "No tasks yet."}>
            {tasks.map((t) => (
              <tr key={t.id}>
                <Td>
                  <Link href={`/tasks/project/${t.id}`} className="text-indigo-700 hover:underline">
                    {t.title}
                  </Link>
                </Td>
                <Td>{t.owner?.name ?? "—"}</Td>
                <Td>{day(t.startDate)}</Td>
                <Td className={t.dueDate && t.dueDate < today && t.percent < 100 ? "text-red-700" : ""}>{day(t.dueDate)}</Td>
                <Td className="tabular-nums">{t.percent}%</Td>
              </tr>
            ))}
          </Table>
          <section className="space-y-2">
            <h2 className="font-semibold">Milestones</h2>
            <ul className="space-y-1 text-sm">
              {milestones.map((m, i) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2">
                  <span className="w-6 text-right text-xs tabular-nums text-slate-400" title="Milestone order">
                    {i + 1}
                  </span>
                  <Link href={`/projects/${id}/milestones/${m.id}`} className={m.done ? "text-slate-400 line-through hover:underline" : "text-indigo-700 hover:underline"}>
                    {m.title}
                  </Link>
                  <span className="text-xs text-slate-500">
                    {day(m.dueDate)} · {m.owner?.name ?? "No owner"}
                  </span>
                  {access.milestones.edit ? <ConfirmButton action={toggleMilestoneAction.bind(null, id, m.id)} label={m.done ? "Reopen" : "Mark reached"} variant="ghost" /> : null}
                  {access.milestones.edit && !access.limit && milestones.length > 1 ? (
                    <span className="flex gap-1">
                      {i > 0 ? <ConfirmButton action={moveMilestoneAction.bind(null, id, m.id, "up")} label="↑" variant="ghost" ariaLabel={`Move ${m.title} up`} className="h-6! px-1.5!" /> : null}
                      {i < milestones.length - 1 ? <ConfirmButton action={moveMilestoneAction.bind(null, id, m.id, "down")} label="↓" variant="ghost" ariaLabel={`Move ${m.title} down`} className="h-6! px-1.5!" /> : null}
                    </span>
                  ) : null}
                  {access.milestones.edit && !access.limit ? (
                    <ActionForm action={milestoneOwnerAction.bind(null, id, m.id)} submitLabel="Set owner" className="flex flex-wrap items-end gap-2">
                      <label className="sr-only" htmlFor={`ms-owner-${m.id}`}>
                        Owner of {m.title}
                      </label>
                      <Select name="ownerId" id={`ms-owner-${m.id}`} options={memberOpts} placeholder="— Nobody —" defaultValue={m.ownerId ?? ""} />
                    </ActionForm>
                  ) : null}
                </li>
              ))}
              {!milestones.length ? <li className="text-slate-500">{access.limit === "milestones" ? "No milestones of yours yet." : "No milestones yet."}</li> : null}
            </ul>
            {access.milestones.add ? (
              <Link href={`/projects/${id}/milestones/new`} className="text-sm text-indigo-700 hover:underline">
                New milestone with all its details
              </Link>
            ) : null}
            {access.milestones.add ? (
              <ActionForm action={milestoneAction.bind(null, id)} submitLabel="Add milestone" className="flex flex-wrap items-end gap-3">
                <Field label="Milestone" name="title" id="ms-title">
                  <Input name="title" id="ms-title" className="w-64" />
                  <FieldError name="title" />
                </Field>
                <Field label="Due" name="dueDate" id="ms-due">
                  <Input name="dueDate" id="ms-due" type="date" />
                </Field>
                <Field label="Owner" name="ownerId" id="ms-owner">
                  <Select name="ownerId" id="ms-owner" options={memberOpts} placeholder="— Nobody —" defaultValue={access.limit === "milestones" ? user.id : ""} />
                  <FieldError name="ownerId" />
                </Field>
              </ActionForm>
            ) : null}
          </section>
        </div>
      )}
    </RecordScreen>
  );
}

/**
 * The reference's task Kanban for a project: a view (all, mine, my pending, my completed, one
 * milestone), a grouping (priority, status, owner) and a sort; each card moves to another
 * column through the task's own save.
 */
/** The Resources tab: the reference's Resource Management timeline, then the open work per person. */
async function ProjectResources({
  user,
  projectId,
  params,
  zone,
}: {
  user: Awaited<ReturnType<typeof requireUser>>;
  projectId: string;
  params: Record<string, string | string[] | undefined>;
  zone: string;
}) {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const unassigned = one(params.unassigned) === "1";
  const unscheduled = one(params.unscheduled) === "1";
  const [plan, types, priorities, table] = await Promise.all([
    firstWeekday().then((first) =>
      resourcePlan(user, projectId, { zoom: one(params.zoom), on: one(params.on), members: ([] as string[]).concat(params.m ?? []), unassigned }, { zone, first, now: new Date() }),
    ),
    db.taskType.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true, color: true } }),
    resourceLoad(user, { projectId }),
  ]);
  if (!plan) return null;
  return (
    <div className="space-y-6">
      <ResourceTimeline
        base={`/projects/${projectId}?tab=resources`}
        win={plan.win}
        rows={plan.rows}
        colour={barColour(one(params.colour))}
        unassigned={unassigned}
        unscheduled={unscheduled}
        members={plan.members}
        chosen={plan.chosen}
        types={types}
        priorities={priorities}
        zone={zone}
      />
      <section className="space-y-2">
        <h3 className="text-sm font-medium text-slate-700">Open work by person</h3>
        <ResourceTable rows={table} showProjects={false} />
      </section>
    </div>
  );
}

async function TaskBoard({
  projectId,
  userId,
  tasks,
  milestones,
  members,
  canMove,
  params,
  today,
}: {
  projectId: string;
  userId: string;
  tasks: (BoardTask & { milestone: { title: string } | null })[];
  milestones: { value: string; label: string }[];
  members: { value: string; label: string }[];
  canMove: boolean;
  params: { view?: string | string[]; group?: string | string[]; sort?: string | string[]; dir?: string | string[] };
  /** The viewer's day: overdue as on the Summary tab. */
  today: string;
}) {
  const view = boardView(params.view, milestones.map((m) => m.value));
  const group: BoardGroup = boardGroup(params.group);
  const sort = boardSort(params.sort);
  const desc = params.dir === "desc";
  const priorities = (await db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, color: true } })).map((p) => ({
    value: p.id,
    label: p.name,
    color: p.color,
  }));
  const shown = sortTasks(inView(tasks, view, userId), sort, desc);
  const columns = boardColumns(shown, group, { priorities, members });
  const select = "rounded border border-slate-300 bg-white px-2 py-1 text-sm";
  return (
    <div className="space-y-3">
      <form method="get" aria-label="Board settings" className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="tab" value="tasks" />
        <input type="hidden" name="layout" value="board" />
        {(
          [
            ["view", "View", view, [...BOARD_VIEWS, ...milestones.map((m) => ({ value: `m:${m.value}`, label: `Milestone: ${m.label}` }))]],
            ["group", "Group by", group, BOARD_GROUPS],
            ["sort", "Sort by", sort, BOARD_SORTS],
            [
              "dir",
              "Order",
              desc ? "desc" : "asc",
              [
                { value: "asc", label: "Ascending" },
                { value: "desc", label: "Descending" },
              ],
            ],
          ] as const
        ).map(([name, label, value, options]) => (
          <label key={name} className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">{label}</span>
            <select name={name} defaultValue={value} className={select}>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-50">Apply</button>
      </form>
      <RecordBoard
        label={`Tasks by ${BOARD_GROUPS.find((g) => g.value === group)!.label.toLowerCase()}`}
        columns={columns.map((c) => ({
          key: c.value,
          label: c.label,
          color: c.color,
          count: c.tasks.length,
          cards: c.tasks.map((t) => {
            const overdue = dueSplit([{ due: t.dueDate, done: t.status === "COMPLETED" }], today).overdue > 0;
            return {
              id: t.id,
              ref: t.milestone ? `Milestone: ${t.milestone.title}` : "No milestone",
              title: t.title,
              href: `/tasks/project/${t.id}`,
              moveLabel: `Move ${t.title} to`,
              meta: [TASK_STATUS_LABEL[t.status as keyof typeof TASK_STATUS_LABEL] ?? t.status, t.dueDate ? `Due ${day(t.dueDate)}${overdue ? " (overdue)" : ""}` : null, `${t.percent}%`, t.owner?.name ?? "No owner"]
                .filter(Boolean)
                .join(" · "),
              color: overdue ? CRITICAL : null,
              colorLabel: overdue ? "Overdue" : undefined,
            };
          }),
        }))}
        move={canMove ? { action: (taskId) => moveTaskAction.bind(null, projectId, taskId, group), options: columns.filter((c) => !c.extra).map((c) => ({ value: c.value, label: c.label })) } : undefined}
      />
    </div>
  );
}

// Colours of the summary: the dataviz status steps for on track / overdue and on time / late,
// its first categorical slots for the task statuses; milestones wear their project status's colour.
const GOOD = "#0ca30c";
const SERIOUS = "#ec835a";
const CRITICAL = "#d03b3b";
const TASK_STATUS_COLOR: Record<string, string> = { OPEN: "#2a78d6", IN_PROGRESS: "#eb6834", COMPLETED: "#1baf7a", ON_HOLD: "#eda100", CANCELED: "#6250d6" };

/** The reference's project Summary tab: the tasks and milestones by due date, completion and status. */
function ProjectSummary({
  tasks,
  milestones,
  today,
  zone,
}: {
  tasks: { dueDate: Date | null; status: string; actualEnd: Date | null }[];
  milestones: { dueDate: Date | null; done: boolean; actualEnd: Date | null; status: { name: string; color: string | null; sortOrder: number } }[];
  today: string;
  zone?: string;
}) {
  const t = tasks.map((x) => ({ due: x.dueDate, done: x.status === "COMPLETED", end: x.actualEnd }));
  const m = milestones.map((x) => ({ due: x.dueDate, done: x.done, end: x.actualEnd }));
  const [tDue, mDue, tDone, mDone] = [dueSplit(t, today), dueSplit(m, today), completedSplit(t, zone), completedSplit(m, zone)];
  const byDue = (s: { onTrack: number; overdue: number }) => [
    { label: "On track", value: s.onTrack, color: GOOD },
    { label: "Overdue", value: s.overdue, color: CRITICAL },
  ];
  const byDone = (s: { onTime: number; late: number }) => [
    { label: "Completed on time", value: s.onTime, color: GOOD },
    { label: "Completed late", value: s.late, color: SERIOUS },
  ];
  const statusOrder = [...new Map(milestones.map((x) => [x.status.name, x.status])).values()].sort((a, b) => a.sortOrder - b.sortOrder);
  const cards = [
    ["Tasks by due date", byDue(tDue), "No open tasks."],
    ["Milestones by due date", byDue(mDue), "No open milestones."],
    ["Tasks completed", byDone(tDone), "No completed tasks."],
    ["Milestones completed", byDone(mDone), "No completed milestones."],
    ["Tasks by status", countBy(tasks, (x) => x.status, Object.keys(TASK_STATUS_LABEL)).map((c) => ({ label: TASK_STATUS_LABEL[c.key as keyof typeof TASK_STATUS_LABEL], value: c.count, color: TASK_STATUS_COLOR[c.key] })), "No tasks."],
    [
      "Milestones by status",
      countBy(milestones, (x) => x.status.name, statusOrder.map((s) => s.name)).map((c) => ({ label: c.key, value: c.count, color: statusOrder.find((s) => s.name === c.key)?.color ?? "#64748b" })),
      "No milestones.",
    ],
  ] as const;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {cards.map(([title, parts, empty]) => (
        <Card key={title} className="space-y-3 p-4">
          <h2 className="font-semibold">{title}</h2>
          <SplitBar label={title} parts={[...parts]} empty={empty} />
        </Card>
      ))}
    </div>
  );
}

/** The reference's project Settings tab: the project's own schedule and closure rules. */
function ProjectSettings({ id, rules, canEdit }: { id: string; rules: ProjectRules; canEdit: boolean }) {
  return (
    <div className="max-w-4xl space-y-6">
      {(
        [
          ["schedule", "Schedule settings"],
          ["closure", "Closure settings"],
        ] as const
      ).map(([group, title]) => (
        <section key={group} aria-labelledby={`rules-${group}`} className="space-y-1">
          <h2 id={`rules-${group}`} className="font-semibold">
            {title}
          </h2>
          <ul className="divide-y divide-slate-100">
            {PROJECT_RULES.filter((r) => r.group === group).map((r) => {
              const other = EXCLUSIVE[r.key];
              return (
                <li key={r.key} className="flex items-start justify-between gap-6 py-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-slate-800">{r.label}</p>
                    <p className="text-sm text-slate-500">{r.help}</p>
                    {"limits" in r ? (
                      <details className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900">
                        <summary className="cursor-pointer">Read the limitations before turning it on.</summary>
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">
                          {r.limits.map((l) => (
                            <li key={l}>{l}</li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                  <RuleSwitch
                    action={projectRuleAction.bind(null, id, r.key, !rules[r.key])}
                    on={rules[r.key]}
                    label={r.label}
                    disabled={!canEdit}
                    confirm={!rules[r.key] && other && rules[other] ? `Turning this on turns off "${ruleLabel(other)}". Go on?` : undefined}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

async function ProjectTypeBadge({ id }: { id: string }) {
  const t = await db.projectType.findUnique({ where: { id }, select: { name: true, color: true } });
  return t ? <Badge color={t.color}>{t.name}</Badge> : null;
}

async function ProjectAssociations({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const user = await requireUser();
  const relScope = releaseWhereFor(user, "view");
  const [requests, changes, settings, itsm, releases, milestoneReleases] = await Promise.all([
    db.projectRequest.findMany({ where: { projectId }, include: { request: { select: { id: true, number: true, kind: true, subject: true, status: { select: { name: true } } } } } }),
    db.projectChange.findMany({ where: { projectId }, include: { change: { select: { id: true, number: true, title: true, status: { select: { name: true } } } } } }),
    getSetting("requests"),
    getSetting("itsm"),
    // Releases this project started, and those its milestones started (linked from the release's side).
    relScope ? db.releaseProjectLink.findMany({ where: { projectId, release: relScope }, include: { release: { select: { number: true, title: true, status: { select: { name: true } } } } } }) : [],
    relScope ? db.releaseMilestoneLink.findMany({ where: { milestone: { projectId }, release: relScope }, include: { milestone: { select: { title: true } }, release: { select: { number: true, title: true, status: { select: { name: true } } } } } }) : [],
  ]);
  // Only what the viewer may open is listed.
  const rScope = requestWhereFor(user, "view");
  const cScope = changeWhereFor(user, "view");
  const visibleR = rScope ? new Set((await db.request.findMany({ where: { AND: [rScope, { id: { in: requests.map((r) => r.requestId) } }] }, select: { id: true } })).map((x) => x.id)) : new Set<string>();
  const visibleC = cScope ? new Set((await db.change.findMany({ where: { AND: [cScope, { id: { in: changes.map((c) => c.changeId) } }] }, select: { id: true } })).map((x) => x.id)) : new Set<string>();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="space-y-3 p-4">
        <h2 className="text-sm font-semibold">Requests</h2>
        <Table head={["Request", "Status", ""]} empty="No requests linked.">
          {requests
            .filter((r) => visibleR.has(r.requestId))
            .map((r) => (
              <tr key={r.requestId}>
                <Td>
                  <Link href={`/requests/${r.request.number}`} className="text-indigo-700 hover:underline">
                    {formatRef(r.request, settings)}
                  </Link>{" "}
                  {r.request.subject}
                </Td>
                <Td>{r.request.status.name}</Td>
                <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkProjectAction.bind(null, projectId, "request", r.requestId)} label="Unlink" variant="ghost" /> : null}</Td>
              </tr>
            ))}
        </Table>
        {canEdit ? (
          <ActionForm action={linkProjectAction.bind(null, projectId, "request")} submitLabel="Link request" className="flex flex-wrap items-end gap-2">
            <Field label="Request number" name="number" id="link-request">
              <Input id="link-request" name="number" placeholder="e.g. 42" className="w-32" />
              <FieldError name="number" />
            </Field>
          </ActionForm>
        ) : null}
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="text-sm font-semibold">Changes</h2>
        <Table head={["Change", "Relationship", "Status", ""]} empty="No changes linked.">
          {changes
            .filter((c) => visibleC.has(c.changeId))
            .map((c) => (
              <tr key={c.changeId}>
                <Td>
                  <Link href={`/changes/${c.change.number}`} className="text-indigo-700 hover:underline">
                    {itsm.changePrefix}
                    {c.change.number}
                  </Link>{" "}
                  {c.change.title}
                </Td>
                <Td>{c.kind === "INITIATED" ? "Started this project" : "Caused by this project"}</Td>
                <Td>{c.change.status.name}</Td>
                <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkProjectAction.bind(null, projectId, "change", c.changeId)} label="Unlink" variant="ghost" /> : null}</Td>
              </tr>
            ))}
        </Table>
        {canEdit ? (
          <ActionForm action={linkProjectAction.bind(null, projectId, "change")} submitLabel="Link change" className="flex flex-wrap items-end gap-2">
            <Field label="Change number" name="number" id="link-change">
              <Input id="link-change" name="number" placeholder="e.g. 7" className="w-32" />
              <FieldError name="number" />
            </Field>
            <Field label="Relationship" name="relation" id="link-change-relation">
              <Select
                id="link-change-relation"
                name="relation"
                options={[
                  { value: "CAUSED", label: "Caused by this project" },
                  { value: "INITIATED", label: "Started this project" },
                ]}
                defaultValue="CAUSED"
              />
              <FieldError name="relation" />
            </Field>
          </ActionForm>
        ) : null}
      </Card>
      <Card className="space-y-3 p-4 lg:col-span-2">
        <h2 className="text-sm font-semibold">Releases</h2>
        <Table head={["Release", "Started by", "Status"]} empty="No releases were started by this project or its milestones. Link them from the release's Projects and Milestones sections.">
          {[...releases.map((r) => ({ key: `p-${r.releaseId}`, release: r.release, by: "This project" })), ...milestoneReleases.map((r) => ({ key: `m-${r.releaseId}-${r.milestoneId}`, release: r.release, by: `Milestone ${r.milestone.title}` }))].map((r) => (
            <tr key={r.key}>
              <Td>
                <Link href={`/releases/${r.release.number}`} className="text-indigo-700 hover:underline">
                  {itsm.releasePrefix}
                  {r.release.number}
                </Link>{" "}
                {r.release.title}
              </Td>
              <Td>{r.by}</Td>
              <Td>{r.release.status?.name ?? "—"}</Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
