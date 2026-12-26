import { mayDeleteAnyNote } from "@/lib/work/access";
import { RecordAnnouncements } from "@/components/record-announcements";
import { RecordReminders } from "@/components/reminders";
import { customRoleHolders, stageRights, stageSignOff } from "@/lib/stage-roles";
import { CalendarDays, ChevronDown, Workflow } from "lucide-react";
import { ProjectLinks } from "@/components/project-links";
import { trackView } from "@/lib/recent";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ActionForm, ConfirmButton, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { Badge, Card, cx, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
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
  MetaChip,
  MetaSep,
  ModuleIcon,
  PrevNext,
  PropertiesPanel,
  PropRow,
  RecordScreen,
  StageNav,
  StatusBand,
} from "@/components/screens";
import { AssetLinksPanel } from "@/components/asset-links";
import { CiLinksPanel } from "@/components/ci-links";
import { HistoryTab, TasksTab, TimeTab } from "@/components/work-tabs";
import { readConversationFilter } from "@/components/conversations-tab";
import { RecordConversationsTab } from "@/components/record-conversations";
import { PlanSections } from "@/components/plan-sections";
import { ChangeDowntimes } from "@/components/change-downtimes";
import { readConversationOpen } from "@/lib/problems/conversation-open";
import { RecordAttachments, StageFileBox } from "@/components/record-attachments";
import { stageBoxes } from "@/lib/stage-file-boxes";
import { NextReview, StageScheduleBlock } from "@/components/release-stage-schedule";
import { conflictCheckMessage } from "@/lib/changes/conflict-check";
import { stageUpdates } from "@/lib/stage-updates";
import { changeStageSchedules } from "@/lib/changes/service";
import { changeScheduleFields, hasChangeStageSchedule } from "@/lib/changes/stage-schedule";
import { EMPTY_SCHEDULE } from "@/lib/releases/stage-schedule";
import { saveChangeStageScheduleAction, saveNextReviewAction } from "../actions";
import { can, requireUser } from "@/lib/auth/session";
import { loadChangeOptions } from "@/lib/changes/options";
import { CHANGE_APPROVAL_STAGES, changeApprovalLevels } from "@/lib/changes/approvals";
import { adHocDelegationOn, approvalScopeFor } from "@/lib/delegation";
import { delegateLevelApprovalAction, takeBackLevelApprovalAction } from "@/app/approvals/delegation-actions";
import { StageApprovals } from "@/components/stage-approvals";
import { addChangeApprovalLevelAction, decideChangeApprovalAction, deleteChangeApprovalLevelAction } from "../approval-actions";
import { changeWhereFor } from "@/lib/changes/scope";
import { scheduleConflicts } from "@/lib/changes/service";
import { flowOffers, parseFlow, stageHasSteps, stepFrom, targetLabel } from "@/lib/changes/flow";
import { CHANGE_ROLES, CHANGE_STAGE_ICON, CHANGE_STAGE_LABEL, earlierStages, nextStage, type ChangeStageKey } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { neighbourNumbers } from "@/lib/neighbours";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { scopeFor } from "@/lib/permissions";
import { offersPickUp } from "@/lib/requests/pick-up";
import { projectWhereFor } from "@/lib/projects/service";
import { problemWhereFor } from "@/lib/problems/scope";
import { releaseWhereFor } from "@/lib/releases/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor, type ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { DateTime } from "luxon";
import { recordNumber } from "@/lib/record-number";
import {
  advanceAction,
  approveChangeStageAction,
  assignChangeAction,
  pickUpChangeAction,
  cancelAction,
  copyChangeAction,
  linkChildChangesAction,
  linkParentChangeAction,
  linkProblemAction,
  linkRequestAction,
  restoreChangeAction,
  saveClosure,
  savePlan,
  saveStageNoteAction,
  sendBackAction,
  setStatusAction,
  trashChangeAction,
  unlinkChangeFromChangeAction,
  unlinkProblemAction,
  unlinkRequestAction,
} from "../actions";

/** The record's sections, listed under the stages in the left column. */
const SECTIONS = [
  ["overview", "Overview"],
  ["planning", "Planning"],
  ["cab", "CAB"],
  ["stages", "Stage notes"],
  ["links", "Associations"],
  ["assets", "Assets"],
  ["cis", "CIs and impact"],
  ["tasks", "Tasks"],
  ["conversations", "Conversations"],
  ["time", "Worklogs"],
  ["reminders", "Reminders"],
  ["announcements", "Announcements"],
  ["history", "History"],
] as const;

const HISTORY_LABELS: Record<string, string> = {
  "change.created": "Change created",
  "change.stage_approved": "Stage signed off",
  "announcement.added": "Announcement added",
  "announcement.deleted": "Announcement deleted",
  "change.updated": "Updated",
  "change.status": "Status changed",
  "change.stage": "Moved to the next stage",
  "change.sent_back": "Sent back",
  "change.cancelled": "Cancelled",
  "change.stage_note": "Stage note saved",
  "change.request_linked": "Request linked",
  "change.request_unlinked": "Request unlinked",
  "change.problem_linked": "Problem linked",
  "change.change_linked": "Change linked",
  "change.change_unlinked": "Change unlinked",
  "change.parent_linked": "Parent change linked",
  "change.parent_unlinked": "Parent change detached",
  "change.child_linked": "Child change linked",
  "change.child_unlinked": "Child change detached",
  "change.copied": "Copied to a new change",
  "change.copied_from": "Copied from another change",
  // Phase 200: Send notification.
  "change.notified": "Notification sent",
  // Phase 205: a stage's own schedule.
  "change.stage_schedule": "Stage schedule changed",
  // Phase 207: the change's own downtimes (Planning > Downtime schedule).
  "change.downtime_added": "Downtime added",
  "change.downtime_updated": "Downtime changed",
  "change.downtime_deleted": "Downtime deleted",
  "change.problem_unlinked": "Problem unlinked",
  "change.release_linked": "Added to a release",
  "asset.linked": "Asset linked",
  "asset.unlinked": "Asset unlinked",
  "ci.linked": "CI linked",
  "ci.unlinked": "CI unlinked",
  "change.release_unlinked": "Removed from a release",
  "change.trashed": "Moved to trash",
  "change.restored": "Restored from trash",
  "cab.approved_vote": "CAB member approved",
  "cab.rejected_vote": "CAB member rejected",
  "cab.approved": "CAB approved the change",
  "cab.rejected": "CAB rejected the change",
  "change.approval_level_added": "Approval level added",
  "change.approval_level_deleted": "Approval level deleted",
  "change.approval_sent": "Sent for approval",
  "change.approval_approved": "Approved",
  "change.approval_rejected": "Rejected",
  // Phase 262: ad-hoc delegation of one approval.
  "change.approval_delegated": "Approval delegated",
  "change.approval_delegation_taken_back": "Approval taken back",
  "change.approval_moved": "Approval moved to someone else",
  "change.cab_vote_moved": "CAB vote moved to someone else",
  // Phase 404: the workflow's steps.
  "change.approval_withdrawn": "Approval withdrawn",
  "change.flow_held": "Workflow step waiting",
};

