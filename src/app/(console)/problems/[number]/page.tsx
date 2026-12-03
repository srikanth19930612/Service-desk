import { mayDeleteAnyNote } from "@/lib/work/access";
import { ProblemApprovalsTab } from "@/components/problem-approvals";
import { ProblemConversationsTab, readConversationFilter } from "@/components/problem-conversations";
import { readConversationOpen } from "@/lib/problems/conversation-open";

const APPROVAL_STATUS_LABEL = { NOT_CONFIGURED: "Not configured", PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" } as const;
import { RecordAnnouncements } from "@/components/record-announcements";
import { RecordReminders, ReminderForm, ReminderList } from "@/components/reminders";
import {
  ActionGroup,
  ActionsMenu,
  AssocCount,
  AssocHeading,
  BackButton,
  CountBox,
  DetailRow,
  DetailSection,
  groupItem,
  groupPopover,
  MenuDisclosure,
  MenuItem,
  MetaChip,
  MetaSep,
  ModuleIcon,
  PrevNext,
  PropertiesPanel,
  PropRow,
  RecordScreen,
  StatusBand,
} from "@/components/screens";
import { myReminders } from "@/lib/reminders";
import { offersPickUp } from "@/lib/requests/pick-up";
import { trackView } from "@/lib/recent";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Checkbox, cx, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { AssetLinksPanel } from "@/components/asset-links";
import { CiLinksPanel } from "@/components/ci-links";
import { HistoryTab, TasksTab, TimeTab } from "@/components/work-tabs";
import { RecordAttachments } from "@/components/record-attachments";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { ciWhereFor } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { neighbourNumbers } from "@/lib/neighbours";
import { onlineUserIds } from "@/lib/presence";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";
import { loadProblemOptions } from "@/lib/problems/options";
import { problemWhereFor } from "@/lib/problems/scope";
import { releaseWhereFor } from "@/lib/releases/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor, type ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import {
  copyProblemAction,
  knownErrorAction,
  linkChangeToProblem,
  linkReleaseToProblem,
  linkRequestToProblem,
  pickUpProblem,
  problemTransitionAction,
  restoreProblemAction,
  revokeLifeCycleAction,
  saveSection,
  trashProblemAction,
  unlinkChangeFromProblem,
  unlinkReleaseFromProblem,
  unlinkRequestFromProblem,
} from "../actions";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import type { CurrentUser } from "@/lib/auth/session";
import type { ReactNode } from "react";
import { RecordFieldValues } from "@/components/record-field-inputs";
import { problemMoveButtons } from "@/lib/problems/life-cycle";
import { recordNumber } from "@/lib/record-number";

const TABS = [
  ["details", "Details"],
  ["analysis", "Analysis"],
  ["solution", "Solution"],
  ["tasks", "Tasks"],
  ["reminders", "Reminders"],
  ["approvals", "Approvals"],
  ["time", "Worklogs"],
  ["conversations", "Conversations"],
  ["associations", "Associations"],
  ["assets", "Assets"],
  ["cis", "CIs"],
  ["announcements", "Announcements"],
  ["history", "History"],
] as const;

/** An empty grid cell, so the next detail row starts in the right-hand column. */
function Gap() {
  return <div aria-hidden className="hidden sm:block" />;
}

