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
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Gantt } from "@/components/gantt";
import { Badge, Card, Field, Input, Select, Table, Td } from "@/components/ui";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MenuItem, MetaChip, MetaField, ModuleIcon, PropertiesPanel, PropRow, RecordScreen } from "@/components/screens";
import { UserPicker } from "@/components/user-picker";
import { HistoryTab, NotesTab, TimeTab } from "@/components/work-tabs";
import { ProjectComments } from "@/components/project-comments";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { defaultMemberRoleId, projectAccess, projectProgress, projectRoleOptions, seesMilestone, seesTask } from "@/lib/projects/service";
import { getSetting } from "@/lib/settings";
import { daysAgo } from "@/lib/time";
import { deleteTaskAction, memberAction, milestoneAction, milestoneOwnerAction, removeMemberAction, taskAction, toggleMilestoneAction, trashProjectAction } from "../actions";
import { TaskFieldInputs, type TaskFieldValues } from "@/components/task-field-inputs";

const TABS = [
  ["plan", "Plan"],
  ["tasks", "Tasks"],
  ["members", "Members"],
  ["resources", "Resources"],
  ["notes", "Notes"],
  ["time", "Time spent"],
  ["associations", "Associations"],
  ["comments", "Comments"],
  ["history", "History"],
] as const;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
const HISTORY = {
  "project.created": "Project created",
  "project.updated": "Updated",
  "project.member_set": "Member added or changed",
  "project.member_removed": "Member removed",
  "project.milestone_added": "Milestone added",
  "project.milestone_done": "Milestone reached",
  "project.milestone_reopened": "Milestone reopened",
  "project.milestone_owner": "Milestone owner changed",
  "project.milestone_updated": "Milestone updated",
  "project.milestone_deleted": "Milestone deleted",
  "project.linked": "Associated",
  "project.unlinked": "Association removed",
  "project.task_added": "Task added",
  "project.task_updated": "Task updated",
  "project.task_deleted": "Task deleted",
  "project.deleted": "Deleted",
};