const CAB_BADGE = {
  NOT_REQUESTED: null,
  PENDING: { label: "Waiting for CAB", color: "#d97706" },
  APPROVED: { label: "CAB approved", color: "#16a34a" },
  REJECTED: { label: "CAB rejected", color: "#dc2626" },
} as const;

/** A 26px outline button of the action bar (Scheduler, Workflow). */
const barButton = "inline-flex h-[1.7333rem] items-center gap-1.5 rounded border border-sd-input bg-white px-2.5 text-[0.8667rem] text-sd-text hover:bg-slate-50";
/** The selects and comment boxes of the status band. */
const bandControl = "h-[1.7333rem] rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";
// SubmitButton is a 30px primary button; these wrappers make it the band's 26px size.
const bandSubmit = "[&>button]:h-[1.7333rem] [&>button]:px-2.5 [&>button]:text-[0.8rem]";
// Outline look for Update status; transparent rather than white, as the dark theme only darkens the bg-white class itself.
const bandSecondary = cx(bandSubmit, "[&>button]:border [&>button]:border-sd-input [&>button]:bg-transparent [&>button]:font-normal [&>button]:text-sd-text [&>button]:hover:bg-sd-bubble");

/** An empty grid cell, so the next detail row starts in the right-hand column. */
function Gap() {
  return <div aria-hidden className="hidden sm:block" />;
}