export default async function ProblemPage({ params, searchParams }: PageProps<"/problems/[number]">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const sp = await searchParams;
  // The Notes tab became Conversations (notes are part of it), and the Requests tab became the
  // Associations tab's incidents (Phase 139); old links still land there.
  const askedTab = String(sp.tab ?? "details");
  const tab = askedTab === "notes" ? "conversations" : askedTab === "requests" ? "associations" : askedTab;
  const scope = problemWhereFor(user, "view");
  if (!scope || !Number.isInteger(number)) notFound();
  const include = {
    reportedBy: { select: { name: true } },
    technician: { select: { name: true } },
    group: { select: { name: true } },
    site: { select: { name: true } },
    priority: { select: { name: true, color: true } },
    impact: { select: { name: true } },
    urgency: { select: { name: true } },
    category: { select: { name: true } },
    subCategory: { select: { name: true } },
    item: { select: { name: true } },
    closureCode: { select: { name: true } },
    lifeCycle: { select: { name: true } },
    template: { select: { name: true } },
  } as const;
  let problem = await db.problem.findFirst({ where: { AND: [scope, { number }] }, include });
  // Trashed problems are visible to people who may restore them.
  const deleteScope = problemWhereFor(user, "delete");
  if (!problem && deleteScope) problem = await db.problem.findFirst({ where: { ...deleteScope, isDeleted: true, number }, include });
  if (!problem) notFound();
  await trackView(user.id, "Problem", problem.id);

  const editScope = problemWhereFor(user, "edit");
  // Previous and next follow the list: the problems this person can see, newest first.
  const listScope: Prisma.ProblemWhereInput = { AND: [scope, { isDeleted: false }] };
  // The association counts use the same scopes as the tabs and panels, so they never count
  // records this person cannot open (nor ones in the trash). No access to a module: no row.
  const rScope = requestWhereFor(user, "view");
  const cScope = changeWhereFor(user, "view");
  const relScope = releaseWhereFor(user, "view");
  const assetScope = assetWhereFor(user, "view");
  const ciScope = ciWhereFor(user, "view");
  const [settings, requestSettings, options, canEditRow, reminders, taskCounts, requestCount, changeCount, releasesInitiated, releasesCaused, assetCount, ciCount, online, neighbours] = await Promise.all([
    getSetting("itsm"),
    getSetting("requests"),
    loadProblemOptions(),
    editScope ? db.problem.count({ where: { AND: [editScope, { id: problem.id }] } }) : 0,
    myReminders(user.id, { problemId: problem.id, take: 20 }),
    db.workTask.groupBy({ by: ["status"], where: { problemId: problem.id }, _count: { _all: true } }),
    rScope ? db.request.count({ where: { AND: [rScope, { problemId: problem.id }] } }) : null,
    cScope ? db.changeProblemLink.count({ where: { problemId: problem.id, change: cScope } }) : null,
    // INITIATED: the problem started the release; CAUSED: the release caused the problem.
    relScope ? db.releaseProblemLink.count({ where: { problemId: problem.id, kind: "INITIATED", release: relScope } }) : null,
    relScope ? db.releaseProblemLink.count({ where: { problemId: problem.id, kind: "CAUSED", release: relScope } }) : null,
    assetScope ? db.problemAsset.count({ where: { problemId: problem.id, asset: assetScope } }) : null,
    ciScope ? db.problemCi.count({ where: { problemId: problem.id, ci: ciScope } }) : null,
    problem.technicianId ? onlineUserIds([problem.technicianId]) : new Set<string>(),
    neighbourNumbers(db.problem.findFirst, listScope, problem.number),
  ]);
  const canEdit = canEditRow > 0;
  const canClose = can(user, "problems", "close");
  const canAssign = can(user, "problems", "assign");
  const ref = `${settings.problemPrefix}${problem.number}`;
  const owner = { kind: "problem" as const, id: problem.id };
  const status = PROBLEM_STATUS_LABEL[problem.status];
  const moves = await db.$transaction((tx) => problemMoveButtons(tx, problem, user.id));
  const tasksTotal = taskCounts.reduce((n, t) => n + t._count._all, 0);
  const tasksDone = taskCounts.find((t) => t.status === "COMPLETED")?._count._all ?? 0;
  const isOnline = problem.technicianId ? online.has(problem.technicianId) : false;
  const tabHref = (key: string) => `/problems/${number}?tab=${key}`;
  const statusBadge = (
    <Badge color={status.color} shape="square">
      {status.label}
    </Badge>
  );
  const priorityBadge = problem.priority ? (
    <Badge color={problem.priority.color} shape="square">
      {problem.priority.name}
    </Badge>
  ) : null;

  // The properties card beside every tab, as the reference shows it.
  const properties = (
    <PropertiesPanel>
      <PropRow label="Problem ID">{ref}</PropRow>
      <PropRow label="Status">{statusBadge}</PropRow>
      <PropRow label="Life cycle">{problem.lifeCycle?.name ?? "Not assigned"}</PropRow>
      <PropRow label="Template">{problem.template?.name}</PropRow>
      <PropRow label="Priority">{priorityBadge}</PropRow>
      <PropRow label="Known error">{problem.knownError ? "Yes" : "No"}</PropRow>
      <PropRow label="Technician">
        {problem.technician ? (
          <span className="inline-flex items-center gap-1.5">
            <span role="img" aria-label={isOnline ? "Online" : "Offline"} title={isOnline ? "Online" : "Offline"} className={cx("h-2 w-2 shrink-0 rounded-full", isOnline ? "bg-green-500" : "bg-slate-300")} />
            {problem.technician.name}
          </span>
        ) : null}
      </PropRow>
      <PropRow label="Group">{problem.group?.name}</PropRow>
      <PropRow label="Tasks">
        <span className="flex items-center gap-2">
          <span className="h-1 w-20 overflow-hidden rounded-full bg-indigo-100" aria-hidden>
            <span className="block h-full bg-indigo-500" style={{ width: `${tasksTotal ? Math.round((tasksDone / tasksTotal) * 100) : 0}%` }} />
          </span>
          <span className="text-[0.8rem] font-normal">
            {tasksDone} / {tasksTotal}
          </span>
        </span>
      </PropRow>
      <PropRow label="Reminders">
        <CountBox>{reminders.length}</CountBox>
      </PropRow>
      <PropRow label="Approval status">{APPROVAL_STATUS_LABEL[problem.approvalStatus]}</PropRow>
      <PropRow label="Due by">{problem.dueAt ? formatDateTime(problem.dueAt) : null}</PropRow>
      <div className="mt-2">
        <AssocHeading>Associations</AssocHeading>
      </div>
      <div className="mt-1">
        {requestCount === null ? null : <AssocCount label="Associated incidents" count={requestCount} href={tabHref("associations")} />}
        {changeCount === null ? null : <AssocCount label="Associated changes" count={changeCount} href={tabHref("associations")} />}
        {releasesInitiated === null ? null : <AssocCount label="Releases caused by problem" count={releasesInitiated} href={tabHref("associations")} />}
        {releasesCaused === null ? null : <AssocCount label="Release that initiated problem" count={releasesCaused} href={tabHref("associations")} />}
        {assetCount === null ? null : <AssocCount label="Assets involved" count={assetCount} href={tabHref("assets")} />}
        {ciCount === null ? null : <AssocCount label="CIs involved" count={ciCount} href={tabHref("cis")} />}
      </div>
    </PropertiesPanel>
  );

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/problems" label="problems" />
          {problem.isDeleted ? (
            <ActionGroup>
              <ConfirmButton variant="group" action={restoreProblemAction.bind(null, problem.id)} label="Restore" />
            </ActionGroup>
          ) : (
            <ActionGroup>
              {canEdit ? (
                <Link href={`/problems/${number}/edit`} className={groupItem}>
                  Edit
                </Link>
              ) : null}
              {canEdit && offersPickUp(problem.technicianId) && canAssign ? <ConfirmButton variant="group" action={pickUpProblem.bind(null, problem.id)} label="Pick up" /> : null}
              {canEdit && canAssign ? (
                <details className="relative">
                  <summary className={groupItem}>Assign</summary>
                  <div className={groupPopover}>
                    <ActionForm action={saveSection.bind(null, problem.id, "assignment")} submitLabel="Assign" className="space-y-3">
                      <Field label="Group" name="groupId" id="assign-group">
                        <Select id="assign-group" name="groupId" options={options.group} placeholder="— None —" defaultValue={problem.groupId ?? ""} />
                      </Field>
                      <Field label="Technician" name="technicianId" id="assign-technician">
                        <Select id="assign-technician" name="technicianId" options={options.technician} placeholder="— None —" defaultValue={problem.technicianId ?? ""} />
                        <FieldError name="technicianId" />
                      </Field>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
              <Link href={`/print/problems/${number}`} target="_blank" className={groupItem}>
                Print
              </Link>
            </ActionGroup>
          )}
        </>
      }
      menu={
        problem.isDeleted ? null : (
          // Phase 197: the reference's Actions, in its order; each opens the tab and form that does it.
          <ActionsMenu>
            {canEdit ? <MenuItem href={`/problems/${number}?tab=conversations&open=note#add-note`}>Add note</MenuItem> : null}
            {canEdit ? <MenuItem href={`/problems/${number}?tab=tasks#add-task`}>Add task</MenuItem> : null}
            {canEdit ? <MenuItem href={`/problems/${number}/tasks/from-template`}>Add task from template</MenuItem> : null}
            {canEdit ? <MenuItem href={`/problems/${number}?tab=time#add-worklog`}>Add worklog</MenuItem> : null}
            {canEdit ? (
              <ConfirmButton variant="menu" action={knownErrorAction.bind(null, problem.id, !problem.knownError)} label={problem.knownError ? "Unmark known error" : "Mark as known error"} />
            ) : null}
            <MenuDisclosure item="reminder" label="Add reminder">
              <ReminderForm problemId={problem.id} idPrefix="problem-reminder" defaultNote="Follow up" />
              {reminders.length ? (
                <div className="mt-3">
                  <ReminderList rows={reminders} settings={requestSettings} showRequest={false} />
                </div>
              ) : null}
            </MenuDisclosure>
            {can(user, "problems", "create") ? <ConfirmButton variant="menu" action={copyProblemAction.bind(null, problem.id)} label="Copy problem" confirm="Create a new problem with the same details?" /> : null}
            {deleteScope ? <ConfirmButton variant="menu" action={trashProblemAction.bind(null, problem.id)} label="Delete problem" confirm="Move this problem to the trash?" /> : null}
            {canEdit && moves !== null ? (
              <ConfirmButton variant="menu" action={revokeLifeCycleAction.bind(null, problem.id)} label="Revoke life cycle" confirm="Let this problem change status freely from now on?" />
            ) : null}
            {canEdit ? <MenuItem href={`/problems/${number}?tab=announcements#new-announcement`}>Make an announcement</MenuItem> : null}
            {canEdit ? <MenuItem href={`/problems/${number}?tab=conversations&notify=addresses#send-notification`}>Send notification</MenuItem> : null}
            {canEdit ? <MenuItem href={`/problems/${number}?tab=conversations&notify=technicians#send-notification`}>Notify incident technicians</MenuItem> : null}
            {canEdit ? <MenuItem href={`/problems/${number}?tab=conversations&notify=requesters#send-notification`}>Notify incident requesters</MenuItem> : null}
          </ActionsMenu>
        )
      }
      prevNext={<PrevNext prevHref={neighbours.newer ? `/problems/${neighbours.newer}` : null} nextHref={neighbours.older ? `/problems/${neighbours.older}` : null} noun="problem" />}
      icon={<ModuleIcon module="problem" size="lg" />}
      reference={ref}
      title={problem.title}
      badges={
        <>
          {problem.knownError ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[0.8rem] font-medium text-amber-800">Known error</span> : null}
          {problem.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
        </>
      }
      meta={
        <>
          <MetaChip>{problem.template?.name ?? "Problem"}</MetaChip>
          <MetaSep />
          <span>
            Reported by <span className="text-indigo-600">{problem.reportedBy?.name ?? "unknown"}</span> on {formatDateTime(problem.createdAt)}
          </span>
        </>
      }
      band={
        <StatusBand status={statusBadge}>
          {moves !== null ? (
            <>
              <div className="text-[0.8rem] text-sd-muted">Transitions{problem.lifeCycle ? ` (${problem.lifeCycle.name})` : ""}</div>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {moves.length === 0 ? <span className="text-[0.8667rem] text-sd-muted">No move is open to you from this status.</span> : null}
                {canEdit
                  ? moves.map((m) => (
                      <ConfirmButton
                        key={m.toStatusId}
                        variant="group"
                        className="rounded border border-sd-input"
                        action={problemTransitionAction.bind(null, problem.id, m.toStatusId)}
                        label={m.label ?? PROBLEM_STATUS_LABEL[m.toStatusId as keyof typeof PROBLEM_STATUS_LABEL].label}
                      />
                    ))
                  : null}
              </div>
            </>
          ) : null}
        </StatusBand>
      }
      tabs={TABS.map(([key, label]) => ({ key, label, href: tabHref(key) }))}
      current={tab}
      aside={
        <>
          {properties}
          <RecordAttachments kind="problem" recordId={problem.id} canEdit={canEdit} />
        </>
      }
    >
      {tab === "analysis" ? (
        <Card className="p-5">
          <ActionForm action={saveSection.bind(null, problem.id, "analysis")} hideSubmit={!canEdit} className="space-y-4">
            <Field label="Impact details" name="impactDetails" hint="Who and what is affected, and how badly.">
              <Textarea name="impactDetails" rows={4} defaultValue={problem.impactDetails ?? ""} disabled={!canEdit} />
            </Field>
            <Field label="Root cause" name="rootCause">
              <Textarea name="rootCause" rows={4} defaultValue={problem.rootCause ?? ""} disabled={!canEdit} />
              <FieldError name="rootCause" />
            </Field>
            <Field label="Symptoms" name="symptoms" hint="What users notice; helps match new incidents to this problem.">
              <Textarea name="symptoms" rows={4} defaultValue={problem.symptoms ?? ""} disabled={!canEdit} />
            </Field>
          </ActionForm>
        </Card>
      ) : tab === "solution" ? (
        <Card className="p-5">
          <ActionForm action={saveSection.bind(null, problem.id, "solution")} hideSubmit={!canEdit} className="space-y-4">
            <Field label="Workaround" name="workaround" hint="Shown to technicians on every linked request.">
              <Textarea name="workaround" rows={4} defaultValue={problem.workaround ?? ""} disabled={!canEdit} />
              <FieldError name="workaround" />
            </Field>
            <input type="hidden" name="knownErrorPresent" value="1" />
            <Checkbox name="knownError" label="This is a known error (root cause found, workaround documented)" defaultChecked={problem.knownError} disabled={!canEdit} />
            <Field label="Resolution" name="resolution" hint="The permanent fix.">
              <Textarea name="resolution" rows={4} defaultValue={problem.resolution ?? ""} disabled={!canEdit} />
              <FieldError name="resolution" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Status" name="status">
                <Select
                  name="status"
                  options={PROBLEM_STATUSES.filter((s) => canClose || !["RESOLVED", "CLOSED", "CANCELLED"].includes(s) || s === problem.status).map((s) => ({
                    value: s,
                    label: PROBLEM_STATUS_LABEL[s].label,
                  }))}
                  defaultValue={problem.status}
                  disabled={!canEdit}
                />
                <FieldError name="status" />
              </Field>
              <Field label="Closure code" name="closureCodeId">
                <Select name="closureCodeId" options={options.problemClosureCode} placeholder="— None —" defaultValue={problem.closureCodeId ?? ""} disabled={!canEdit} />
              </Field>
              <Field label="Closure comments" name="closureComments">
                <Input name="closureComments" defaultValue={problem.closureComments ?? ""} disabled={!canEdit} />
              </Field>
            </div>
          </ActionForm>
        </Card>
      ) : tab === "assets" ? (
        <AssetLinksPanel kind="problem" ownerId={problem.id} canEdit={canEdit} user={user} />
      ) : tab === "cis" ? (
        <CiLinksPanel kind="problem" ownerId={problem.id} canEdit={canEdit} user={user} showImpact />
      ) : tab === "associations" ? (
        <AssociationsTab
          problemId={problem.id}
          problemNumber={problem.number}
          canEdit={canEdit && !problem.isDeleted}
          user={user}
          prefixes={settings}
          incidents={<RequestsTab problemId={problem.id} canEdit={canEdit} prefixes={requestSettings} userScope={user} />}
        />
      ) : tab === "tasks" ? (
        <TasksTab owner={owner} canEdit={canEdit} technicians={options.technician} added={sp.added} />
      ) : tab === "conversations" ? (
        <ProblemConversationsTab
          problem={problem}
          userId={user.id}
          canEdit={canEdit}
          canDeleteAnyNote={canEdit && (await mayDeleteAnyNote(user, { kind: "problem", id: problem.id }))}
          filter={readConversationFilter(sp)}
          open={readConversationOpen(sp)}
        />
      ) : tab === "approvals" ? (
        <ProblemApprovalsTab problem={problem} userId={user.id} canEdit={canEdit} />
      ) : tab === "time" ? (
        <TimeTab owner={owner} userId={user.id} canEdit={canEdit} types={options.worklogType} />
      ) : tab === "reminders" ? (
        <RecordReminders kind="problem" recordId={problem.id} userId={user.id} />
      ) : tab === "announcements" ? (
        <RecordAnnouncements kind="problem" recordId={problem.id} viewer={user} canEdit={canEdit} defaults={{ title: problem.title, body: problem.description }} />
      ) : tab === "history" ? (
        <HistoryTab owner={owner} />
      ) : (
        <>
          <div className="space-y-4">
            <DetailSection title="Details">
              <DetailRow label="Reported by">{problem.reportedBy?.name}</DetailRow>
              <DetailRow label="Site">{problem.site?.name}</DetailRow>
              <DetailRow label="Impact">{problem.impact?.name}</DetailRow>
              <DetailRow label="Group">{problem.group?.name}</DetailRow>
              <DetailRow label="Urgency">{problem.urgency?.name}</DetailRow>
              <DetailRow label="Technician">{problem.technician?.name}</DetailRow>
              <DetailRow label="Priority">{priorityBadge}</DetailRow>
              <DetailRow label="Status">{statusBadge}</DetailRow>
            </DetailSection>
            <DetailSection title="CSI section">
              <DetailRow label="Category">{problem.category?.name}</DetailRow>
              <DetailRow label="Sub category">{problem.subCategory?.name}</DetailRow>
              <DetailRow label="Item">{problem.item?.name}</DetailRow>
            </DetailSection>
            <DetailSection title="Dates">
              <DetailRow label="Due by">{problem.dueAt ? formatDateTime(problem.dueAt) : null}</DetailRow>
              <DetailRow label="Resolved">{problem.resolvedAt ? formatDateTime(problem.resolvedAt) : null}</DetailRow>
              <DetailRow label="Services affected">{problem.servicesAffected}</DetailRow>
              <DetailRow label="Closed">{problem.closedAt ? formatDateTime(problem.closedAt) : null}</DetailRow>
              <Gap />
              <DetailRow label="Closure code">{problem.closureCode?.name}</DetailRow>
            </DetailSection>
          </div>
          <RecordFieldValues module="PROBLEM" values={problem.customFields} />
          <Card className="p-5">
            <h2 className="mb-2 text-sm font-semibold">Description</h2>
            <p className="text-sm whitespace-pre-wrap text-slate-700">{problem.description || "No description."}</p>
            {problem.workaround ? (
              <div className="mt-4 rounded-md bg-amber-50 p-3 text-sm">
                <div className="mb-1 font-medium text-amber-900">Workaround</div>
                <p className="whitespace-pre-wrap text-amber-900">{problem.workaround}</p>
              </div>
            ) : null}
          </Card>
        </>
      )}
    </RecordScreen>
  );
}

/**
 * The reference's Associations tab (Phase 139): the problem's incidents (the former Requests tab),
 * the changes linked to it, the releases it started ("Releases caused by problem") and the one
 * release that caused it ("Release that initiated problem"), each attached by number, detached,
 * or started from here.
 */
async function AssociationsTab({
  problemId,
  problemNumber,
  canEdit,
  user,
  prefixes,
  incidents,
}: {
  problemId: string;
  problemNumber: number;
  canEdit: boolean;
  user: CurrentUser;
  prefixes: { changePrefix: string; releasePrefix: string };
  incidents: ReactNode;
}) {
  const cScope = changeWhereFor(user, "view");
  const relScope = releaseWhereFor(user, "view");
  const [changes, releases] = await Promise.all([
    cScope
      ? db.changeProblemLink.findMany({
          where: { problemId, change: { AND: [cScope, { isDeleted: false }] } },
          orderBy: { createdAt: "asc" },
          include: { change: { include: { status: { select: { name: true, color: true } }, owner: { select: { name: true } }, priority: { select: { name: true } } } } },
        })
      : null,
    relScope
      ? db.releaseProblemLink.findMany({
          where: { problemId, release: { AND: [relScope, { isDeleted: false }] } },
          orderBy: { createdAt: "asc" },
          include: { release: { include: { status: { select: { name: true, color: true } }, engineer: { select: { name: true } }, priority: { select: { name: true } }, type: { select: { name: true } } } } },
        })
      : null,
  ]);
  const releaseRows = (kind: "INITIATED" | "CAUSED") => (
    <Table head={["Release", "Title", "Type", "Stage", "Status", "Priority", "Release engineer", ""]} empty="No release attached.">
      {(releases ?? [])
        .filter((l) => l.kind === kind)
        .map((l) => (
          <tr key={l.releaseId}>
            <Td className="whitespace-nowrap">
              <Link href={`/releases/${l.release.number}`} className="text-indigo-700 hover:underline">
                {prefixes.releasePrefix}
                {l.release.number}
              </Link>
            </Td>
            <Td>{l.release.title}</Td>
            <Td>{l.release.type?.name ?? "—"}</Td>
            <Td>{RELEASE_STAGE_LABEL[l.release.stage] ?? l.release.stage}</Td>
            <Td>
              <Badge color={l.release.status.color}>{l.release.status.name}</Badge>
            </Td>
            <Td>{l.release.priority?.name ?? "—"}</Td>
            <Td>{l.release.engineer?.name ?? "—"}</Td>
            <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkReleaseFromProblem.bind(null, problemId, l.releaseId)} label="Detach" variant="ghost" /> : null}</Td>
          </tr>
        ))}
    </Table>
  );
  const attach = (kind: "INITIATED" | "CAUSED", label: string, hint: string) => (
    <ActionForm action={linkReleaseToProblem.bind(null, problemId, kind)} submitLabel={label} className="flex flex-wrap items-end gap-3">
      <Field label="Release number" name="release" id={`release-${kind}`} hint={hint}>
        <Input id={`release-${kind}`} name="release" placeholder={`${prefixes.releasePrefix}1`} className="w-40" />
        <FieldError name="release" />
      </Field>
    </ActionForm>
  );
  return (
    <div className="space-y-6">
      {requestWhereFor(user, "view") ? (
        <section aria-label="Associated incidents" className="space-y-3">
          <h2 className="font-semibold text-slate-900">Associated incidents</h2>
          {incidents}
        </section>
      ) : null}
      {changes ? (
        <section aria-label="Associated changes" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">Associated changes</h2>
            {canEdit && can(user, "changes", "create") ? (
              <Link href={`/changes/new?fromProblem=${problemNumber}`} className="text-sm text-indigo-700 hover:underline">
                New change
              </Link>
            ) : null}
          </div>
          <Table head={["Change", "Title", "Change owner", "Stage", "Status", "Priority", ""]} empty="No change attached.">
            {changes.map((l) => (
              <tr key={l.changeId}>
                <Td className="whitespace-nowrap">
                  <Link href={`/changes/${l.change.number}`} className="text-indigo-700 hover:underline">
                    {prefixes.changePrefix}
                    {l.change.number}
                  </Link>
                </Td>
                <Td>{l.change.title}</Td>
                <Td>{l.change.owner?.name ?? "—"}</Td>
                <Td>{CHANGE_STAGE_LABEL[l.change.stage] ?? l.change.stage}</Td>
                <Td>
                  <Badge color={l.change.status.color}>{l.change.status.name}</Badge>
                </Td>
                <Td>{l.change.priority?.name ?? "—"}</Td>
                <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkChangeFromProblem.bind(null, problemId, l.changeId)} label="Detach" variant="ghost" /> : null}</Td>
              </tr>
            ))}
          </Table>
          {canEdit ? (
            <ActionForm action={linkChangeToProblem.bind(null, problemId)} submitLabel="Attach change" className="flex flex-wrap items-end gap-3">
              <Field label="Change number" name="change">
                <Input name="change" placeholder={`${prefixes.changePrefix}1`} className="w-40" />
                <FieldError name="change" />
              </Field>
            </ActionForm>
          ) : null}
        </section>
      ) : null}
      {releases ? (
        <>
          <section aria-label="Releases caused by problem" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-slate-900">Releases caused by problem</h2>
              {canEdit && can(user, "releases", "create") ? (
                <Link href={`/releases/new?fromProblem=${problemNumber}`} className="text-sm text-indigo-700 hover:underline">
                  New release
                </Link>
              ) : null}
            </div>
            {releaseRows("INITIATED")}
            {canEdit ? attach("INITIATED", "Attach release", "A release this problem started.") : null}
          </section>
          <section aria-label="Release that initiated problem" className="space-y-3">
            <h2 className="font-semibold text-slate-900">Release that initiated problem</h2>
            {releaseRows("CAUSED")}
            {canEdit ? attach("CAUSED", "Set release", "The release that caused this problem; it takes the place of any other.") : null}
          </section>
        </>
      ) : null}
      {!changes && !releases && !requestWhereFor(user, "view") ? <p className="text-sm text-slate-500">You have no access to requests, changes or releases.</p> : null}
    </div>
  );
}

