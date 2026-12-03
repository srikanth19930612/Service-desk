import { mayDeleteAnyNote } from "@/lib/work/access";
import { RecordAnnouncements } from "@/components/record-announcements";
import { RecordReminders } from "@/components/reminders";
import { customRoleHolders, stageRights, stageSignOff } from "@/lib/stage-roles";
import { trackView } from "@/lib/recent";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ActionForm, ConfirmButton, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { Badge, Card, cx, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { AssetLinksPanel } from "@/components/asset-links";
import { CiLinksPanel } from "@/components/ci-links";
import {
  ActionGroup,
  ActionsMenu,
  MenuItem,
  AssocCount,
  AssocHeading,
  BackButton,
  DetailRow,
  DetailSection,
  groupItem,
  groupPopover,
  MenuDisclosure,
  ModuleIcon,
  PrevNext,
  PropertiesPanel,
  PropRow,
  RecordScreen,
  StageNav,
  StatusBand,
} from "@/components/screens";
import { HistoryTab, TasksTab, TimeTab } from "@/components/work-tabs";
import { readConversationFilter } from "@/components/conversations-tab";
import { RecordConversationsTab } from "@/components/record-conversations";
import { PlanSections } from "@/components/plan-sections";
import { NextReview, StageScheduleBlock } from "@/components/release-stage-schedule";
import { stageUpdates } from "@/lib/stage-updates";
import { saveReleaseNextReviewAction, saveReleaseStageScheduleAction } from "../actions";
import { releaseStageSchedules } from "@/lib/releases/service";
import { associatedChangesLine, keptChangesNote } from "@/lib/releases/downtime-unseen";
import { ciChoiceLabel, downtimeCiChoices } from "@/lib/cmdb/downtime-cis";
import { unseenLinks } from "@/lib/involved-unseen";
import { EMPTY_SCHEDULE, hasStageSchedule } from "@/lib/releases/stage-schedule";
import { readConversationOpen } from "@/lib/problems/conversation-open";
import { RecordAttachments, StageFileBox } from "@/components/record-attachments";
import { boxesOf } from "@/lib/releases/file-boxes";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "@/lib/projects/trash";
import { neighbourNumbers } from "@/lib/neighbours";
import { loadReleaseOptions } from "@/lib/releases/options";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_ROLES, RELEASE_STAGE_ICON, RELEASE_STAGE_KEYS, RELEASE_STAGE_LABEL, type ReleaseStageKey } from "@/lib/releases/stages";
import { requestWhereFor, type ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { offersPickUp } from "@/lib/requests/pick-up";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { DateTime } from "luxon";
import { CalendarDays, ChevronDown, Workflow } from "lucide-react";
import { formatRef } from "@/lib/requests/ref";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { problemWhereFor } from "@/lib/problems/scope";
import { RELEASE_PROBLEM_KINDS } from "@/lib/record-links";
import { APPROVAL_STAGES, releaseApprovalLevels } from "@/lib/releases/approvals";
import { adHocDelegationOn, approvalScopeFor } from "@/lib/delegation";
import { delegateLevelApprovalAction, takeBackLevelApprovalAction } from "@/app/approvals/delegation-actions";
import { StageApprovals } from "@/components/stage-approvals";
import { addReleaseApprovalLevelAction, decideReleaseApprovalAction, deleteReleaseApprovalLevelAction } from "../approval-actions";
import { toLocalInput } from "@/lib/local-time";
import { RELEASE_REQUEST_KINDS } from "@/lib/requests/associations";
import { projectWhereFor } from "@/lib/projects/service";
import { recordNumber } from "@/lib/record-number";
import { addSubReleaseAction, advanceReleaseAction, approveReleaseStageAction, assignReleaseAction, pickUpReleaseAction, cancelReleaseAction, deleteReleaseDowntimeAction, linkChangeAction, linkReleaseMilestoneAction, linkReleaseProblemAction, linkReleaseProjectAction, linkReleaseRequestAction, removeParentReleaseAction, removeSubReleaseAction, restoreReleaseAction, saveReleaseClosure, saveReleaseDowntimeAction, saveReleaseNote, saveReleasePlan, sendBackReleaseAction, setParentReleaseAction, setReleaseStatusAction, trashReleaseAction, unlinkChangeAction, unlinkReleaseMilestoneAction, unlinkReleaseProblemAction, unlinkReleaseProjectAction, unlinkReleaseRequestAction } from "../actions";

/** The record's sections, listed under the stages in the left column. */
const SECTIONS = [
  ["overview", "Overview"],
  ["planning", "Planning"],
  ["stages", "Stage notes"],
  ["changes", "Changes"],
  ["requests", "Requests"],
  ["problems", "Problems"],
  ["projects", "Projects"],
  ["milestones", "Milestones"],
  ["sub", "Sub releases"],
  ["assets", "Assets"],
  ["cis", "CIs"],
  ["tasks", "Tasks"],
  ["conversations", "Conversations"],
  ["time", "Worklogs"],
  ["reminders", "Reminders"],
  ["announcements", "Announcements"],
  ["history", "History"],
] as const;

const HISTORY_LABELS: Record<string, string> = {
  "release.created": "Release created",
  // Phase 199: Copy release.
  "release.copied": "Copied to a new release",
  "release.copied_from": "Copied from another release",
  // Phase 200: Send notification.
  "release.notified": "Notification sent",
  // Phase 202: a stage's own schedule.
  "release.stage_schedule": "Stage schedule changed",
  "release.stage_approved": "Stage signed off",
  "announcement.added": "Announcement added",
  "announcement.deleted": "Announcement deleted",
  "release.updated": "Updated",
  "release.status": "Status changed",
  "release.stage": "Moved to the next stage",
  "release.sent_back": "Sent back",
  "release.cancelled": "Cancelled",
  "release.stage_note": "Stage note saved",
  "release.change_linked": "Change linked",
  "release.change_unlinked": "Change unlinked",
  "release.request_linked": "Request linked",
  "release.request_unlinked": "Request unlinked",
  "release.trashed": "Moved to trash",
  "release.parent_set": "Put under a parent release",
  "release.parent_removed": "Taken out of the parent release",
  "release.sub_added": "Sub release added",
  "release.sub_removed": "Sub release removed",
  "release.downtime_added": "Downtime added",
  "release.downtime_updated": "Downtime changed",
  "release.downtime_deleted": "Downtime deleted",
  "release.approval_level_added": "Approval level added",
  "release.approval_level_deleted": "Approval level deleted",
  "release.approval_sent": "Sent for approval",
  "release.approval_approved": "Approved",
  "release.approval_rejected": "Rejected",
  // Phase 262: ad-hoc delegation of one approval.
  "release.approval_delegated": "Approval delegated",
  "release.approval_delegation_taken_back": "Approval taken back",
  "release.problem_linked": "Problem linked",
  "release.problem_unlinked": "Problem unlinked",
  "release.project_linked": "Project linked",
  "release.project_unlinked": "Project unlinked",
  "release.milestone_linked": "Milestone linked",
  "release.milestone_unlinked": "Milestone unlinked",
  "release.restored": "Restored from trash",
};

/** The selects and comment boxes of the status band. */
const bandControl = "h-[1.7333rem] rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";
// SubmitButton is a 30px primary button; these wrappers make it the band's 26px size.
const bandSubmit = "[&>button]:h-[1.7333rem] [&>button]:px-2.5 [&>button]:text-[0.8rem]";
// Outline look for Update status; transparent rather than white, as the dark theme only darkens the bg-white class itself.
const bandSecondary = cx(bandSubmit, "[&>button]:border [&>button]:border-sd-input [&>button]:bg-transparent [&>button]:font-normal [&>button]:text-sd-text [&>button]:hover:bg-sd-bubble");

/** A 26px outline button of the action bar (Scheduler, Workflow), as on the change page. */
const barButton = "inline-flex h-[1.7333rem] items-center gap-1.5 rounded border border-sd-input bg-white px-2.5 text-[0.8667rem] text-sd-text hover:bg-slate-50";

export default async function ReleasePage({ params, searchParams }: PageProps<"/releases/[number]">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const sp = await searchParams;
  // Phase 200: the Notes tab became Conversations (notes are part of it), as on problems.
  const askedTab = String(sp.tab ?? "overview");
  const tab = askedTab === "notes" ? "conversations" : askedTab;
  const scope = releaseWhereFor(user, "view");
  if (!scope || !Number.isInteger(number)) notFound();
  const include = {
    status: true,
    priority: { select: { name: true, color: true } },
    risk: { select: { name: true, color: true } },
    site: { select: { name: true } },
    group: { select: { name: true } },
    closureCode: { select: { name: true } },
    type: { select: { name: true } },
    impact: { select: { name: true } },
    urgency: { select: { name: true } },
    category: { select: { name: true } },
    subCategory: { select: { name: true } },
    item: { select: { name: true } },
    reason: { select: { name: true } },
    requester: { select: { name: true } },
    manager: { select: { name: true } },
    engineer: { select: { name: true } },
    reviewer: { select: { name: true } },
    uatOwner: { select: { name: true } },
    devHead: { select: { name: true } },
    qaManager: { select: { name: true } },
  } as const;
  let release = await db.release.findFirst({ where: { AND: [scope, { number }] }, include });
  const deleteScope = releaseWhereFor(user, "delete");
  if (!release && deleteScope) release = await db.release.findFirst({ where: { ...deleteScope, isDeleted: true, number }, include });
  if (!release) notFound();
  await trackView(user.id, "Release", release.id);

  const editScope = releaseWhereFor(user, "edit");
  // Previous and next follow the list: the releases this person can see, newest first.
  const listScope: Prisma.ReleaseWhereInput = { AND: [scope, { isDeleted: false }] };
  // The association counts use the same scopes as the tabs, so they never count records this
  // person cannot open (nor ones in the trash). No access to a module: no row.
  const cScope = changeWhereFor(user, "view");
  const rScope = requestWhereFor(user, "view");
  const pScope = problemWhereFor(user, "view");
  const [settings, options, editable, taskCounts, changeCount, requestCount, problemCount, subCount, neighbours, projectCount, milestoneCount] = await Promise.all([
    getSetting("itsm"),
    loadReleaseOptions(),
    editScope ? db.release.count({ where: { AND: [editScope, { id: release.id }] } }) : 0,
    db.workTask.groupBy({ by: ["status"], where: { releaseId: release.id }, _count: { _all: true } }),
    cScope ? db.releaseChangeLink.count({ where: { releaseId: release.id, change: cScope } }) : null,
    rScope ? db.requestRelease.groupBy({ by: ["kind"], where: { releaseId: release.id, request: rScope }, _count: { _all: true } }) : null,
    pScope ? db.releaseProblemLink.count({ where: { releaseId: release.id, problem: pScope } }) : null,
    db.release.count({ where: { AND: [scope, { parentId: release.id, isDeleted: false }] } }),
    neighbourNumbers(db.release.findFirst, listScope, release.number),
    db.releaseProjectLink.count({ where: { releaseId: release.id } }),
    db.releaseMilestoneLink.count({ where: { releaseId: release.id } }),
  ]);
  const open = !release.completedAt && !release.isDeleted;
  // The person's release roles decide which stages they may edit, see and sign off (Setup > Release roles).
  const [rights, signOff, customRoles] = await Promise.all([stageRights(user, "RELEASE", release.id), stageSignOff("RELEASE", release.id), customRoleHolders("RELEASE", release.id)]);
  // Each stage's approval levels (Phase 134), the approvals the viewer decides (Phase 262: those in
  // their scope, ad-hoc delegations included), and approvers to pick; and (Phase 263) whether
  // approvals may be delegated from the stage.
  const adHoc = tab === "stages" && (await adHocDelegationOn());
  const [approvalLevels, actFor, approverChoices] =
    tab === "stages"
      ? await Promise.all([
          releaseApprovalLevels(release.id),
          approvalScopeFor(db, user.id).then((scope) =>
            db.releaseApproval.findMany({ where: { AND: [scope, { level: { releaseId: release.id } }] }, select: { id: true } }).then((rows) => rows.map((r) => r.id)),
          ),
          db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN" }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 500 }),
        ])
      : [[], [], []];
  const mayEditStage = (stage: string) => editable > 0 && open && Boolean(rights?.canEdit(stage));
  // Phase 203: a box's files follow the release's own Attachments (a file is not a field, so a closed
  // release still takes one), with the box's own stage under the person's release roles.
  const mayFillBox = (stage: string) => editable > 0 && !release.isDeleted && Boolean(rights?.canEdit(stage));
  // Phase 202: the stages' own schedules, for the Stage notes tab.
  const stageSchedules: Awaited<ReturnType<typeof releaseStageSchedules>> = tab === "stages" ? await releaseStageSchedules(release.id) : {};
  // Phase 206: who last updated each stage.
  const updatesByStage = tab === "stages" ? await stageUpdates("release", release.id, RELEASE_STAGE_KEYS) : {};
  const canEdit = mayEditStage(release.stage);
  const canSignOff = open && Boolean(signOff?.needed && !signOff.given && rights?.canApprove(release.stage));
  const ref = `${settings.releasePrefix}${release.number}`;
  const owner = { kind: "release" as const, id: release.id };
  const current = RELEASE_STAGE_KEYS.indexOf(release.stage);
  const next = RELEASE_STAGE_KEYS[current + 1];
  const earlier = RELEASE_STAGE_KEYS.slice(0, current);
  const stageStatuses = options.stageStatus.filter((s) => s.stage === release.stage && !s.isSystem);
  const notes = (release.stageNotes as Record<string, string> | null) ?? {};
  const stageLabel = RELEASE_STAGE_LABEL[release.stage] ?? release.stage;
  const StageIcon = RELEASE_STAGE_ICON[release.stage as ReleaseStageKey] ?? RELEASE_STAGE_ICON.submission;
  const tasksTotal = taskCounts.reduce((n, t) => n + t._count._all, 0);
  const tasksDone = taskCounts.find((t) => t.status === "COMPLETED")?._count._all ?? 0;
  const tabHref = (key: string) => `/releases/${number}?tab=${key}`;
  const canSendBack = canEdit && earlier.length > 0;
  const canCancel = canEdit && can(user, "releases", "close");
  const canTrash = !release.isDeleted && Boolean(deleteScope);
  // Phase 199: Copy release, for people who may create releases (as Copy change).
  const canCopy = !release.isDeleted && can(user, "releases", "create");
  const square = (v: { name: string; color: string | null } | null) =>
    v ? (
      <Badge color={v.color} shape="square">
        {v.name}
      </Badge>
    ) : null;

  const properties = (
    <PropertiesPanel>
      <PropRow label="Release ID">{ref}</PropRow>
      <PropRow label="Status">
        <span className="inline-flex flex-wrap items-center gap-x-1">
          <span>{release.status.name}</span>
          {" / "}
          <StageIcon className="h-3.5 w-3.5 shrink-0 text-sd-muted" aria-hidden />
          <span>{stageLabel}</span>
        </span>
      </PropRow>
      <PropRow label="Release type">{release.type?.name}</PropRow>
      <PropRow label="Priority">{square(release.priority)}</PropRow>
      <PropRow label="Risk">{square(release.risk)}</PropRow>
      <PropRow label="Release manager">{release.manager?.name}</PropRow>
      <PropRow label="Release engineer">{release.engineer?.name}</PropRow>
      <PropRow label="Scheduled">{release.scheduledStart ? `${formatDateTime(release.scheduledStart)} – ${release.scheduledEnd ? formatDateTime(release.scheduledEnd) : "?"}` : null}</PropRow>
      <div className="mt-2">
        <AssocHeading>Associations</AssocHeading>
      </div>
      <div className="mt-1">
        {changeCount === null ? null : <AssocCount label="Changes in this release" count={changeCount} href={tabHref("changes")} />}
        {requestCount === null ? null : <AssocCount label="Requests that started the release" count={requestCount.find((c) => c.kind === "INITIATED")?._count._all ?? 0} href={tabHref("requests")} />}
        {requestCount === null ? null : <AssocCount label="Requests caused by the release" count={requestCount.find((c) => c.kind === "CAUSED")?._count._all ?? 0} href={tabHref("requests")} />}
        {problemCount === null ? null : <AssocCount label="Associated problems" count={problemCount} href={tabHref("problems")} />}
        <AssocCount label="Projects that started the release" count={projectCount} href={tabHref("projects")} />
        <AssocCount label="Milestones that started the release" count={milestoneCount} href={tabHref("milestones")} />
        <AssocCount label="Sub releases" count={subCount} href={tabHref("sub")} />
      </div>
    </PropertiesPanel>
  );

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/releases" label="releases" />
          {release.isDeleted ? (
            <ActionGroup>
              <ConfirmButton variant="group" action={restoreReleaseAction.bind(null, release.id)} label="Restore" />
            </ActionGroup>
          ) : canEdit ? (
            <ActionGroup>
              <Link href={`/releases/${number}/edit`} className={groupItem}>
                Edit
              </Link>
              {/* Phase 307: Pick up, while the release has no engineer. */}
              {can(user, "releases", "assign") && offersPickUp(release.engineerId) ? <ConfirmButton variant="group" action={pickUpReleaseAction.bind(null, release.id)} label="Pick up" /> : null}
              {can(user, "releases", "assign") ? (
                <details className="relative">
                  <summary className={groupItem}>Assign</summary>
                  <div className={groupPopover}>
                    <ActionForm action={assignReleaseAction.bind(null, release.id)} submitLabel="Assign" className="space-y-3">
                      <Field label="Release manager" name="managerId" id="assign-manager">
                        <Select id="assign-manager" name="managerId" options={options.technician} placeholder="— None —" defaultValue={release.managerId ?? ""} />
                        <FieldError name="managerId" />
                      </Field>
                      <Field label="Release engineer" name="engineerId" id="assign-engineer">
                        <Select id="assign-engineer" name="engineerId" options={options.technician} placeholder="— None —" defaultValue={release.engineerId ?? ""} />
                        <FieldError name="engineerId" />
                      </Field>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        <>
          {/* Phase 143: the reference's Scheduler and Workflow buttons. Scheduler opens the release calendar on the release's week. */}
          <Link
            href={release.scheduledStart ? `/releases/calendar?view=week&date=${DateTime.fromJSDate(release.scheduledStart, { zone: viewerTimeZone() }).toISODate()}` : "/releases/calendar"}
            className={barButton}
          >
            <CalendarDays className="h-4 w-4 text-slate-500" aria-hidden />
            Scheduler
          </Link>
          <details data-menu="workflow" className="relative">
            <summary className={cx(barButton, "cursor-pointer list-none")}>
              <Workflow className="h-4 w-4 text-slate-500" aria-hidden />
              Workflow
              <ChevronDown className="h-3 w-3" aria-hidden />
            </summary>
            <div className="absolute right-0 z-30 mt-1 w-60 rounded border border-sd-border bg-white py-2 shadow-lg">
              <ul className="text-[0.8667rem]">
                {RELEASE_STAGE_KEYS.map((s) => {
                  const Icon = RELEASE_STAGE_ICON[s as ReleaseStageKey] ?? RELEASE_STAGE_ICON.submission;
                  return (
                    <li key={s} className={cx("flex h-[1.9333rem] items-center gap-2 px-3", s === release.stage ? "font-medium text-indigo-600" : "text-sd-title")}>
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {RELEASE_STAGE_LABEL[s]}
                    </li>
                  );
                })}
              </ul>
              <div className="mt-1 border-t border-sd-border px-3 pt-2 text-[0.8667rem]">
                <Link href={`/releases/${release.number}/workflow`} className="text-indigo-700 hover:underline">
                  View workflow execution
                </Link>
              </div>
            </div>
          </details>
          {/* Phase 197: the reference's Actions (Add note, task and worklog, Delete, an announcement), then ours. */}
          {(canEdit && !release.isDeleted) || canCopy || canSendBack || canCancel || canTrash ? (
          <ActionsMenu>
            {canEdit && !release.isDeleted ? <MenuItem href={`${tabHref("conversations")}&open=note#add-note`}>Add note</MenuItem> : null}
            {canEdit && !release.isDeleted ? <MenuItem href={`${tabHref("tasks")}#add-task`}>Add task</MenuItem> : null}
            {canEdit && !release.isDeleted ? <MenuItem href={`/releases/${number}/tasks/from-template`}>Add task from template</MenuItem> : null}
            {canEdit && !release.isDeleted ? <MenuItem href={`${tabHref("time")}#add-worklog`}>Add worklog</MenuItem> : null}
            {/* Phase 199: the reference's Copy Release (choose the parts, then the New release form). */}
            {canCopy ? <MenuItem href={`/releases/${number}/copy`}>Copy release</MenuItem> : null}
            {canTrash ? <ConfirmButton variant="menu" action={trashReleaseAction.bind(null, release.id)} label="Delete release" confirm="Move this release to the trash?" /> : null}
            {canEdit && !release.isDeleted ? <MenuItem href={`${tabHref("announcements")}#new-announcement`}>Make an announcement</MenuItem> : null}
            {canEdit && !release.isDeleted ? <MenuItem href={`${tabHref("conversations")}&open=notify#send-notification`}>Send notification</MenuItem> : null}
            {canSendBack ? (
              <MenuDisclosure item="send-back" label="Send back">
                <ActionForm action={sendBackReleaseAction.bind(null, release.id)} submitLabel="Send back" className="space-y-2">
                  <Field label="Send back to" name="target">
                    <Select name="target" options={earlier.map((s) => ({ value: s, label: RELEASE_STAGE_LABEL[s] }))} defaultValue={earlier[earlier.length - 1]} />
                  </Field>
                  <Field label="Reason" name="comment" id="sendback-comment">
                    <Input name="comment" id="sendback-comment" />
                    <FieldError name="comment" />
                  </Field>
                </ActionForm>
              </MenuDisclosure>
            ) : null}
            {canCancel ? (
              <MenuDisclosure item="cancel" label="Cancel this release">
                <ActionForm action={cancelReleaseAction.bind(null, release.id)} submitLabel="Cancel release" className="space-y-2">
                  <Field label="Reason for cancelling" name="comment" id="cancel-comment">
                    <Input name="comment" id="cancel-comment" />
                    <FieldError name="comment" />
                  </Field>
                </ActionForm>
              </MenuDisclosure>
            ) : null}
          </ActionsMenu>
          ) : null}
        </>
      }
      prevNext={<PrevNext prevHref={neighbours.newer ? `/releases/${neighbours.newer}` : null} nextHref={neighbours.older ? `/releases/${neighbours.older}` : null} noun="release" />}
      nav={
        <StageNav
          stages={RELEASE_STAGE_KEYS.map((s) => ({ key: s, label: RELEASE_STAGE_LABEL[s], href: `${tabHref("stages")}#stage-${s}` }))}
          current={release.stage}
          sections={SECTIONS.map(([key, label]) => ({ key, label, href: tabHref(key), count: key === "tasks" && tasksTotal ? `${tasksDone}/${tasksTotal}` : undefined }))}
          currentSection={tab}
        />
      }
      icon={<ModuleIcon module="release" size="lg" />}
      reference={ref}
      title={release.title}
      badges={release.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
      meta={
        <span>
          Requested by <span className="text-indigo-600">{release.requester?.name ?? "unknown"}</span> on {formatDateTime(release.createdAt)}
        </span>
      }
      heading={stageLabel}
      band={
        <StatusBand
          status={
            <Badge color={release.status.color} shape="square">
              {release.status.name}
            </Badge>
          }
        >
          {open && signOff?.needed ? (
            <div className="mb-3 flex flex-wrap items-end gap-3 text-[0.8667rem]">
              <p className="text-sd-text">
                {signOff.given ? `${signOff.label} signed off by ${signOff.given.user?.name ?? "someone"}.` : `${signOff.label} needs a sign-off before it moves on.`}
              </p>
              {canSignOff ? (
                <ActionForm action={approveReleaseStageAction.bind(null, release.id)} hideSubmit hideMessages className="flex flex-wrap items-end gap-2">
                  <label htmlFor="signoff-comment" className="sr-only">
                    Sign-off comment
                  </label>
                  <input id="signoff-comment" name="comment" placeholder="Comment" className={cx(bandControl, "w-44")} />
                  <span className={bandSecondary}>
                    <SubmitButton label={`Sign off ${signOff.label}`} />
                  </span>
                  <div className="basis-full empty:hidden">
                    <FormMessages />
                  </div>
                </ActionForm>
              ) : null}
            </div>
          ) : null}
          {canEdit ? (
            <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
              <ActionForm action={setReleaseStatusAction.bind(null, release.id)} hideSubmit hideMessages className="flex flex-wrap items-end gap-2">
                <div>
                  <label htmlFor="stage-status" className="block text-[0.8rem] text-sd-muted">
                    Status in {stageLabel}
                  </label>
                  <select id="stage-status" name="statusId" defaultValue={release.statusId} className={cx(bandControl, "mt-1 min-w-44")}>
                    {stageStatuses.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                        {/* Phase 296: the record's own status, when the stage's list no longer offers it. */}
                        {!stageStatuses.some((s) => s.value === release.statusId) ? <option value={release.statusId}>{release.status.name} (current)</option> : null}
                  </select>
                </div>
                <div>
                  <label htmlFor="status-comment" className="sr-only">
                    Comment
                  </label>
                  <input id="status-comment" name="comment" placeholder="Comment" className={cx(bandControl, "w-44")} />
                </div>
                <span className={bandSecondary}>
                  <SubmitButton label="Update status" />
                </span>
                <div className="basis-full empty:hidden">
                  <FormMessages />
                </div>
              </ActionForm>
              {next ? (
                <ActionForm action={advanceReleaseAction.bind(null, release.id)} hideSubmit hideMessages className="flex flex-wrap items-end gap-2">
                  <p className="basis-full text-[0.8rem] text-sd-muted">Stage tasks must be finished first.</p>
                  <div>
                    <label htmlFor="advance-comment" className="sr-only">
                      Comment
                    </label>
                    <input id="advance-comment" name="comment" placeholder="Comment" className={cx(bandControl, "w-44")} />
                  </div>
                  <span className={bandSubmit}>
                    <SubmitButton label={`Move to ${RELEASE_STAGE_LABEL[next]}`} />
                  </span>
                  <div className="basis-full empty:hidden">
                    <FormMessages />
                  </div>
                </ActionForm>
              ) : (
                <p className="max-w-xs text-[0.8rem] text-sd-muted">This is the last stage. Set the status to completed to close the release.</p>
              )}
            </div>
          ) : null}
        </StatusBand>
      }
      aside={
        <>
          {properties}
          {/* Files go with the release at any stage the person may edit (as the server checks), closed ones too. */}
          <RecordAttachments kind="release" recordId={release.id} canEdit={editable > 0 && Boolean(rights?.canEdit(release.stage))} />
        </>
      }
    >
      {tab === "planning" ? (
        <Card className="p-5">
          {/* Phase 201: the reference's four sections, each with who last changed it. */}
          <PlanSections
            kind="release"
            id={release.id}
            values={{ impactDetails: release.impactDetails, rolloutPlan: release.rolloutPlan, backoutPlan: release.backoutPlan, checklist: release.checklist }}
            canEdit={mayEditStage("planning")}
            action={saveReleasePlan.bind(null, release.id)}
          />
          {/* Phase 203: each section's own files (beside the plan's one form, which cannot hold them). */}
          <div className="mt-4 grid gap-3" aria-label="Planning files" role="group">
            {boxesOf("planning").map((b) => (
              <StageFileBox key={b.slot} recordId={release.id} box={b} canEdit={mayFillBox("planning")} />
            ))}
          </div>
          <ReleaseDowntimes releaseId={release.id} canEdit={mayEditStage("planning") && !release.isDeleted} user={user} changePrefix={settings.changePrefix} />
        </Card>
      ) : tab === "stages" ? (
        <div className="space-y-4">
          {RELEASE_STAGE_KEYS.map((s, i) =>
            rights && !rights.canView(s) ? (
              <Card key={s} id={`stage-${s}`} className="scroll-mt-16 p-4">
                <h3 className="text-[0.8667rem] font-medium text-sd-title">{RELEASE_STAGE_LABEL[s]}</h3>
                <p className="text-[0.8667rem] text-sd-muted">Your release roles do not show this stage.</p>
              </Card>
            ) : (
              <Card key={s} id={`stage-${s}`} className="scroll-mt-16 p-4">
                {/* Phase 205: the Review stage's Next review on, as the reference shows it first. */}
                {s === "review" ? <NextReview value={release.nextReviewAt} canEdit={mayEditStage("review")} action={saveReleaseNextReviewAction.bind(null, release.id)} /> : null}
                {/* Phase 202: the stage's own schedule, Development to Review. */}
                {hasStageSchedule(s) ? (
                  <StageScheduleBlock
                    stage={s}
                    label={RELEASE_STAGE_LABEL[s]}
                    schedule={stageSchedules[s] ?? EMPTY_SCHEDULE}
                    canEdit={mayEditStage(s)}
                    action={saveReleaseStageScheduleAction.bind(null, release.id, s)}
                  />
                ) : null}
                <ActionForm action={saveReleaseNote.bind(null, release.id, s)} hideSubmit={!mayEditStage(s) || i > current} className="space-y-2">
                  <Field label={`${RELEASE_STAGE_LABEL[s]} notes`} name="note" id={`note-${s}`}>
                    <Textarea name="note" id={`note-${s}`} rows={3} defaultValue={notes[s] ?? ""} disabled={!mayEditStage(s) || i > current} />
                  </Field>
                </ActionForm>
                {/* Phase 203: the stage's own file boxes (Planning's are on its tab). */}
                {s !== "planning" && boxesOf(s).length ? (
                  <div className="mt-3 grid gap-3">
                    {boxesOf(s).map((b) => (
                      <StageFileBox key={b.slot} recordId={release.id} box={b} canEdit={mayFillBox(s)} />
                    ))}
                  </div>
                ) : null}
                <div className="mt-3">
                  <TasksTab owner={owner} canEdit={mayEditStage(s) && i >= current} technicians={options.technician} stage={s} />
                </div>
                {(APPROVAL_STAGES as readonly string[]).includes(s) ? (
                  <StageApprovals
                    actions={{
                      add: addReleaseApprovalLevelAction.bind(null, release.id, s),
                      remove: (levelId) => deleteReleaseApprovalLevelAction.bind(null, release.id, levelId),
                      decide: (approvalId) => decideReleaseApprovalAction.bind(null, approvalId),
                      noun: "release",
                    }}
                    stage={s}
                    label={RELEASE_STAGE_LABEL[s]}
                    levels={approvalLevels.filter((l) => l.stage === s)}
                    isCurrent={open && i === current}
                    canAdd={mayEditStage(s) && i >= current && Boolean(rights?.canAddApprovals(s) ?? true)}
                    canDelete={mayEditStage(s) && i >= current && Boolean(rights?.canDeleteApprovals(s) ?? true)}
                    actFor={actFor}
                    technicians={approverChoices}
                    delegation={{
                      delegate: (approvalId) => delegateLevelApprovalAction.bind(null, "release", approvalId),
                      takeBack: (approvalId) => takeBackLevelApprovalAction.bind(null, "release", approvalId),
                      viewerId: user.id,
                      isManager: release.managerId === user.id,
                      adHoc,
                    }}
                  />
                ) : null}
                {/* Phase 206: who last updated the stage, as the reference says under its details. */}
                {updatesByStage[s] ? (
                  <p data-stage-updated className="mt-3 text-[0.8rem] text-sd-muted">
                    Last updated by {updatesByStage[s].by} on {formatDateTime(updatesByStage[s].at)}
                  </p>
                ) : null}
              </Card>
            ),
          )}
        </div>
      ) : tab === "assets" ? (
        <AssetLinksPanel kind="release" ownerId={release.id} canEdit={canEdit} user={user} />
      ) : tab === "cis" ? (
        <CiLinksPanel kind="release" ownerId={release.id} canEdit={canEdit} user={user} showImpact />
      ) : tab === "changes" ? (
        <ChangesTab releaseId={release.id} canEdit={editable > 0 && !release.isDeleted} user={user} changePrefix={settings.changePrefix} />
      ) : tab === "requests" ? (
        <RequestsTab releaseId={release.id} canEdit={editable > 0 && !release.isDeleted} user={user} />
      ) : tab === "problems" ? (
        <ProblemsTab releaseId={release.id} canEdit={editable > 0 && !release.isDeleted} user={user} problemPrefix={settings.problemPrefix} />
      ) : tab === "projects" ? (
        <ProjectsTab releaseId={release.id} canEdit={editable > 0 && !release.isDeleted} user={user} />
      ) : tab === "milestones" ? (
        <MilestonesTab releaseId={release.id} canEdit={editable > 0 && !release.isDeleted} user={user} />
      ) : tab === "sub" ? (
        <SubReleasesTab releaseId={release.id} parentId={release.parentId} canEdit={editable > 0 && !release.isDeleted} user={user} releasePrefix={settings.releasePrefix} />
      ) : tab === "tasks" ? (
        <TasksTab owner={owner} canEdit={canEdit} technicians={options.technician} stageLabels={RELEASE_STAGE_LABEL} stage={null} added={(await searchParams).added} />
      ) : tab === "conversations" ? (
        <RecordConversationsTab
          kind="release"
          record={{ id: release.id, number: release.number, title: release.title, ref }}
          userId={user.id}
          canEdit={canEdit && !release.isDeleted}
          canDeleteAnyNote={canEdit && !release.isDeleted && (await mayDeleteAnyNote(user, owner))}
          filter={readConversationFilter(sp)}
          openForm={readConversationOpen(sp).form}
        />
      ) : tab === "time" ? (
        <TimeTab owner={owner} userId={user.id} canEdit={canEdit} types={options.worklogType} />
      ) : tab === "reminders" ? (
        <RecordReminders kind="release" recordId={release.id} userId={user.id} />
      ) : tab === "announcements" ? (
        <RecordAnnouncements kind="release" recordId={release.id} viewer={user} canEdit={canEdit} defaults={{ title: release.title, body: release.description }} />
      ) : tab === "history" ? (
        <HistoryTab owner={owner} labels={HISTORY_LABELS} />
      ) : (
        <>
          <div className="space-y-4">
            <DetailSection title="Details">
              <DetailRow label="Requester">{release.requester?.name}</DetailRow>
              <DetailRow label="Site">{release.site?.name}</DetailRow>
              <DetailRow label="Release type">{release.type?.name}</DetailRow>
              <DetailRow label="Group">{release.group?.name}</DetailRow>
              <DetailRow label="Impact">{release.impact?.name}</DetailRow>
              <DetailRow label="Stage">{stageLabel}</DetailRow>
              <DetailRow label="Urgency">{release.urgency?.name}</DetailRow>
              <DetailRow label="Status">{release.status.name}</DetailRow>
              <DetailRow label="Priority">{square(release.priority)}</DetailRow>
              <DetailRow label="Status comment">{release.statusComment}</DetailRow>
              <DetailRow label="Risk">{release.risk?.name}</DetailRow>
              <DetailRow label="Reason for change">{release.reason?.name}</DetailRow>
            </DetailSection>
            <DetailSection title="Roles">
              {RELEASE_ROLES.filter((r) => r.key !== "requester").map((r) => (
                <DetailRow key={r.key} label={r.label}>
                  {(release[r.key] as { name: string } | null)?.name}
                </DetailRow>
              ))}
              {customRoles.map((r) => (
                <DetailRow key={r.id} label={r.name}>
                  {r.holder?.name}
                </DetailRow>
              ))}
            </DetailSection>
            <DetailSection title="CSI section">
              <DetailRow label="Category">{release.category?.name}</DetailRow>
              <DetailRow label="Sub category">{release.subCategory?.name}</DetailRow>
              <DetailRow label="Item">{release.item?.name}</DetailRow>
              <DetailRow label="Services affected">{release.servicesAffected}</DetailRow>
            </DetailSection>
            <DetailSection title="Schedule">
              <DetailRow label="Scheduled start">{release.scheduledStart ? formatDateTime(release.scheduledStart) : null}</DetailRow>
              <DetailRow label="Scheduled end">{release.scheduledEnd ? formatDateTime(release.scheduledEnd) : null}</DetailRow>
            </DetailSection>
          </div>
          <RecordFieldValues module="RELEASE" values={release.customFields} />
          <Card className="p-5">
            <h2 className="mb-2 text-sm font-semibold">Description</h2>
            <p className="text-sm whitespace-pre-wrap text-slate-700">{release.description || "No description."}</p>
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Closure</h2>
            <ActionForm action={saveReleaseClosure.bind(null, release.id)} hideSubmit={!mayEditStage("closure")} className="grid gap-3 sm:grid-cols-2">
              <Field label="Closure code" name="closureCodeId">
                <Select name="closureCodeId" options={options.releaseClosureCode} placeholder="— None —" defaultValue={release.closureCodeId ?? ""} disabled={!mayEditStage("closure")} />
              </Field>
              <Field label="Closure comments" name="closureComments">
                <Input name="closureComments" defaultValue={release.closureComments ?? ""} disabled={!mayEditStage("closure")} />
              </Field>
            </ActionForm>
            {release.completedAt ? <p className="mt-2 text-xs text-slate-500">Closed {formatDateTime(release.completedAt)}</p> : null}
          </Card>
        </>
      )}
    </RecordScreen>
  );
}

async function ChangesTab({ releaseId, canEdit, user, changePrefix }: { releaseId: string; canEdit: boolean; user: ScopedUser; changePrefix: string }) {
  const scope = changeWhereFor(user, "view");
  const links = scope
    ? await db.releaseChangeLink.findMany({ where: { releaseId, change: scope }, include: { change: { include: { status: { select: { name: true, color: true } } } } }, orderBy: { createdAt: "asc" } })
    : [];
  return (
    <div className="space-y-3">
      <Table head={["Change", "Title", "Stage / status", ""]} empty="No changes in this release yet.">
        {links.map((l) => (
          <tr key={l.changeId}>
            <Td className="whitespace-nowrap">
              <Link href={`/changes/${l.change.number}`} className="text-indigo-700 hover:underline">
                {changePrefix}
                {l.change.number}
              </Link>
            </Td>
            <Td>{l.change.title}</Td>
            <Td>
              <span className="mr-2 text-xs text-slate-500">{CHANGE_STAGE_LABEL[l.change.stage]}</span>
              <Badge color={l.change.status.color}>{l.change.status.name}</Badge>
            </Td>
            <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkChangeAction.bind(null, releaseId, l.changeId)} label="Unlink" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <ActionForm action={linkChangeAction.bind(null, releaseId)} submitLabel="Add change" className="flex flex-wrap items-end gap-3">
          <Field label="Change number" name="change">
            <Input name="change" placeholder={`${changePrefix}1`} className="w-40" />
            <FieldError name="change" />
          </Field>
        </ActionForm>
      ) : null}
    </div>
  );
}

/** Problems that started the release or that it caused. */
async function ProblemsTab({ releaseId, canEdit, user, problemPrefix }: { releaseId: string; canEdit: boolean; user: ScopedUser; problemPrefix: string }) {
  const scope = problemWhereFor(user, "view");
  const links = scope ? await db.releaseProblemLink.findMany({ where: { releaseId, problem: scope }, include: { problem: true }, orderBy: { createdAt: "asc" } }) : [];
  return (
    <div className="space-y-3">
      <Table head={["Problem", "Title", "Relation", "Status", ""]} empty="No problems linked.">
        {links.map((l) => (
          <tr key={l.problemId}>
            <Td className="whitespace-nowrap">
              <Link href={`/problems/${l.problem.number}`} className="text-indigo-700 hover:underline">
                {problemPrefix}
                {l.problem.number}
              </Link>
            </Td>
            <Td>{l.problem.title}</Td>
            <Td>{RELEASE_PROBLEM_KINDS[l.kind as keyof typeof RELEASE_PROBLEM_KINDS] ?? l.kind}</Td>
            <Td>
              <Badge color={PROBLEM_STATUS_LABEL[l.problem.status].color}>{PROBLEM_STATUS_LABEL[l.problem.status].label}</Badge>
            </Td>
            <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkReleaseProblemAction.bind(null, releaseId, l.problemId)} label="Unlink" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <ActionForm action={linkReleaseProblemAction.bind(null, releaseId)} submitLabel="Link problem" className="flex flex-wrap items-end gap-3">
          <Field label="Problem number" name="problem">
            <Input name="problem" placeholder={`${problemPrefix}1`} className="w-40" />
            <FieldError name="problem" />
          </Field>
          <Field label="Relation" name="kind">
            <Select name="kind" options={Object.entries(RELEASE_PROBLEM_KINDS).map(([value, label]) => ({ value, label }))} />
          </Field>
        </ActionForm>
      ) : null}
    </div>
  );
}

/** Projects that started the release (the reference's "Projects that initiated release"), linked by number. */
async function ProjectsTab({ releaseId, canEdit, user }: { releaseId: string; canEdit: boolean; user: ScopedUser }) {
  const scope = projectWhereFor(user, "view");
  const links = scope
    ? await db.releaseProjectLink.findMany({ where: { releaseId, project: scope }, include: { project: { include: { owner: { select: { name: true } }, status: { select: { name: true } } } } }, orderBy: { createdAt: "asc" } })
    : [];
  const prefix = (await getSetting("operations")).projectPrefix;
  return (
    <div className="space-y-3">
      <Table head={["Project", "Title", "Owner", "Status", ""]} empty="No projects linked.">
        {links.map((l) => (
          <tr key={l.projectId}>
            <Td className="whitespace-nowrap">
              <Link href={`/projects/${l.project.id}`} className="text-indigo-700 hover:underline">
                {prefix}
                {l.project.number}
              </Link>
            </Td>
            <Td>{l.project.title}</Td>
            <Td>{l.project.owner?.name ?? "—"}</Td>
            <Td>{l.project.status?.name ?? "—"}</Td>
            <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkReleaseProjectAction.bind(null, releaseId, l.projectId)} label="Unlink" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <ActionForm action={linkReleaseProjectAction.bind(null, releaseId)} submitLabel="Link project" className="flex flex-wrap items-end gap-3">
          <Field label="Project number" name="project" hint="A project that started this release.">
            <Input name="project" placeholder={`${prefix}1`} className="w-40" />
            <FieldError name="project" />
          </Field>
        </ActionForm>
      ) : null}
    </div>
  );
}

/** Milestones that started the release, picked among those of the linked projects. */
async function MilestonesTab({ releaseId, canEdit, user }: { releaseId: string; canEdit: boolean; user: ScopedUser }) {
  const scope = projectWhereFor(user, "view");
  const [links, projects] = scope
    ? await Promise.all([
        db.releaseMilestoneLink.findMany({
          where: { releaseId, milestone: { project: scope, ...LIVE_MILESTONE } },
          include: { milestone: { include: { owner: { select: { name: true } }, status: { select: { name: true } }, project: { select: { id: true, number: true, title: true } } } } },
          orderBy: { createdAt: "asc" },
        }),
        db.releaseProjectLink.findMany({ where: { releaseId, project: scope }, select: { projectId: true } }),
      ])
    : [[], []];
  const prefix = (await getSetting("operations")).projectPrefix;
  const choices = projects.length
    ? await db.projectMilestone.findMany({ where: { projectId: { in: projects.map((p) => p.projectId) }, ...LIVE_MILESTONE }, orderBy: [{ project: { number: "asc" } }, { sortOrder: "asc" }], select: { id: true, title: true, project: { select: { number: true } } }, take: 200 })
    : [];
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
  return (
    <div className="space-y-3">
      <Table head={["Milestone", "Project", "Owner", "Status", "Schedule", ""]} empty="No milestones linked.">
        {links.map((l) => (
          <tr key={l.milestoneId}>
            <Td>
              <Link href={`/projects/${l.milestone.project.id}/milestones/${l.milestoneId}`} className="text-indigo-700 hover:underline">
                {l.milestone.title}
              </Link>
            </Td>
            <Td className="whitespace-nowrap">
              {prefix}
              {l.milestone.project.number} · {l.milestone.project.title}
            </Td>
            <Td>{l.milestone.owner?.name ?? "—"}</Td>
            <Td>{l.milestone.status?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">
              {day(l.milestone.startDate)} → {day(l.milestone.dueDate)}
            </Td>
            <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkReleaseMilestoneAction.bind(null, releaseId, l.milestoneId)} label="Unlink" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <ActionForm action={linkReleaseMilestoneAction.bind(null, releaseId)} submitLabel="Link milestone" className="flex flex-wrap items-end gap-3">
          <Field label="Milestone" name="milestoneId" hint={choices.length ? "One of the linked projects' milestones." : "Link the project first (Projects)."}>
            <Select name="milestoneId" options={choices.map((c) => ({ value: c.id, label: `${prefix}${c.project.number} · ${c.title}` }))} placeholder="— Pick a milestone —" className="w-80" />
            <FieldError name="milestoneId" />
          </Field>
        </ActionForm>
      ) : null}
    </div>
  );
}

/** The parent release and the releases under this one. */
async function SubReleasesTab({ releaseId, parentId, canEdit, user, releasePrefix }: { releaseId: string; parentId: string | null; canEdit: boolean; user: ScopedUser; releasePrefix: string }) {
  const scope = releaseWhereFor(user, "view");
  const [parent, subs] = scope
    ? await Promise.all([
        parentId ? db.release.findFirst({ where: { AND: [scope, { id: parentId }] }, include: { status: { select: { name: true, color: true } } } }) : null,
        db.release.findMany({ where: { AND: [scope, { parentId: releaseId, isDeleted: false }] }, include: { status: { select: { name: true, color: true } } }, orderBy: { number: "asc" } }),
      ])
    : [null, []];
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="font-semibold">Parent release</h2>
        {parent ? (
          // A div, not a paragraph: Remove is a form, which a paragraph may not hold.
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link href={`/releases/${parent.number}`} className="text-indigo-700 hover:underline">
              {releasePrefix}
              {parent.number} {parent.title}
            </Link>
            <Badge color={parent.status.color}>{parent.status.name}</Badge>
            {canEdit ? <ConfirmButton action={removeParentReleaseAction.bind(null, releaseId)} label="Remove" variant="ghost" /> : null}
          </div>
        ) : (
          <p className="text-sm text-slate-500">This release is not part of another release.</p>
        )}
        {canEdit ? (
          <ActionForm action={setParentReleaseAction.bind(null, releaseId)} submitLabel="Set parent" className="flex flex-wrap items-end gap-3">
            <Field label="Parent release number" name="parent">
              <Input name="parent" placeholder={`${releasePrefix}1`} className="w-40" />
              <FieldError name="parent" />
            </Field>
          </ActionForm>
        ) : null}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Sub releases</h2>
        <Table head={["Release", "Title", "Status", ""]} empty="No sub releases.">
          {subs.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap">
                <Link href={`/releases/${r.number}`} className="text-indigo-700 hover:underline">
                  {releasePrefix}
                  {r.number}
                </Link>
              </Td>
              <Td>{r.title}</Td>
              <Td>
                <Badge color={r.status.color}>{r.status.name}</Badge>
              </Td>
              <Td className="text-right">{canEdit ? <ConfirmButton action={removeSubReleaseAction.bind(null, releaseId, r.id)} label="Remove" variant="ghost" /> : null}</Td>
            </tr>
          ))}
        </Table>
        {canEdit ? (
          <ActionForm action={addSubReleaseAction.bind(null, releaseId)} submitLabel="Add sub release" className="flex flex-wrap items-end gap-3">
            <Field label="Release number" name="sub">
              <Input name="sub" placeholder={`${releasePrefix}1`} className="w-40" />
              <FieldError name="sub" />
            </Field>
          </ActionForm>
        ) : null}
      </section>
    </div>
  );
}

/** Requests associated with the release (linked from a request's Associations panel). */
/**
 * Planning > Downtime (the reference's): the release's own downtimes, over some of its CIs, and
 * the downtimes planned in its changes (kept on each change). Origin says which.
 */
async function ReleaseDowntimes({ releaseId, canEdit, user, changePrefix }: { releaseId: string; canEdit: boolean; user: ScopedUser; changePrefix: string }) {
  const cScope = changeWhereFor(user, "view");
  const [own, changes, types, cis] = await Promise.all([
    db.ciDowntime.findMany({
      where: { releaseId },
      orderBy: { scheduledStart: "asc" },
      include: { type: { select: { name: true } }, cis: { include: { ci: { select: { id: true, name: true, isDeleted: true } } } }, changes: { include: { change: { select: { id: true, number: true } } } } },
    }),
    cScope
      ? db.releaseChangeLink.findMany({
          where: { releaseId, change: { AND: [cScope, { isDeleted: false, downtimeStart: { not: null } }] } },
          select: { change: { select: { number: true, title: true, downtimeStart: true, downtimeEnd: true, downtimeType: { select: { name: true } } } } },
        })
      : [],
    db.downtimeType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.releaseCi.findMany({ where: { releaseId, ci: { isDeleted: false } }, select: { ci: { select: { id: true, name: true } } }, orderBy: { ci: { name: "asc" } } }),
  ]);
  // The release's changes, for a downtime's "Associated changes" (those the person may see).
  const ownChanges = cScope ? await db.releaseChangeLink.findMany({ where: { releaseId, change: { AND: [cScope, { isDeleted: false }] } }, select: { change: { select: { id: true, number: true, title: true } } }, orderBy: { change: { number: "asc" } } }) : [];
  // Phase 207: those changes' own downtimes (Planning > Downtime schedule), kept on the change.
  const changeDowntimes = cScope
    ? await db.ciDowntime.findMany({
        where: { change: { AND: [cScope, { isDeleted: false, releaseLinks: { some: { releaseId } } }] } },
        orderBy: { scheduledStart: "asc" },
        include: { type: { select: { name: true } }, cis: { include: { ci: { select: { name: true } } } }, change: { select: { number: true } } },
      })
    : [];
  const when = (d: Date | null) => (d ? formatDateTime(d) : "—");
  const typeOpts = types.map((t) => ({ value: t.id, label: t.name }));
  // Phase 313: a downtime's associated changes the form does not list (the save keeps them, Phase 282).
  const listedChanges = new Set(ownChanges.map(({ change }) => change.id));
  const unlisted = (d: (typeof own)[number]) => unseenLinks(d.changes.map((l) => l.change.id), ownChanges.map(({ change }) => ({ value: change.id })));
  // Phase 315: the release's CIs, then those the downtime still covers that are no longer the
  // release's or are in the trash, marked; the save keeps them until unticked.
  const releaseCis = cis.map(({ ci }) => ci);
  const choicesFor = (d?: (typeof own)[number]) => downtimeCiChoices(releaseCis, d ? d.cis.map((l) => l.ci) : [], "release");
  const fields = (idp: string, d?: (typeof own)[number]) => {
    const ciChoices = choicesFor(d);
    return (
    <>
      <Field label="Description" name="description" id={`${idp}description`}>
        <Input id={`${idp}description`} name="description" defaultValue={d?.description ?? ""} />
        <FieldError name="description" />
      </Field>
      <Field label="Downtime type" name="typeId" id={`${idp}type`}>
        <Select id={`${idp}type`} name="typeId" options={typeOpts} placeholder="— None —" defaultValue={d?.typeId ?? ""} />
        <FieldError name="typeId" />
      </Field>
      <Field label="Scheduled start" name="scheduledStart" id={`${idp}start`}>
        <Input id={`${idp}start`} name="scheduledStart" type="datetime-local" defaultValue={toLocalInput(d?.scheduledStart)} />
        <FieldError name="scheduledStart" />
      </Field>
      <Field label="Scheduled end" name="scheduledEnd" id={`${idp}end`}>
        <Input id={`${idp}end`} name="scheduledEnd" type="datetime-local" defaultValue={toLocalInput(d?.scheduledEnd)} />
        <FieldError name="scheduledEnd" />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Services affected" name="servicesAffected" id={`${idp}services`}>
          <Input id={`${idp}services`} name="servicesAffected" maxLength={2000} defaultValue={d?.servicesAffected ?? ""} />
          <FieldError name="servicesAffected" />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="Associated changes" name="changeIds" id={`${idp}changes`} hint={ownChanges.length ? "Among the release's changes." : "The release has no changes yet (Changes)."}>
          <select
            id={`${idp}changes`}
            name="changeIds"
            multiple
            defaultValue={d ? d.changes.map((l) => l.change.id) : []}
            size={Math.min(5, Math.max(2, ownChanges.length))}
            className="mt-1 block w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem] leading-5 text-sd-text focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200"
          >
            {ownChanges.map(({ change }) => (
              <option key={change.id} value={change.id}>
                {changePrefix}
                {change.number} {change.title}
              </option>
            ))}
          </select>
          {d && keptChangesNote(unlisted(d)) ? (
            <p className="mt-1 text-xs text-slate-500" data-unseen="changeIds">
              {keptChangesNote(unlisted(d))}
            </p>
          ) : null}
          <FieldError name="changeIds" />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="CIs involved" name="ciIds" id={`${idp}cis`} hint={ciChoices.length ? "Among the release's CIs. Hold Ctrl (Cmd on a Mac) to pick several." : "The release has no CIs yet (Details > CIs involved)."}>
          <select
            id={`${idp}cis`}
            name="ciIds"
            multiple
            defaultValue={d ? d.cis.map((l) => l.ci.id) : []}
            size={Math.min(5, Math.max(2, ciChoices.length))}
            className="mt-1 block w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem] leading-5 text-sd-text focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200"
          >
            {ciChoices.map((c) => (
              <option key={c.id} value={c.id}>
                {ciChoiceLabel(c)}
              </option>
            ))}
          </select>
          <FieldError name="ciIds" />
        </Field>
      </div>
    </>
    );
  };
  return (
    <section aria-label="Downtime" className="mt-6 space-y-3 border-t border-sd-border pt-4">
      <h3 className="text-[0.9333rem] font-medium text-sd-title">Downtime</h3>
      <Table head={["Description", "Type", "Scheduled", "CIs involved", "Origin", ""]} empty="No downtime planned.">
        {own.map((d) => {
          // Phase 313: the row names only the changes the form lists, and counts the others.
          const changeLine = associatedChangesLine(
            d.changes
              .filter((l) => listedChanges.has(l.change.id))
              .sort((a, b) => a.change.number - b.change.number)
              .map((l) => `${changePrefix}${l.change.number}`),
            unlisted(d),
          );
          return (
          <tr key={d.id}>
            <Td>
              {d.description}
              {d.servicesAffected || changeLine ? (
                <span className="block text-xs text-sd-muted">
                  {[d.servicesAffected ? `Services: ${d.servicesAffected}` : null, changeLine].filter(Boolean).join(" · ")}
                </span>
              ) : null}
            </Td>
            <Td>{d.type?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">
              {when(d.scheduledStart)} → {when(d.scheduledEnd)}
            </Td>
            <Td>{choicesFor(d).filter((c) => d.cis.some((l) => l.ci.id === c.id)).map(ciChoiceLabel).join(", ") || "—"}</Td>
            <Td>Release</Td>
            <Td className="text-right">
              {canEdit ? (
                <div className="flex justify-end gap-2">
                  <details className="text-left">
                    <summary className="cursor-pointer text-sm text-indigo-700">Edit</summary>
                    <ActionForm action={saveReleaseDowntimeAction.bind(null, releaseId, d.id)} submitLabel="Save downtime" className="mt-2 grid w-[min(36rem,80vw)] gap-3 sm:grid-cols-2">
                      {fields(`rdt-${d.id}-`, d)}
                    </ActionForm>
                  </details>
                  <ConfirmButton action={deleteReleaseDowntimeAction.bind(null, releaseId, d.id)} label="Delete" variant="ghost" confirm="Delete this downtime? It goes from the CIs involved too." />
                </div>
              ) : null}
            </Td>
          </tr>
          );
        })}
        {changes.map(({ change }) => (
          <tr key={`change-${change.number}`}>
            <Td>
              <Link href={`/changes/${change.number}`} className="text-indigo-700 hover:underline">
                {changePrefix}
                {change.number}
              </Link>{" "}
              {change.title}
            </Td>
            <Td>{change.downtimeType?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">
              {when(change.downtimeStart)} → {when(change.downtimeEnd)}
            </Td>
            <Td>—</Td>
            <Td>Change</Td>
            <Td />
          </tr>
        ))}
        {changeDowntimes.map((d) => (
          <tr key={d.id} data-downtime="change">
            <Td>
              {d.description}
              {d.change ? (
                <span className="block text-xs text-sd-muted">
                  <Link href={`/changes/${d.change.number}?tab=planning`} className="text-indigo-700 hover:underline">
                    {changePrefix}
                    {d.change.number}
                  </Link>
                </span>
              ) : null}
            </Td>
            <Td>{d.type?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">
              {when(d.scheduledStart)} → {when(d.scheduledEnd)}
            </Td>
            <Td>{d.cis.map((l) => l.ci.name).join(", ") || "—"}</Td>
            <Td>Change</Td>
            <Td />
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <details data-item="add-downtime">
          <summary className="cursor-pointer text-sm text-indigo-700">Add downtime</summary>
          <ActionForm action={saveReleaseDowntimeAction.bind(null, releaseId, null)} submitLabel="Add downtime" className="mt-2 grid max-w-3xl gap-3 sm:grid-cols-2">
            {fields("rdt-new-")}
          </ActionForm>
        </details>
      ) : null}
    </section>
  );
}

/** Requests that started the release or that it caused, attached here by number or from a request's Associations panel. */
async function RequestsTab({ releaseId, canEdit, user }: { releaseId: string; canEdit: boolean; user: ScopedUser }) {
  const scope = requestWhereFor(user, "view");
  const [links, settings] = await Promise.all([
    scope
      ? db.requestRelease.findMany({
          where: { releaseId, request: scope },
          include: { request: { select: { number: true, kind: true, subject: true, status: { select: { name: true, color: true } } } } },
          orderBy: { createdAt: "asc" },
        })
      : [],
    getSetting("requests"),
  ]);
  return (
    <div className="space-y-3">
      <Table head={["Request", "Subject", "Relation", "Status", ""]} empty="No requests are associated with this release.">
        {links.map((l) => (
          <tr key={l.requestId}>
            <Td className="whitespace-nowrap">
              <Link href={`/requests/${l.request.number}`} className="text-indigo-700 hover:underline">
                {formatRef(l.request, settings)}
              </Link>
            </Td>
            <Td>{l.request.subject}</Td>
            <Td>{RELEASE_REQUEST_KINDS[l.kind as keyof typeof RELEASE_REQUEST_KINDS] ?? l.kind}</Td>
            <Td>
              <Badge color={l.request.status.color}>{l.request.status.name}</Badge>
            </Td>
            <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkReleaseRequestAction.bind(null, releaseId, l.requestId)} label="Unlink" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <ActionForm action={linkReleaseRequestAction.bind(null, releaseId)} submitLabel="Link request" className="flex flex-wrap items-end gap-3">
          <Field label="Request number" name="request">
            <Input name="request" placeholder="e.g. 42" className="w-40" />
            <FieldError name="request" />
          </Field>
          <Field label="Relation" name="kind">
            <Select name="kind" options={Object.entries(RELEASE_REQUEST_KINDS).map(([value, label]) => ({ value, label }))} />
          </Field>
        </ActionForm>
      ) : null}
    </div>
  );
}