export default async function ChangePage({ params, searchParams }: PageProps<"/changes/[number]">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const sp = await searchParams;
  // Phase 200: the Notes tab became Conversations (notes are part of it), as on problems.
  const askedTab = String(sp.tab ?? "overview");
  const tab = askedTab === "notes" ? "conversations" : askedTab;
  const scope = changeWhereFor(user, "view");
  if (!scope || !Number.isInteger(number)) notFound();
  const include = {
    changeType: true,
    template: { select: { name: true, preApproved: true } },
    workflow: true,
    status: true,
    priority: { select: { name: true, color: true } },
    impact: { select: { name: true } },
    urgency: { select: { name: true } },
    risk: { select: { name: true, color: true } },
    reason: { select: { name: true } },
    downtimeType: { select: { name: true } },
    site: { select: { name: true } },
    group: { select: { name: true } },
    category: { select: { name: true } },
    subCategory: { select: { name: true } },
    item: { select: { name: true } },
    cab: { select: { name: true } },
    closureCode: { select: { name: true } },
    requester: { select: { name: true } },
    owner: { select: { name: true } },
    manager: { select: { name: true } },
    implementer: { select: { name: true } },
    reviewer: { select: { name: true } },
    lineManager: { select: { name: true } },
    uatOwner: { select: { name: true } },
    approver: { select: { name: true } },
  } as const;
  let change = await db.change.findFirst({ where: { AND: [scope, { number }] }, include });
  const deleteScope = changeWhereFor(user, "delete");
  if (!change && deleteScope) change = await db.change.findFirst({ where: { ...deleteScope, isDeleted: true, number }, include });
  if (!change) notFound();
  await trackView(user.id, "Change", change.id);

  const editScope = changeWhereFor(user, "edit");
  // Previous and next follow the list: the changes this person can see, newest first.
  const listScope: Prisma.ChangeWhereInput = { AND: [scope, { isDeleted: false }] };
  // The association counts use the same scopes as the Associations tab, so they never count
  // records this person cannot open (nor ones in the trash). No access to a module: no row.
  const rScope = requestWhereFor(user, "view");
  const pScope = problemWhereFor(user, "view");
  const relScope = releaseWhereFor(user, "view");
  const projScope = projectWhereFor(user, "view");
  const [settings, options, editable, conflicts, overlapping, taskCounts, requestsCaused, requestsInitiated, linkedParent, linkedChildren, problemCount, projectsCaused, projectsInitiated, releaseCount, neighbours] = await Promise.all([
    getSetting("itsm"),
    loadChangeOptions(),
    editScope ? db.change.count({ where: { AND: [editScope, { id: change.id }] } }) : 0,
    scheduleConflicts(db, change),
    change.scheduledStart && change.scheduledEnd && !change.completedAt
      ? db.change.findMany({
          where: {
            AND: [scope, { id: { not: change.id }, completedAt: null, scheduledStart: { lt: change.scheduledEnd }, scheduledEnd: { gt: change.scheduledStart } }],
          },
          select: { number: true, title: true },
          take: 10,
        })
      : [],
    db.workTask.groupBy({ by: ["status"], where: { changeId: change.id }, _count: { _all: true } }),
    rScope ? db.changeRequestLink.count({ where: { changeId: change.id, relation: "CAUSED", request: rScope } }) : null,
    rScope ? db.changeRequestLink.count({ where: { changeId: change.id, relation: "INITIATED", request: rScope } }) : null,
    // Phase 140: the parent (at most one) and the children, as far as this person can see them.
    db.change.count({ where: { AND: [scope, { linksFrom: { some: { toId: change.id } } }] } }),
    db.change.count({ where: { AND: [scope, { linksTo: { some: { fromId: change.id } } }] } }),
    pScope ? db.changeProblemLink.count({ where: { changeId: change.id, problem: pScope } }) : null,
    // INITIATED: the change started the project ("Projects caused by change"); CAUSED: the project caused it.
    projScope ? db.projectChange.count({ where: { changeId: change.id, kind: "INITIATED", project: projScope } }) : null,
    projScope ? db.projectChange.count({ where: { changeId: change.id, kind: "CAUSED", project: projScope } }) : null,
    relScope ? db.releaseChangeLink.count({ where: { changeId: change.id, release: relScope } }) : null,
    neighbourNumbers(db.change.findFirst, listScope, change.number),
  ]);
  const open = !change.completedAt && !change.isDeleted;
  // The person's change roles decide which stages they may edit, see and sign off (Setup > Change roles).
  const [rights, signOff, customRoles] = await Promise.all([stageRights(user, "CHANGE", change.id), stageSignOff("CHANGE", change.id), customRoleHolders("CHANGE", change.id)]);
  // Each stage's approval levels (Phase 137), the approvals the viewer decides (Phase 262: those in
  // their scope, ad-hoc delegations included), and approvers to pick; and (Phase 263) whether
  // approvals may be delegated from the stage.
  const adHoc = tab === "stages" && (await adHocDelegationOn());
  const [approvalLevels, actFor, approverChoices] =
    tab === "stages"
      ? await Promise.all([
          changeApprovalLevels(change.id),
          approvalScopeFor(db, user.id).then((scope) =>
            db.changeApproval.findMany({ where: { AND: [scope, { level: { changeId: change.id } }] }, select: { id: true } }).then((rows) => rows.map((r) => r.id)),
          ),
          db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN" }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 500 }),
        ])
      : [[], [], []];
  const mayEditStage = (stage: string) => editable > 0 && open && Boolean(rights?.canEdit(stage));
  // Phase 204: a box's files follow the change's own Attachments (a file is not a field, so a closed
  // change still takes one), with the box's own stage under the person's change roles.
  const mayFillBox = (stage: string) => editable > 0 && !change.isDeleted && Boolean(rights?.canEdit(stage));
  // Phase 205: UAT's and the Release stage's own schedules, for the Stage notes tab.
  const stageSchedules: Awaited<ReturnType<typeof changeStageSchedules>> = tab === "stages" ? await changeStageSchedules(change.id) : {};
  // Phase 206: who last updated each stage.
  const updatesByStage = tab === "stages" ? await stageUpdates("change", change.id, change.workflow.stages) : {};
  const canEdit = mayEditStage(change.stage);
  const canSignOff = open && Boolean(signOff?.needed && !signOff.given && rights?.canApprove(change.stage));
  const canAssign = can(user, "changes", "assign");
  const ref = `${settings.changePrefix}${change.number}`;
  const owner = { kind: "change" as const, id: change.id };
  const stages = change.workflow.stages;
  const currentIndex = stages.indexOf(change.stage);
  const next = nextStage(stages, change.stage);
  const earlier = earlierStages(stages, change.stage);
  // Phase 404: the statuses the change's workflow offers, and what its step for the present status does.
  const flow = parseFlow(change.workflow.flow);
  const stageStatuses = options.stageStatus.filter((s) => s.stage === change.stage && !s.isSystem && flowOffers(flow, { id: s.value, listedOnly: s.listedOnly }));
  const named = options.stageStatus.map((s) => ({ id: s.value, stage: s.stage, name: s.label }));
  const step = open ? stepFrom(flow, change.statusId) : null;
  const asked = step?.kind === "approval" ? await db.changeApprovalLevel.findFirst({ where: { changeId: change.id, flowStepId: step.id }, orderBy: { createdAt: "desc" }, select: { status: true } }) : null;
  // The band's move: a button with its hint, or only the hint where nothing is to be pressed.
  const stepMove: { label?: string; hint: string } | null =
    step?.kind === "move"
      ? { label: `Move to ${targetLabel(step.to, named)}`, hint: step.trigger === "manual" ? "This step waits for someone to confirm it." : "This step did not run by itself. The history says why." }
      : step?.kind === "approval"
        ? !asked
          ? { label: `Ask for ${step.name}`, hint: `${step.name} has not been asked yet.` }
          : asked.status === "PENDING"
            ? { hint: `Waiting for ${step.name}.` }
            : { label: `Move to ${targetLabel(asked.status === "APPROVED" ? step.approved : step.rejected, named)}`, hint: `${step.name} was ${asked.status === "APPROVED" ? "approved" : "rejected"}.` }
        : open && stageHasSteps(flow, named, change.stage)
          ? { hint: change.stage === "cab" && change.cabStatus === "PENDING" ? "Waiting for the CAB to approve." : change.stage === "cab" && change.cabStatus === "REJECTED" ? "The CAB rejected this change. Send it back or cancel it." : "In this workflow the status moves the change on." }
          : null;
  const move: { label?: string; hint: string } =
    stepMove ??
    (next
      ? {
          label: `Move to ${CHANGE_STAGE_LABEL[next]}`,
          hint:
            change.stage === "cab" && change.cabStatus !== "APPROVED"
              ? "Waiting for the CAB to approve."
              : next === "cab"
                ? `Starts a CAB evaluation${change.cab ? ` with ${change.cab.name}` : " (choose a CAB first)"}.`
                : "Stage tasks must be finished first.",
        }
      : { hint: "This is the last stage. Set the status to completed to close the change." });
  const cabBadge = CAB_BADGE[change.cabStatus];
  const notes = (change.stageNotes as Record<string, string> | null) ?? {};
  const stageLabel = CHANGE_STAGE_LABEL[change.stage] ?? change.stage;
  const StageIcon = CHANGE_STAGE_ICON[change.stage as ChangeStageKey] ?? CHANGE_STAGE_ICON.submission;
  const tasksTotal = taskCounts.reduce((n, t) => n + t._count._all, 0);
  const tasksDone = taskCounts.find((t) => t.status === "COMPLETED")?._count._all ?? 0;
  const tabHref = (key: string) => `/changes/${number}?tab=${key}`;
  const linksHref = tabHref("links");
  const canCopy = !change.isDeleted && can(user, "changes", "create");
  const canSendBack = canEdit && earlier.length > 0;
  const canCancel = canEdit && can(user, "changes", "close");
  const canTrash = !change.isDeleted && Boolean(deleteScope);

  const properties = (
    <PropertiesPanel>
      <PropRow label="Change ID">{ref}</PropRow>
      <PropRow label="Status">
        <span className="inline-flex flex-wrap items-center gap-x-1">
          <span>{change.status.name}</span>
          {" / "}
          <StageIcon className="h-3.5 w-3.5 shrink-0 text-sd-muted" aria-hidden />
          <span>{stageLabel}</span>
        </span>
      </PropRow>
      <PropRow label="Workflow">{change.workflow.name}</PropRow>
      <PropRow label="Template">{change.template?.name}</PropRow>
      <PropRow label="Change type">
        {change.changeType ? (
          <Badge color={change.changeType.color} shape="square">
            {change.changeType.name}
          </Badge>
        ) : null}
      </PropRow>
      <PropRow label="Change owner">{change.owner?.name}</PropRow>
      <PropRow label="Approval status">{cabBadge ? <Badge color={cabBadge.color}>{cabBadge.label}</Badge> : "Not configured"}</PropRow>
      <PropRow label="Risk">
        {change.risk ? (
          <Badge color={change.risk.color} shape="square">
            {change.risk.name}
          </Badge>
        ) : null}
      </PropRow>
      <PropRow label="Scheduled">{change.scheduledStart ? `${formatDateTime(change.scheduledStart)} – ${change.scheduledEnd ? formatDateTime(change.scheduledEnd) : "?"}` : null}</PropRow>
      <div className="mt-2">
        <AssocHeading>Associations</AssocHeading>
      </div>
      <div className="mt-1">
        <AssocCount
          label={linkedParent ? "Linked parent change" : linkedChildren ? "Linked child changes" : "Linked changes"}
          count={linkedParent || linkedChildren}
          href={linksHref}
        />
        {requestsCaused === null ? null : <AssocCount label="Requests caused by change" count={requestsCaused} href={linksHref} />}
        {requestsInitiated === null ? null : <AssocCount label="Requests that initiated change" count={requestsInitiated} href={linksHref} />}
        {problemCount === null ? null : <AssocCount label="Associated problems" count={problemCount} href={linksHref} />}
        {projectsCaused === null ? null : <AssocCount label="Projects caused by change" count={projectsCaused} href={linksHref} />}
        {projectsInitiated === null ? null : <AssocCount label="Project that initiated the change" count={projectsInitiated} href={linksHref} />}
        {releaseCount === null ? null : <AssocCount label="Associated releases" count={releaseCount} href={linksHref} />}
      </div>
    </PropertiesPanel>
  );

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/changes" label="changes" />
          {change.isDeleted ? (
            <ActionGroup>
              <ConfirmButton variant="group" action={restoreChangeAction.bind(null, change.id)} label="Restore" />
            </ActionGroup>
          ) : canEdit ? (
            <ActionGroup>
              <Link href={`/changes/${number}/edit`} className={groupItem}>
                Edit
              </Link>
              {/* Phase 307: the reference's Pick up, while the change has no owner. */}
              {canAssign && offersPickUp(change.ownerId) ? <ConfirmButton variant="group" action={pickUpChangeAction.bind(null, change.id)} label="Pick up" /> : null}
              {canAssign ? (
                <details className="relative">
                  <summary className={groupItem}>Assign</summary>
                  <div className={groupPopover}>
                    <ActionForm action={assignChangeAction.bind(null, change.id)} submitLabel="Assign" className="space-y-3">
                      <Field label="Change owner" name="ownerId" id="assign-owner">
                        <Select id="assign-owner" name="ownerId" options={options.technician} placeholder="— None —" defaultValue={change.ownerId ?? ""} />
                        <FieldError name="ownerId" />
                      </Field>
                      <Field label="Group" name="groupId" id="assign-group">
                        <Select id="assign-group" name="groupId" options={options.group} placeholder="— None —" defaultValue={change.groupId ?? ""} />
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
          {/* The change calendar, on this change's week when it is scheduled. */}
          <Link href={change.scheduledStart ? `/changes/calendar?view=week&date=${DateTime.fromJSDate(change.scheduledStart, { zone: viewerTimeZone() }).toISODate()}` : "/changes/calendar"} className={barButton}>
            <CalendarDays className="h-4 w-4 text-slate-500" aria-hidden />
            Scheduler
          </Link>
          {/* The workflow's stages; the list is unlabelled so the stage navigator's stays the only "Stages" list. */}
          <details data-menu="workflow" className="relative">
            <summary className={cx(barButton, "cursor-pointer list-none")}>
              <Workflow className="h-4 w-4 text-slate-500" aria-hidden />
              Workflow
              <ChevronDown className="h-3 w-3" aria-hidden />
            </summary>
            <div className="absolute right-0 z-30 mt-1 w-60 rounded border border-sd-border bg-white py-2 shadow-lg">
              <ul className="text-[0.8667rem]">
                {stages.map((s, i) => {
                  const Icon = CHANGE_STAGE_ICON[s as ChangeStageKey] ?? CHANGE_STAGE_ICON.submission;
                  return (
                    <li key={s} className={cx("flex h-[1.9333rem] items-center gap-2 px-3", i === currentIndex ? "font-medium text-indigo-600" : "text-sd-title")}>
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {CHANGE_STAGE_LABEL[s] ?? s}
                    </li>
                  );
                })}
              </ul>
              <div className="mt-1 space-y-1 border-t border-sd-border px-3 pt-2 text-[0.8667rem]">
                {/* Phase 143: the reference's workflow execution view. */}
                <Link href={`/changes/${change.number}/workflow`} className="block text-indigo-700 hover:underline">
                  View workflow execution
                </Link>
                {can(user, "admin.helpdesk", "manage") ? (
                  <Link href={`/admin/change-workflows/${change.workflowId}`} className="block text-indigo-700 hover:underline">
                    Open in Setup
                  </Link>
                ) : null}
              </div>
            </div>
          </details>
          {/* Phase 197: the reference's Actions (Add note, task and worklog, Copy, Delete, an announcement, review details), then ours. */}
          {(canEdit && !change.isDeleted) || canCopy || canSendBack || canCancel || canTrash ? (
            <ActionsMenu>
              {canEdit && !change.isDeleted ? <MenuItem href={`${tabHref("conversations")}&open=note#add-note`}>Add note</MenuItem> : null}
              {canEdit && !change.isDeleted ? <MenuItem href={`${tabHref("tasks")}#add-task`}>Add task</MenuItem> : null}
              {canEdit && !change.isDeleted ? <MenuItem href={`/changes/${number}/tasks/from-template`}>Add task from template</MenuItem> : null}
              {canEdit && !change.isDeleted ? <MenuItem href={`${tabHref("time")}#add-worklog`}>Add worklog</MenuItem> : null}
              {canCopy ? <ConfirmButton variant="menu" action={copyChangeAction.bind(null, change.id)} label="Copy change" confirm="Create a new change with the same details?" /> : null}
              {canTrash ? <ConfirmButton variant="menu" action={trashChangeAction.bind(null, change.id)} label="Delete change" confirm="Move this change to the trash?" /> : null}
              {canEdit && !change.isDeleted ? <MenuItem href={`${tabHref("announcements")}#new-announcement`}>Make an announcement</MenuItem> : null}
              {canEdit && !change.isDeleted ? <MenuItem href={`${tabHref("conversations")}&open=notify#send-notification`}>Send notification</MenuItem> : null}
              {/* Phase 204: the reference's Enter impact details, rollout plan, backout plan and checklist, when the workflow plans. */}
              {!change.isDeleted && stages.includes("planning") && mayEditStage("planning")
                ? (
                    [
                      ["impactDetails", "Enter impact details"],
                      ["rolloutPlan", "Enter rollout plan"],
                      ["backoutPlan", "Enter backout plan"],
                      ["checklist", "Enter checklist"],
                    ] as const
                  ).map(([key, label]) => (
                    <MenuItem key={key} href={`${tabHref("planning")}#plan-${key}`}>
                      {label}
                    </MenuItem>
                  ))
                : null}
              {canEdit && !change.isDeleted && stages.includes("review") ? <MenuItem href={`${tabHref("stages")}#stage-review`}>Enter review details</MenuItem> : null}
              {/* Phase 206: the reference's Refresh schedule conflicts: checked again on the spot, with what it found. */}
              {!change.isDeleted ? <MenuItem href={`/changes/${number}?conflicts=checked`}>Refresh schedule conflicts</MenuItem> : null}
              {canSendBack ? (
                <MenuDisclosure item="send-back" label="Send back">
                  <ActionForm action={sendBackAction.bind(null, change.id)} submitLabel="Send back" className="space-y-2">
                    <Field label="Send back to" name="target">
                      <Select name="target" options={earlier.map((s) => ({ value: s, label: CHANGE_STAGE_LABEL[s] }))} defaultValue={earlier[earlier.length - 1]} />
                    </Field>
                    <Field label="Reason" name="comment" id="sendback-comment">
                      <Input name="comment" id="sendback-comment" />
                      <FieldError name="comment" />
                    </Field>
                  </ActionForm>
                </MenuDisclosure>
              ) : null}
              {canCancel ? (
                <MenuDisclosure item="cancel" label="Cancel this change">
                  <ActionForm action={cancelAction.bind(null, change.id)} submitLabel="Cancel change" className="space-y-2">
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
      prevNext={<PrevNext prevHref={neighbours.newer ? `/changes/${neighbours.newer}` : null} nextHref={neighbours.older ? `/changes/${neighbours.older}` : null} noun="change" />}
      nav={
        <StageNav
          stages={stages.map((s) => ({ key: s, label: CHANGE_STAGE_LABEL[s] ?? s, href: `${tabHref("stages")}#stage-${s}` }))}
          current={change.stage}
          sections={SECTIONS.map(([key, label]) => ({ key, label, href: tabHref(key), count: key === "tasks" && tasksTotal ? `${tasksDone}/${tasksTotal}` : undefined }))}
          currentSection={tab}
        />
      }
      icon={<ModuleIcon module="change" size="lg" />}
      reference={ref}
      title={change.title}
      badges={
        <>
          {cabBadge ? <Badge color={cabBadge.color}>{cabBadge.label}</Badge> : null}
          {change.template?.preApproved && !change.workflow.stages.includes("cab") ? <Badge color="#16a34a">Standard change</Badge> : null}
          {change.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
        </>
      }
      meta={
        <>
          <MetaChip>{change.template?.name ?? change.changeType?.name ?? "Change"}</MetaChip>
          <MetaSep />
          <span>
            Requested by <span className="text-indigo-600">{change.requester?.name ?? "unknown"}</span> on {formatDateTime(change.createdAt)}
          </span>
          {linkedParent ? <Badge color="#2563eb">Child change</Badge> : linkedChildren ? <Badge color="#9333ea">Parent change</Badge> : null}
        </>
      }
      heading={stageLabel}
      band={
        <StatusBand
          status={
            <Badge color={change.status.color}>
              {change.status.name}
            </Badge>
          }
        >
          {open && signOff?.needed ? (
            <div className="mb-3 flex flex-wrap items-end gap-3 text-[0.8667rem]">
              <p className="text-sd-text">
                {signOff.given ? `${signOff.label} signed off by ${signOff.given.user?.name ?? "someone"}.` : `${signOff.label} needs a sign-off before it moves on.`}
              </p>
              {canSignOff ? (
                <ActionForm action={approveChangeStageAction.bind(null, change.id)} hideSubmit hideMessages className="flex flex-wrap items-end gap-2">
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
              <ActionForm action={setStatusAction.bind(null, change.id)} hideSubmit hideMessages className="flex flex-wrap items-end gap-2">
                <div>
                  {stageStatuses.length ? (
                    <>
                      <label htmlFor="stage-status" className="block text-[0.8rem] text-sd-muted">
                        Status in {stageLabel}
                      </label>
                      <select id="stage-status" name="statusId" defaultValue={change.statusId} className={cx(bandControl, "mt-1 min-w-44")}>
                        {stageStatuses.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                        {/* Phase 296: the record's own status, when the stage's list no longer offers it. */}
                        {!stageStatuses.some((s) => s.value === change.statusId) ? <option value={change.statusId}>{change.status.name} (current)</option> : null}
                      </select>
                    </>
                  ) : (
                    <>
                      <div className="text-[0.8rem] text-sd-muted">Status in {stageLabel}</div>
                      <p className="mt-1 text-[0.8667rem] leading-[1.7333rem] text-sd-text">Set by the CAB decision.</p>
                    </>
                  )}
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
              {move.label ? (
                <ActionForm action={advanceAction.bind(null, change.id)} hideSubmit hideMessages className="flex flex-wrap items-end gap-2">
                  <p className="basis-full text-[0.8rem] text-sd-muted">{move.hint}</p>
                  <div>
                    <label htmlFor="advance-comment" className="sr-only">
                      Comment
                    </label>
                    <input id="advance-comment" name="comment" placeholder="Comment" className={cx(bandControl, "w-44")} />
                  </div>
                  <span className={bandSubmit}>
                    <SubmitButton label={move.label} />
                  </span>
                  <div className="basis-full empty:hidden">
                    <FormMessages />
                  </div>
                </ActionForm>
              ) : (
                <p className="max-w-xs text-[0.8rem] text-sd-muted">{move.hint}</p>
              )}
            </div>
          ) : null}
        </StatusBand>
      }
      aside={
        <>
          {properties}
          {/* Files go with the change at any stage the person may edit (as the server checks), closed ones too. */}
          <RecordAttachments kind="change" recordId={change.id} canEdit={editable > 0 && Boolean(rights?.canEdit(change.stage))} />
        </>
      }
    >
      {sp.conflicts === "checked" ? (
        <p role="status" className="rounded-md border border-sd-border bg-white p-3 text-sm text-sd-text">
          {conflictCheckMessage(Boolean(change.scheduledStart && change.scheduledEnd), {
            freezes: new Set(conflicts?.freezes.map((f) => f.window.name) ?? []).size,
            outsideMaintenance: Boolean(conflicts?.outsideMaintenance),
            overlapping: overlapping.length,
          })}
        </p>
      ) : null}
      {conflicts && (conflicts.freezes.length || conflicts.outsideMaintenance) ? (
        <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {conflicts.freezes.length ? <p>The schedule falls in a freeze window: {[...new Set(conflicts.freezes.map((f) => f.window.name))].join(", ")}.</p> : null}
          {conflicts.outsideMaintenance ? <p>The schedule is outside every maintenance window that applies to this change.</p> : null}
        </div>
      ) : null}
      {overlapping.length ? (
        <p className="text-sm text-slate-600">
          Also scheduled at the same time:{" "}
          {overlapping.map((o) => (
            <Link key={o.number} href={`/changes/${o.number}`} className="mr-2 text-indigo-700 underline">
              {settings.changePrefix}
              {o.number} {o.title}
            </Link>
          ))}
        </p>
      ) : null}

      {tab === "planning" ? (
        <Card className="p-5">
          {/* Phase 201: the reference's four sections, each with who last changed it. */}
          <PlanSections
            kind="change"
            id={change.id}
            values={{ impactDetails: change.impactDetails, rolloutPlan: change.rolloutPlan, backoutPlan: change.backoutPlan, checklist: change.checklist }}
            canEdit={mayEditStage("planning")}
            action={savePlan.bind(null, change.id)}
          />
          {/* Phase 204: each section's own files (beside the plan's one form, which cannot hold them), when the workflow plans. */}
          {stages.includes("planning") ? (
            <div className="mt-4 grid gap-3" aria-label="Planning files" role="group">
              {stageBoxes("change", "planning").map((b) => (
                <StageFileBox key={b.slot} recordId={change.id} box={b} canEdit={mayFillBox("planning")} />
              ))}
            </div>
          ) : null}
          {/* Phase 207: the reference's Downtime schedule: the form's window, the change's own downtimes and its releases'. */}
          <ChangeDowntimes changeId={change.id} canEdit={mayEditStage("planning") && !change.isDeleted} user={user} releasePrefix={settings.releasePrefix} />
        </Card>
      ) : tab === "cab" ? (
        <CabTab changeId={change.id} />
      ) : tab === "stages" ? (
        <div className="space-y-4">
          {stages.map((s, i) =>
            rights && !rights.canView(s) ? (
              <Card key={s} id={`stage-${s}`} className="scroll-mt-16 p-4">
                <h3 className="text-[0.8667rem] font-medium text-sd-title">{CHANGE_STAGE_LABEL[s]}</h3>
                <p className="text-[0.8667rem] text-sd-muted">Your change roles do not show this stage.</p>
              </Card>
            ) : (
              <Card key={s} id={`stage-${s}`} className="scroll-mt-16 p-4">
                {/* Phase 205: the Review stage's Next review on, and UAT's and the Release stage's own schedules. */}
                {s === "review" ? <NextReview value={change.nextReviewAt} canEdit={mayEditStage("review")} action={saveNextReviewAction.bind(null, change.id)} /> : null}
                {hasChangeStageSchedule(s) ? (
                  <StageScheduleBlock
                    stage={s}
                    label={CHANGE_STAGE_LABEL[s] ?? s}
                    schedule={stageSchedules[s] ?? EMPTY_SCHEDULE}
                    canEdit={mayEditStage(s)}
                    action={saveChangeStageScheduleAction.bind(null, change.id, s)}
                    fields={changeScheduleFields(s)}
                  />
                ) : null}
                <ActionForm action={saveStageNoteAction.bind(null, change.id, s)} hideSubmit={!mayEditStage(s) || i > currentIndex} className="space-y-2">
                  <Field label={`${CHANGE_STAGE_LABEL[s]} notes`} name="note" id={`note-${s}`}>
                    <Textarea name="note" id={`note-${s}`} rows={3} defaultValue={notes[s] ?? ""} disabled={!mayEditStage(s) || i > currentIndex} />
                  </Field>
                </ActionForm>
                {/* Phase 204: the stage's own file boxes (Planning's are on its tab). */}
                {s !== "planning" && stageBoxes("change", s).length ? (
                  <div className="mt-3 grid gap-3">
                    {stageBoxes("change", s).map((b) => (
                      <StageFileBox key={b.slot} recordId={change.id} box={b} canEdit={mayFillBox(s)} />
                    ))}
                  </div>
                ) : null}
                <div className="mt-3">
                  <TasksTab owner={owner} canEdit={mayEditStage(s) && i >= currentIndex} technicians={options.technician} stage={s} />
                </div>
                {CHANGE_APPROVAL_STAGES.includes(s) ? (
                  <StageApprovals
                    actions={{
                      add: addChangeApprovalLevelAction.bind(null, change.id, s),
                      remove: (levelId) => deleteChangeApprovalLevelAction.bind(null, change.id, levelId),
                      decide: (approvalId) => decideChangeApprovalAction.bind(null, approvalId),
                      noun: "change",
                    }}
                    stage={s}
                    label={CHANGE_STAGE_LABEL[s]}
                    levels={approvalLevels.filter((l) => l.stage === s)}
                    isCurrent={open && i === currentIndex}
                    canAdd={mayEditStage(s) && i >= currentIndex}
                    canDelete={mayEditStage(s) && i >= currentIndex}
                    actFor={actFor}
                    technicians={approverChoices}
                    delegation={{
                      delegate: (approvalId) => delegateLevelApprovalAction.bind(null, "change", approvalId),
                      takeBack: (approvalId) => takeBackLevelApprovalAction.bind(null, "change", approvalId),
                      viewerId: user.id,
                      isManager: change.managerId === user.id,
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
      ) : tab === "links" ? (
        <>
          <ProjectLinks user={user} changeId={change.id} />
          <LinksTab
            changeId={change.id}
            changeNumber={change.number}
            canEdit={editable > 0 && !change.isDeleted}
            user={user}
            problemPrefix={settings.problemPrefix}
            releasePrefix={settings.releasePrefix}
            changePrefix={settings.changePrefix}
          />
        </>
      ) : tab === "assets" ? (
        <AssetLinksPanel kind="change" ownerId={change.id} canEdit={canEdit} user={user} />
      ) : tab === "cis" ? (
        <CiLinksPanel kind="change" ownerId={change.id} canEdit={editable > 0 && !change.isDeleted} user={user} showImpact />
      ) : tab === "tasks" ? (
        <TasksTab owner={owner} canEdit={canEdit} technicians={options.technician} stageLabels={CHANGE_STAGE_LABEL} stage={null} added={(await searchParams).added} />
      ) : tab === "conversations" ? (
        <RecordConversationsTab
          kind="change"
          record={{ id: change.id, number: change.number, title: change.title, ref }}
          userId={user.id}
          canEdit={canEdit && !change.isDeleted}
          canDeleteAnyNote={canEdit && !change.isDeleted && (await mayDeleteAnyNote(user, owner))}
          filter={readConversationFilter(sp)}
          openForm={readConversationOpen(sp).form}
        />
      ) : tab === "time" ? (
        <TimeTab owner={owner} userId={user.id} canEdit={canEdit} types={options.worklogType} />
      ) : tab === "reminders" ? (
        <RecordReminders kind="change" recordId={change.id} userId={user.id} />
      ) : tab === "announcements" ? (
        <RecordAnnouncements kind="change" recordId={change.id} viewer={user} canEdit={canEdit} defaults={{ title: change.title, body: change.description }} />
      ) : tab === "history" ? (
        <HistoryTab owner={owner} labels={HISTORY_LABELS} />
      ) : (
        <>
          <div className="space-y-4">
            <DetailSection title="Details">
              <DetailRow label="Change requester">{change.requester?.name}</DetailRow>
              <DetailRow label="Site">{change.site?.name}</DetailRow>
              <DetailRow label="Change type">{change.changeType?.name}</DetailRow>
              <DetailRow label="Group">{change.group?.name}</DetailRow>
              <DetailRow label="Retrospective">{change.retrospective ? "Yes" : "No"}</DetailRow>
              <DetailRow label="Change owner">{change.owner?.name}</DetailRow>
              <DetailRow label="Impact">{change.impact?.name}</DetailRow>
              <DetailRow label="Change manager">{change.manager?.name}</DetailRow>
              <DetailRow label="Urgency">{change.urgency?.name}</DetailRow>
              <DetailRow label="Stage">{stageLabel}</DetailRow>
              <DetailRow label="Priority">
                {change.priority ? (
                  <Badge color={change.priority.color} shape="square">
                    {change.priority.name}
                  </Badge>
                ) : null}
              </DetailRow>
              <DetailRow label="Status">{change.status.name}</DetailRow>
              <DetailRow label="Risk">{change.risk?.name}</DetailRow>
              <DetailRow label="Status comment">{change.statusComment}</DetailRow>
            </DetailSection>
            <DetailSection title="Roles">
              {CHANGE_ROLES.filter((r) => r.key !== "requester" && r.key !== "owner" && r.key !== "manager").map((r) => (
                <DetailRow key={r.key} label={r.label}>
                  {(change[r.key] as { name: string } | null)?.name}
                </DetailRow>
              ))}
              <DetailRow label="CAB">{change.cab?.name}</DetailRow>
              {customRoles.map((r) => (
                <DetailRow key={r.id} label={r.name}>
                  {r.holder?.name}
                </DetailRow>
              ))}
            </DetailSection>
            <DetailSection title="CSI section">
              <DetailRow label="Category">{change.category?.name}</DetailRow>
              <DetailRow label="Sub category">{change.subCategory?.name}</DetailRow>
              <DetailRow label="Item">{change.item?.name}</DetailRow>
              <DetailRow label="Services affected">{change.servicesAffected}</DetailRow>
              <DetailRow label="Reason for change">{change.reason?.name}</DetailRow>
            </DetailSection>
            <DetailSection title="Schedule and downtime">
              <DetailRow label="Scheduled start">{change.scheduledStart ? formatDateTime(change.scheduledStart) : null}</DetailRow>
              <DetailRow label="Scheduled end">{change.scheduledEnd ? formatDateTime(change.scheduledEnd) : null}</DetailRow>
              <DetailRow label="Downtime start">{change.downtimeStart ? formatDateTime(change.downtimeStart) : null}</DetailRow>
              <DetailRow label="Downtime end">{change.downtimeEnd ? formatDateTime(change.downtimeEnd) : null}</DetailRow>
              <DetailRow label="Downtime type">{change.downtimeType?.name}</DetailRow>
              <Gap />
            </DetailSection>
          </div>
          <RecordFieldValues module="CHANGE" values={change.customFields} />
          <Card className="p-5">
            <h2 className="mb-2 text-sm font-semibold">Description</h2>
            <p className="text-sm whitespace-pre-wrap text-slate-700">{change.description || "No description."}</p>
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Closure</h2>
            <ActionForm action={saveClosure.bind(null, change.id)} hideSubmit={!mayEditStage("close")} className="grid gap-3 sm:grid-cols-2">
              <Field label="Closure code" name="closureCodeId">
                <Select name="closureCodeId" options={options.changeClosureCode} placeholder="— None —" defaultValue={change.closureCodeId ?? ""} disabled={!mayEditStage("close")} />
              </Field>
              <Field label="Closure comments" name="closureComments">
                <Input name="closureComments" defaultValue={change.closureComments ?? ""} disabled={!mayEditStage("close")} />
              </Field>
            </ActionForm>
            {change.completedAt ? <p className="mt-2 text-xs text-slate-500">Closed {formatDateTime(change.completedAt)}</p> : null}
          </Card>
        </>
      )}
    </RecordScreen>
  );
}

const DECISION = {
  PENDING: { label: "Waiting", color: "#d97706" },
  APPROVED: { label: "Approved", color: "#16a34a" },
  REJECTED: { label: "Rejected", color: "#dc2626" },
} as const;

async function CabTab({ changeId }: { changeId: string }) {
  const rounds = await db.cabRound.findMany({
    where: { changeId },
    orderBy: { round: "desc" },
    include: { votes: { include: { approver: { select: { name: true } } }, orderBy: { approver: { name: "asc" } } } },
  });
  if (!rounds.length) return <p className="text-sm text-slate-500">No CAB evaluation yet. It starts when the change moves to CAB evaluation.</p>;
  return (
    <div className="space-y-4">
      {rounds.map((r) => (
        <Card key={r.id} className="p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">
              Round {r.round} · {r.cabName}
            </span>
            <Badge color={DECISION[r.status].color}>{DECISION[r.status].label}</Badge>
            <span className="text-xs text-slate-500">
              {r.rule === "ALL" ? "every member must approve" : "first decision counts"} · started {formatDateTime(r.createdAt)}
              {r.decidedAt ? ` · decided ${formatDateTime(r.decidedAt)}` : ""}
              {!r.isCurrent ? " · superseded" : ""}
            </span>
          </div>
          <Table head={["Member", "Decision", "Comment", "When"]}>
            {r.votes.map((v) => (
              <tr key={v.id}>
                <Td>{v.approver.name}</Td>
                <Td>
                  <Badge color={DECISION[v.decision].color}>{DECISION[v.decision].label}</Badge>
                </Td>
                <Td className="whitespace-pre-wrap">{v.comment ?? ""}</Td>
                <Td className="whitespace-nowrap">{v.decidedAt ? formatDateTime(v.decidedAt) : "—"}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      ))}
    </div>
  );
}

async function LinksTab({
  changeId,
  changeNumber,
  canEdit,
  user,
  problemPrefix,
  releasePrefix,
  changePrefix,
}: {
  changePrefix: string;
  changeId: string;
  changeNumber: number;
  canEdit: boolean;
  user: ScopedUser & { grants: { module: string; action: string }[] };
  problemPrefix: string;
  releasePrefix: string;
}) {
  const rScope = requestWhereFor(user, "view");
  const pScope = problemWhereFor(user, "view");
  const relScope = releaseWhereFor(user, "view");
  const cScope = changeWhereFor(user, "view");
  // Phase 140: a change has one parent or any number of children, never both.
  const [parentLink, childLinks] = await Promise.all([
    db.changeLink.findUnique({ where: { toId: changeId }, select: { fromId: true } }),
    db.changeLink.findMany({ where: { fromId: changeId }, select: { toId: true } }),
  ]);
  const linkedIds = [...(parentLink ? [parentLink.fromId] : []), ...childLinks.map((l) => l.toId)];
  const linkedChanges = cScope && linkedIds.length
    ? await db.change.findMany({
        where: { AND: [cScope, { id: { in: linkedIds } }] },
        include: { status: { select: { name: true, color: true } }, changeType: { select: { name: true } }, priority: { select: { name: true } }, owner: { select: { name: true } } },
        orderBy: { number: "asc" },
      })
    : [];
  const [releases, requests, problems, prefixes] = await Promise.all([
    relScope ? db.releaseChangeLink.findMany({ where: { changeId, release: relScope }, include: { release: { include: { status: { select: { name: true, color: true } } } } } }) : [],
    rScope ? db.changeRequestLink.findMany({ where: { changeId, request: rScope }, include: { request: { include: { status: { select: { name: true, color: true } } } } } }) : [],
    pScope ? db.changeProblemLink.findMany({ where: { changeId, problem: pScope }, include: { problem: true } }) : [],
    getSetting("requests"),
  ]);
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="font-semibold">Requests</h2>
        <Table head={["Request", "Subject", "Relation", "Status", ""]} empty="No requests linked.">
          {requests.map((l) => (
            <tr key={l.requestId}>
              <Td className="whitespace-nowrap">
                <Link href={`/requests/${l.request.number}`} className="text-indigo-700 hover:underline">
                  {formatRef(l.request, prefixes)}
                </Link>
              </Td>
              <Td>{l.request.subject}</Td>
              <Td>{l.relation === "INITIATED" ? "Started this change" : "Caused by this change"}</Td>
              <Td>
                <Badge color={l.request.status.color}>{l.request.status.name}</Badge>
              </Td>
              <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkRequestAction.bind(null, changeId, l.requestId)} label="Unlink" variant="ghost" /> : null}</Td>
            </tr>
          ))}
        </Table>
        {canEdit ? (
          <ActionForm action={linkRequestAction.bind(null, changeId)} submitLabel="Link request" className="flex flex-wrap items-end gap-3">
            <Field label="Request number" name="request">
              <Input name="request" placeholder="INC-12" className="w-40" />
              <FieldError name="request" />
            </Field>
            <Field label="Relation" name="relation">
              <Select
                name="relation"
                options={[
                  { value: "INITIATED", label: "Started this change" },
                  { value: "CAUSED", label: "Caused by this change" },
                ]}
              />
            </Field>
          </ActionForm>
        ) : null}
      </section>
      <section aria-label="Linked changes" className="space-y-3">
        <h2 className="font-semibold">{parentLink ? "Linked parent change" : childLinks.length ? "Linked child changes" : "Linked changes"}</h2>
        <Table head={["Change", "Title", "Change type", "Stage", "Status", "Priority", "Change owner", ""]} empty="No changes linked.">
          {linkedChanges.map((c) => (
            <tr key={c.id}>
              <Td className="whitespace-nowrap">
                <Link href={`/changes/${c.number}`} className="text-indigo-700 hover:underline">
                  {changePrefix}
                  {c.number}
                </Link>
              </Td>
              <Td>{c.title}</Td>
              <Td>{c.changeType?.name ?? "—"}</Td>
              <Td>{CHANGE_STAGE_LABEL[c.stage] ?? c.stage}</Td>
              <Td>
                <Badge color={c.status.color}>{c.status.name}</Badge>
              </Td>
              <Td>{c.priority?.name ?? "—"}</Td>
              <Td>{c.owner?.name ?? "—"}</Td>
              <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkChangeFromChangeAction.bind(null, changeId, c.id)} label="Detach" variant="ghost" /> : null}</Td>
            </tr>
          ))}
        </Table>
        {linkedIds.length > linkedChanges.length ? <p className="text-xs text-slate-500">{linkedIds.length - linkedChanges.length} linked change(s) are outside your access.</p> : null}
        {canEdit && !parentLink && !childLinks.length ? (
          <ActionForm action={linkParentChangeAction.bind(null, changeId)} submitLabel="Attach parent change" className="flex flex-wrap items-end gap-3">
            <Field label="Parent change" name="parent" hint="The change this one is part of.">
              <Input name="parent" placeholder={`${changePrefix}1`} className="w-40" />
              <FieldError name="parent" />
            </Field>
            <Field label="Comments" name="comment" id="parent-comment">
              <Input id="parent-comment" name="comment" className="w-72" />
            </Field>
          </ActionForm>
        ) : null}
        {canEdit && !parentLink ? (
          <ActionForm action={linkChildChangesAction.bind(null, changeId)} submitLabel="Attach child changes" className="flex flex-wrap items-end gap-3">
            <Field label="Child changes" name="children" hint="One or more change numbers, such as CH-4, CH-7.">
              <Input name="children" placeholder={`${changePrefix}2, ${changePrefix}3`} className="w-56" />
              <FieldError name="children" />
            </Field>
            <Field label="Comments" name="comment" id="children-comment">
              <Input id="children-comment" name="comment" className="w-72" />
            </Field>
          </ActionForm>
        ) : null}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Releases</h2>
        {releases.length ? (
          <ul className="space-y-1 text-sm">
            {releases.map((l) => (
              <li key={l.releaseId} className="flex flex-wrap items-center gap-2">
                <Link href={`/releases/${l.release.number}`} className="text-indigo-700 hover:underline">
                  {releasePrefix}
                  {l.release.number} {l.release.title}
                </Link>
                <Badge color={l.release.status.color}>{l.release.status.name}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Not part of a release.</p>
        )}
        {scopeFor(user.grants, "releases", "create") ? (
          <Link href={`/releases/new?fromChange=${changeNumber}`} className="text-sm text-indigo-700 hover:underline">
            Start a release with this change
          </Link>
        ) : null}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Problems</h2>
        <Table head={["Problem", "Title", "Status", ""]} empty="No problems linked.">
          {problems.map((l) => (
            <tr key={l.problemId}>
              <Td className="whitespace-nowrap">
                <Link href={`/problems/${l.problem.number}`} className="text-indigo-700 hover:underline">
                  {problemPrefix}
                  {l.problem.number}
                </Link>
              </Td>
              <Td>{l.problem.title}</Td>
              <Td>
                <Badge color={PROBLEM_STATUS_LABEL[l.problem.status].color}>{PROBLEM_STATUS_LABEL[l.problem.status].label}</Badge>
              </Td>
              <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkProblemAction.bind(null, changeId, l.problemId)} label="Unlink" variant="ghost" /> : null}</Td>
            </tr>
          ))}
        </Table>
        {canEdit ? (
          <ActionForm action={linkProblemAction.bind(null, changeId)} submitLabel="Link problem" className="flex flex-wrap items-end gap-3">
            <Field label="Problem number" name="problem">
              <Input name="problem" placeholder={`${problemPrefix}1`} className="w-40" />
              <FieldError name="problem" />
            </Field>
          </ActionForm>
        ) : null}
      </section>
    </div>
  );
}