async function RequestsTab({
  problemId,
  canEdit,
  prefixes,
  userScope,
}: {
  problemId: string;
  canEdit: boolean;
  prefixes: { incidentPrefix: string; servicePrefix: string };
  userScope: ScopedUser;
}) {
  const scope = requestWhereFor(userScope, "view");
  const [visible, total] = await Promise.all([
    scope
      ? db.request.findMany({
          where: { AND: [scope, { problemId }] },
          orderBy: { createdAt: "desc" },
          take: 200,
          include: { status: { select: { name: true, color: true } }, requester: { select: { name: true } } },
        })
      : [],
    db.request.count({ where: { problemId, isDeleted: false } }),
  ]);
  return (
    <div className="space-y-4">
      <Table head={["Request", "Subject", "Requester", "Status", "Raised", ""]} empty="No requests linked yet.">
        {visible.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap">
              <Link href={`/requests/${r.number}`} className="text-indigo-700 hover:underline">
                {formatRef(r, prefixes)}
              </Link>
            </Td>
            <Td>{r.subject}</Td>
            <Td>{r.requester.name}</Td>
            <Td>
              <Badge color={r.status.color}>{r.status.name}</Badge>
            </Td>
            <Td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</Td>
            <Td className="text-right">
              {canEdit ? <ConfirmButton action={unlinkRequestFromProblem.bind(null, problemId, r.id)} label="Unlink" variant="ghost" /> : null}
            </Td>
          </tr>
        ))}
      </Table>
      {total > visible.length ? <p className="text-xs text-slate-500">{total - visible.length} more linked requests are outside your access.</p> : null}
      {canEdit ? (
        <Card className="p-4">
          <ActionForm action={linkRequestToProblem.bind(null, problemId)} submitLabel="Link request" className="flex flex-wrap items-end gap-3">
            <Field label="Request number" name="request">
              <Input name="request" placeholder="INC-12" className="w-40" />
              <FieldError name="request" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