export default async function ProjectPage({ params, searchParams }: PageProps<"/projects/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const tab = String((await searchParams).tab ?? "plan");
  const access = await projectAccess(user, id);
  const p = access
    ? await db.project.findUnique({
        where: { id },
        include: {
          status: { select: { name: true, color: true } },
          owner: { select: { name: true } },
          priority: { select: { name: true, color: true } },
          requester: { select: { name: true } },
          department: { select: { name: true } },
          site: { select: { name: true } },
          milestones: { orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }], include: { owner: { select: { name: true } } } },
          tasks: {
            orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }],
            include: { owner: { select: { name: true } }, milestone: { select: { title: true, ownerId: true } } },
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
  const [settings, worklogTypes, money, logged, roleOpts, defaultRole] = await Promise.all([
    getSetting("operations"),
    db.worklogType.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    moneyFormatter(),
    db.timeEntry.findMany({ where: { projectId: id }, select: { minutes: true, cost: true, otherCharges: true } }),
    managesPeople ? projectRoleOptions(p.members.map((m) => m.roleId)) : Promise.resolve([]),
    managesPeople ? defaultMemberRoleId() : Promise.resolve(null),
  ]);
  const loggedHours = Math.round((logged.reduce((n, l) => n + l.minutes, 0) / 60) * 10) / 10;
  const canCopy = can(user, "projects", "create");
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
  const today = daysAgo(0);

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
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        canCopy || canDelete ? (
          <ActionsMenu>
            {canCopy ? <MenuItem href={`/projects/${id}/copy`}>Copy project</MenuItem> : null}
            {canDelete ? <ConfirmButton action={trashProjectAction.bind(null, id)} label="Delete" variant="menu" confirm="Delete this project?" /> : null}
          </ActionsMenu>
        ) : null
      }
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
          <PropRow label="Actual cost">{logged.length ? money(totalCost(logged)) : null}</PropRow>
          <PropRow label="Actual hours">{logged.length ? `${loggedHours} h` : null}</PropRow>
          <PropRow label="% completed">{p.percentComplete != null ? `${p.percentComplete}%` : null}</PropRow>
        </PropertiesPanel>
      }
    >
          {p.description ? <p className="mt-2 max-w-3xl text-sm whitespace-pre-wrap text-slate-700">{p.description}</p> : null}
          <RecordFieldValues module="PROJECT" values={p.customFields} />


      {tab === "tasks" ? (
        <div className="space-y-4">
          {tasks.map((t) => (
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
                    <TaskFields action={taskAction.bind(null, id, t.id)} idp={`t-${t.id}-`} values={t} members={memberOpts} milestones={milestoneOpts} taskOpts={taskOpts} submitLabel="Save task" />
                  ) : null}
                  {access.tasks.delete ? <ConfirmButton action={deleteTaskAction.bind(null, id, t.id)} label="Delete task" variant="ghost" confirm="Delete this task?" /> : null}
                </div>
              ) : null}
            </details>
          ))}
          {!tasks.length ? <p className="text-sm text-slate-500">{access.limit ? "No tasks of yours yet." : "No tasks yet."}</p> : null}
          {access.tasks.add ? (
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-semibold">Add a task</h3>
              <TaskFields action={taskAction.bind(null, id, null)} idp="new-" values={null} members={memberOpts} milestones={milestoneOpts} taskOpts={taskOpts} submitLabel="Add task" />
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
      ) : tab === "resources" ? (
        <ResourceTable rows={await resourceLoad(user, { projectId: id })} showProjects={false} />
      ) : tab === "notes" ? (
        <NotesTab owner={owner} userId={user.id} canEdit={canWork} />
      ) : tab === "time" ? (
        <TimeTab owner={owner} userId={user.id} canEdit={canWork} types={worklogTypes.map((t) => ({ value: t.id, label: t.name }))} />
      ) : tab === "associations" ? (
        <ProjectAssociations projectId={p.id} canEdit={canEdit} />
      ) : tab === "comments" ? (
        <ProjectComments projectId={id} milestoneId={null} readerId={user.id} access={access} />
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
              {milestones.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/projects/${id}/milestones/${m.id}`} className={m.done ? "text-slate-400 line-through hover:underline" : "text-indigo-700 hover:underline"}>
                    {m.title}
                  </Link>
                  <span className="text-xs text-slate-500">
                    {day(m.dueDate)} · {m.owner?.name ?? "No owner"}
                  </span>
                  {access.milestones.edit ? <ConfirmButton action={toggleMilestoneAction.bind(null, id, m.id)} label={m.done ? "Reopen" : "Mark reached"} variant="ghost" /> : null}
                  {access.milestones.edit && !access.limit ? (
                    <ActionForm action={milestoneOwnerAction.bind(null, id, m.id)} submitLabel="Set owner" className="flex items-end gap-2">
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

function TaskFields({
  action,
  idp,
  values,
  members,
  milestones,
  taskOpts,
  submitLabel,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  idp: string;
  values: ({ title: string; ownerId: string | null; milestoneId: string | null; startDate: Date | null; dueDate: Date | null; percent: number; estimatedHours: number | null } & TaskFieldValues) | null;
  members: { value: string; label: string }[];
  milestones: { value: string; label: string }[];
  taskOpts: { priorities: { value: string; label: string }[]; taskTypes: { value: string; label: string }[]; groups: { value: string; label: string }[] };
  submitLabel: string;
}) {
  const d = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : "");
  return (
    <ActionForm action={action} submitLabel={submitLabel} className="grid gap-3 sm:grid-cols-4">
      <Field label="Task" name="title" id={`${idp}title`}>
        <Input name="title" id={`${idp}title`} defaultValue={values?.title ?? ""} />
        <FieldError name="title" />
      </Field>
      <Field label="Owner" name="ownerId" id={`${idp}owner`}>
        <Select name="ownerId" id={`${idp}owner`} options={members} placeholder="— Nobody —" defaultValue={values?.ownerId ?? ""} />
      </Field>
      <Field label="Milestone" name="milestoneId" id={`${idp}ms`}>
        <Select name="milestoneId" id={`${idp}ms`} options={milestones} placeholder="— None —" defaultValue={values?.milestoneId ?? ""} />
      </Field>
      <Field label="Done (%)" name="percent" id={`${idp}pct`}>
        <Input name="percent" id={`${idp}pct`} type="number" min={0} max={100} defaultValue={values?.percent ?? 0} />
        <FieldError name="percent" />
      </Field>
      <Field label="Starts" name="startDate" id={`${idp}start`}>
        <Input name="startDate" id={`${idp}start`} type="date" defaultValue={d(values?.startDate)} />
      </Field>
      <Field label="Due" name="dueDate" id={`${idp}due`}>
        <Input name="dueDate" id={`${idp}due`} type="date" defaultValue={d(values?.dueDate)} />
        <FieldError name="dueDate" />
      </Field>
      <Field label="Estimated hours" name="estimatedHours" id={`${idp}est`}>
        <Input name="estimatedHours" id={`${idp}est`} type="number" min={0} defaultValue={values?.estimatedHours ?? ""} />
      </Field>
      <details className="sm:col-span-4">
        <summary className="cursor-pointer text-[0.8667rem] font-medium text-indigo-700">More details (priority, type, group, actual dates, cost)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <TaskFieldInputs idPrefix={idp} values={values ?? {}} priorities={taskOpts.priorities} taskTypes={taskOpts.taskTypes} groups={taskOpts.groups} showSchedule={false} showPercent={false} showEffort={false} />
        </div>
      </details>
    </ActionForm>
  );
}

async function ProjectTypeBadge({ id }: { id: string }) {
  const t = await db.projectType.findUnique({ where: { id }, select: { name: true, color: true } });
  return t ? <Badge color={t.color}>{t.name}</Badge> : null;
}

async function ProjectAssociations({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const user = await requireUser();
  const [requests, changes, settings, itsm] = await Promise.all([
    db.projectRequest.findMany({ where: { projectId }, include: { request: { select: { id: true, number: true, kind: true, subject: true, status: { select: { name: true } } } } } }),
    db.projectChange.findMany({ where: { projectId }, include: { change: { select: { id: true, number: true, title: true, status: { select: { name: true } } } } } }),
    getSetting("requests"),
    getSetting("itsm"),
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
          <ActionForm action={linkProjectAction.bind(null, projectId, "request")} submitLabel="Link request" className="flex items-end gap-2">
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
          <ActionForm action={linkProjectAction.bind(null, projectId, "change")} submitLabel="Link change" className="flex items-end gap-2">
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
    </div>
  );
}
