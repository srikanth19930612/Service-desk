import { CheckList } from "@/components/check-list";
import { markMentionsHtml, plainMentions } from "@/lib/requests/mentions";
import { RichText } from "@/components/rich-text";
import { RichTextEditor } from "@/components/rich-text-editor";
import { openInfoQuestions } from "@/lib/requests/need-info";
import { Mail, StickyNote } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { CustomFieldValues } from "@/components/custom-field-inputs";
import { AnswerList } from "@/components/question-fields";
import {
  ActionGroup,
  ActionsMenu,
  BackButton,
  ConversationTimeline,
  CountBox,
  groupItem,
  groupPopover,
  MenuDisclosure,
  MetaChip,
  MetaSep,
  ModuleIcon,
  PropertiesPanel,
  PropRow,
  RecordScreen,
  TimelineEntry,
} from "@/components/screens";
import { CopyButton } from "@/components/screens-client";
import { Badge, Card, cx, Field, Input, Table, Td, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { approverOfWhere, loadPortalProfile, mayEditOwn, peopleInScope, portalStatus, portalVisibleWhere, PUBLIC_COMMENTS, readReason, type ReadReason } from "@/lib/portal";
import { VIEW_SCOPE_SELECT, widerRequests } from "@/lib/portal-view-scope";
import { thanksFor } from "@/lib/portal-words";
import { approvalScopeFor } from "@/lib/delegation";
import { pendingApprovalWhereIn } from "@/lib/my-approvals";
import { myReminders } from "@/lib/reminders";
import { formatCustomValue, parseValues } from "@/lib/requests/custom-fields";
import { formatRef } from "@/lib/requests/ref";
import { FOLLOW_UP_INCLUDE } from "@/lib/requests/follow-up-view";
import { reopensOnReply, replyOutcome } from "@/lib/requests/reopen";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { requesterItemLabel } from "@/lib/requests/category-choices";
import { PORTAL_PROPERTIES, PORTAL_TABS, portalRequestPageOf, portalTabsInView, type PortalPropertyKey, type PortalTabKey } from "@/lib/portal-request-page";
import { customProperty, isCustomProperty } from "@/lib/custom-property";
import type { ReactNode } from "react";
import { recordNumber } from "@/lib/record-number";
import { portalAnswerInfo, portalEditorUpdate, portalCloseOrCancel, portalReply } from "../../actions";
import { PortalAnnouncementsTab, PortalChecklistsTab, PortalEscalationTab, PortalHistoryTab, PortalReminders, PortalTasksTab } from "./portal-tabs";
import { describeRecipients, escalationRecipients } from "@/lib/requests/escalations";
import { FileDrop } from "@/components/file-drop";

/** An approver's decision, in the requester's words. */
const DECISION: Record<"PENDING" | "APPROVED" | "REJECTED", { label: string; color: string }> = {
  PENDING: { label: "Waiting", color: "#d97706" },
  APPROVED: { label: "Approved", color: "#16a34a" },
  REJECTED: { label: "Rejected", color: "#dc2626" },
};

const PROPERTY_LABEL = Object.fromEntries(PORTAL_PROPERTIES) as Record<PortalPropertyKey, string>;
const TAB_LABEL = Object.fromEntries(PORTAL_TABS) as Record<string, string>;

/**
 * Phase 339: the end of You can read this request because … (the editor has its own note). The
 * last four are the person's scope (Phase 357), so the note names what their scope goes by.
 */
const READ_REASON: Record<Exclude<ReadReason, "editor">, string> = {
  approver: "you are asked to approve it",
  shared: "it was shared with you",
  reportee: "it was raised by someone who reports to you",
  department: "it was raised in your department",
  department_site: "it was raised in your department at your site",
  site: "it was raised at your site",
  customer: "it was raised for your company",
};

const COMMENT_LABEL: Record<"REPLY" | "REQUESTER_MESSAGE" | "NOTE", string> = { REPLY: "Reply", REQUESTER_MESSAGE: "Message", NOTE: "Note" };

/** File chips under a message, as on the console's conversation. */
function Files({ files, className }: { files: { id: string; fileName: string }[]; className?: string }) {
  return (
    <ul className={cx("flex flex-wrap gap-2 text-xs", className)}>
      {files.map((a) => (
        <li key={a.id}>
          <a href={`/attachments/${a.id}`} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-indigo-700 hover:underline">
            {a.fileName}
          </a>
        </li>
      ))}
    </ul>
  );
}

export default async function PortalRequestPage({ params, searchParams }: PageProps<"/portal/requests/[number]">) {
  const user = await requireUser();
  const number = recordNumber((await params).number);
  const sp = await searchParams;
  const created = sp.created === "1";
  // Phase 439: a reply written on another request landed here.
  const added = sp.added === "1";
  if (!number) notFound();
  const request = await db.request.findFirst({
    where: { AND: [await portalVisibleWhere(user.id), { number }] },
    include: {
      status: true,
      requester: { select: { name: true, email: true, phone: true, mobile: true, jobTitle: true, reportingToId: true, department: { select: { name: true } } } },
      shares: { select: { userId: true } },
      editor: { select: { name: true } },
      escalationRaisedBy: { select: { name: true } },
      technician: { select: { name: true } },
      template: { select: { name: true } },
      ...FOLLOW_UP_INCLUDE,
      // Names only, for the properties the requester layout may show.
      priority: { select: { name: true } },
      group: { select: { name: true } },
      site: { select: { name: true } },
      category: { select: { name: true } },
      subCategory: { select: { name: true } },
      item: { select: { name: true } },
      impact: { select: { name: true } },
      urgency: { select: { name: true } },
      level: { select: { name: true } },
      mode: { select: { name: true } },
      sla: { select: { name: true } },
      department: { select: { name: true } },
      createdBy: { select: { name: true } },
      // Not the RCA report (Phase 450), which is the desk's own.
      attachments: { where: { commentId: null, slot: null } },
      comments: {
        where: PUBLIC_COMMENTS,
        orderBy: { createdAt: "asc" },
        include: { author: { select: { name: true } }, attachments: true },
      },
      approvalStages: { orderBy: { stage: "asc" }, include: { approvals: { include: { approver: { select: { name: true } } } } } },
    },
  });
  if (!request) notFound();
  const [settings, portal, shownFields, profile, pageSetting] = await Promise.all([
    getSetting("requests"),
    getSetting("portal"),
    // Requesters only see the additional fields shown in the portal.
    db.customField.findMany({ where: { showInPortal: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    loadPortalProfile(user.id),
    getSetting("portalRequestPage"),
  ]);
  const pageLayout = portalRequestPageOf(pageSetting.layout);
  const ref = formatRef(request, settings);
  const completed = request.status.statusType === "COMPLETED";
  // A colleague's request (of the person's department or site, as their scope goes) is read-only:
  // replying, closing and cancelling stay with the person it is for and whoever raised it (the
  // server actions check the same).
  const mine = request.requesterId === user.id || request.createdById === user.id;
  // Phase 500: contact details stay with the request's own people (as the Requester details card has
  // it): an additional field that holds personal details, such as the mobile number, is left out for a colleague.
  const portalFields = mine ? shownFields : shownFields.filter((d) => !d.holdsPii);
  const canEditOwn = mine && !completed && mayEditOwn(portal.editOwn, request.kind);
  // Once they have asked to cancel, the request waits for the technician's answer.
  const canCancel = mine && !completed && portal.allowCancel && !request.cancelRequestedAt;
  // The same rule the reply follows, so the page can say whether a reply reopens the request.
  // Phase 439: a closed request that goes on in a newer one is not reopened: replies go to that one.
  // Either is named only to someone who may open it.
  const opens = (r: { requesterId: string; createdById: string | null }) => r.requesterId === user.id || r.createdById === user.id;
  const follows = request.followUpOf && !request.followUpOf.isDeleted && opens(request.followUpOf) ? request.followUpOf : null;
  const next = request.followUps.at(-1) ?? null;
  const movedOn = completed && (next !== null || request.mergedIntoId !== null);
  const reopenable = mine && !movedOn && reopensOnReply(request, settings);
  const raisesNew = mine && completed && !movedOn && replyOutcome(request, settings, { by: "REQUESTER", byEmail: false }).action === "NEW_REQUEST";
  // Until when a reply still reopens it, where that ends.
  const reopenUntil = reopenable && settings.reopenMode === "WITHIN_DAYS" && request.status.systemKey !== "resolved" ? new Date((request.closedAt ?? request.resolvedAt ?? request.updatedAt).getTime() + settings.reopenWithinHours * 3_600_000) : null;
  // Phase 339: an approver opened it from their Approvals page (theirs, or one they cover); they see
  // the approval progress too, and while it waits on them, a way back to decide.
  const [iApprove, waitsOnMe, viewer] = await Promise.all([
    approverOfWhere(user.id).then((where) => db.request.count({ where: { AND: [{ id: request.id }, where] } })).then((n) => n > 0),
    approvalScopeFor(db, user.id).then((scope) => db.approval.count({ where: { AND: [pendingApprovalWhereIn(scope), { stage: { requestId: request.id } }] } })).then((n) => n > 0),
    db.user.findUnique({ where: { id: user.id }, select: { seesReporteeRequests: true, ...VIEW_SCOPE_SELECT } }),
  ]);
  // A manager's note names their report only while they may see their reports' requests.
  const reason = mine
    ? null
    : readReason(
        { editorId: request.editorId, approver: iApprove, sharedWith: request.shares.map((s) => s.userId), reporteeOf: viewer?.seesReporteeRequests ? request.requester.reportingToId : null },
        user.id,
        // The scope that let them in, for the note's wording (the same reading portalVisibleWhere made).
        (viewer ? widerRequests(viewer, portal.showDepartmentRequests)?.scope : undefined) ?? "department",
      );
  const showApprovalsTab = ((mine && portal.showApprovals) || iApprove) && request.approvalStages.length > 0;
  // The request editor fills in details once, while the request waits for them.
  const editorWaiting = Boolean(request.editorWaitingSince) && !completed;
  const iAmEditor = editorWaiting && request.editorId === user.id;
  const showReminders = mine && portal.requesterReminders;
  // Phase 399: the requester escalates their own open request, one open escalation at a time (the
  // server action checks the same). A resolved request waits for their confirmation instead.
  const escalationOpen = Boolean(request.escalationRaisedAt) && !completed;
  const escalatable = !completed && !request.archivedAt && !request.mergedIntoId && request.status.systemKey !== "resolved";
  const canEscalate = mine && portal.allowEscalate && !escalationOpen && escalatable;
  const escalatedBefore = mine && (await db.auditLog.count({ where: { entityType: "Request", entityId: request.id, action: "request.escalated" } })) > 0;
  const showEscalationTab = mine && (portal.allowEscalate || escalatedBefore || escalationOpen);
  // The layout's tabs that apply here: Approvals, Escalation and Reminders only where requesters have them.
  const tabsInView = portalTabsInView(pageLayout, (k) => (k !== "approvals" || showApprovalsTab) && (k !== "reminders" || showReminders) && (k !== "escalation" || showEscalationTab));
  const tab = [...tabsInView.shown, ...tabsInView.more].find((k) => k !== "conversations" && k === sp.tab) ?? "conversations";
  const tabLink = (k: PortalTabKey) => ({ key: k, label: TAB_LABEL[k], href: k === "conversations" ? `/portal/requests/${request.number}` : `/portal/requests/${request.number}?tab=${k}` });
  const confirmFix = mine && request.status.systemKey === "resolved" && portal.allowClose;
  const showResolution = !confirmFix && completed && Boolean(request.resolution);
  const recipientScope = mine && portal.allowRecipients ? peopleInScope(profile, portal.recipientScope) : null;
  const [recipients, reminders, questions] = await Promise.all([
    recipientScope ? db.user.findMany({ where: recipientScope, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 300 }) : [],
    showReminders ? myReminders(user.id, { requestId: request.id, take: 20 }) : [],
    // Need more info: questions from approvers that only the requester answers.
    request.requesterId === user.id ? openInfoQuestions(request.id) : [],
  ]);
  const values = parseValues(request.customFields);
  const hasAnswers = Array.isArray(request.answers) && request.answers.length > 0;
  const hasFields = portalFields.some((d) => values[d.key] !== undefined);
  const footerBlock = "mt-3 border-t border-sd-border pt-3";
  /** A property's value for the panel; undefined where it does not apply (the row is left out). */
  const when = (d: Date | null) => (d ? formatDateTime(d) : null);
  const property = (k: PortalPropertyKey): ReactNode | undefined => {
    switch (k) {
      case "requestId":
        return (
          <span className="inline-flex items-center gap-1">
            {ref}
            <CopyButton text={ref} label="Copy the request ID" />
          </span>
        );
      case "status":
        return (
          <Badge shape="flag" color={request.status.color}>
            {portalStatus(request.status)}
          </Badge>
        );
      case "kind":
        return request.kind === "INCIDENT" ? "Incident" : "Service request";
      case "technician":
        return request.technician?.name ?? null;
      // Shown where it applies: a request raised for someone else, approvals the requester may see.
      case "requester":
        return mine ? undefined : request.requester.name;
      case "approvalStatus":
        return mine && portal.showApprovals && request.approvalStatus !== "NOT_CONFIGURED" ? DECISION[request.approvalStatus].label : undefined;
      case "createdAt":
        return formatDateTime(request.createdAt);
      case "lastActivityAt":
        return formatDateTime(request.lastActivityAt);
      case "attachments":
        // Phase 509: with the files of its messages, which the page shows too.
        return <CountBox>{request.attachments.length + request.comments.reduce((n, c) => n + c.attachments.length, 0)}</CountBox>;
      case "dueBy":
        return when(request.resolutionDueAt);
      case "responseDueBy":
        return when(request.responseDueAt);
      case "respondedAt":
        return when(request.firstRespondedAt);
      case "resolvedAt":
        return when(request.resolvedAt);
      case "closedAt":
        return when(request.closedAt);
      default:
        return request[k]?.name ?? null;
    }
  };

  // The requester layout's properties, as rows (the side panel and the Details tab).
  const propertyRows = pageLayout.properties.map((k) => {
    if (isCustomProperty(k)) {
      // Only an active additional field shown in the portal.
      const def = portalFields.find((d) => d.isActive && customProperty(d.key) === k);
      return def ? (
        <PropRow key={k} label={def.label}>
          {formatCustomValue(def, values[def.key]) || null}
        </PropRow>
      ) : null;
    }
    const row = property(k);
    return row === undefined ? null : (
      <PropRow key={k} label={k === "item" ? requesterItemLabel(request.kind) : PROPERTY_LABEL[k]}>
        {row}
      </PropRow>
    );
  });

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/portal/requests" label="my requests" />
          {/* Only the requester's own actions; read-only views get no group at all. */}
          {canEditOwn || canCancel || reopenable || canEscalate ? (
            <ActionGroup>
              {canEscalate ? (
                <Link href={`/portal/requests/${request.number}?tab=escalation#escalate`} className={groupItem}>
                  Escalate
                </Link>
              ) : null}
              {canEditOwn ? (
                <Link href={`/portal/requests/${request.number}/edit`} className={groupItem}>
                  Edit
                </Link>
              ) : null}
              {canCancel ? (
                <details name="record-actions" className="relative">
                  <summary className={groupItem}>{portal.cancelMode === "request" ? "Ask to cancel" : "Cancel"}</summary>
                  <div className={groupPopover}>
                    <ActionForm
                      action={portalCloseOrCancel.bind(null, request.id, "cancel")}
                      submitLabel={portal.cancelMode === "request" ? "Ask to cancel" : "Cancel request"}
                      className="space-y-3"
                    >
                      <Field label="Reason (optional)" name="note" id="cancel-note">
                        <Textarea id="cancel-note" name="note" rows={2} />
                      </Field>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
              {reopenable ? (
                <details name="record-actions" className="relative">
                  <summary className={groupItem}>Reopen</summary>
                  <div className={groupPopover}>
                    <ActionForm action={portalReply.bind(null, request.id)} submitLabel="Reopen request" className="space-y-3">
                      <Field label="What is still wrong?" name="body" id="reopen-body">
                        <Textarea id="reopen-body" name="body" rows={3} required />
                        <FieldError name="body" />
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
        showReminders ? (
          <ActionsMenu>
            <MenuDisclosure item="reminder" label={`Set a reminder${reminders.length ? ` · ${reminders.length}` : ""}`}>
              <PortalReminders requestId={request.id} reminders={reminders} idPrefix="portal" />
            </MenuDisclosure>
          </ActionsMenu>
        ) : null
      }
      icon={<ModuleIcon module={request.kind === "INCIDENT" ? "incident" : "service"} size="lg" />}
      reference={ref}
      title={request.subject}
      badges={
        <>
          {request.approvalStatus === "PENDING" && !completed ? <span className="rounded bg-amber-100 px-2 py-0.5 text-[0.8rem] text-amber-800">Waiting for approval</span> : null}
          {request.cancelRequestedAt && !completed ? (
            <span className="rounded bg-red-50 px-2 py-0.5 text-[0.8rem] text-red-800">You asked to cancel it on {formatDateTime(request.cancelRequestedAt)}</span>
          ) : null}
          {/* Only on the requester's own view: the Escalation tab it links to is theirs alone. */}
          {/* A technician's escalation (Phase 400) is internal: no badge. */}
          {mine && escalationOpen && request.escalationRaisedAt && !request.escalationByTechnician ? (
            <Link
              href={`/portal/requests/${request.number}?tab=escalation`}
              data-escalation-badge
              className="rounded bg-amber-100 px-2 py-0.5 text-[0.8rem] text-amber-900 hover:underline"
            >
              Escalated by {request.escalationRaisedById === user.id ? "you" : (request.escalationRaisedBy?.name ?? "the requester")} on {formatDateTime(request.escalationRaisedAt)}
            </Link>
          ) : null}
        </>
      }
      meta={
        <>
          <MetaChip>{request.template?.name ?? (request.kind === "INCIDENT" ? "Incident" : "Service request")}</MetaChip>
          <MetaSep />
          <span>Raised on {formatDateTime(request.createdAt)}</span>
          {request.technician ? (
            <>
              <MetaSep />
              <span>Handled by {request.technician.name}</span>
            </>
          ) : null}
        </>
      }
      band={
        created || added || follows || (next && opens(next)) || !mine || waitsOnMe || confirmFix || showResolution || questions.length || editorWaiting ? (
          <div className="space-y-2">
            {iAmEditor ? (
              <div data-editor-update className="space-y-2 rounded bg-amber-50 px-4 py-3 text-[0.8667rem] text-amber-900">
                <p className="font-semibold">{request.requester.name} named you to fill in the details of this request. It waits for your update.</p>
                <ActionForm action={portalEditorUpdate.bind(null, request.id)} submitLabel="Update request" className="space-y-2">
                  <Field label="Subject" name="subject" id="editor-subject">
                    <Input id="editor-subject" name="subject" defaultValue={request.subject} maxLength={250} />
                    <FieldError name="subject" />
                  </Field>
                  <Field label="Details" name="description" id="editor-description">
                    <Textarea id="editor-description" name="description" rows={5} defaultValue={request.description ?? ""} />
                  </Field>
                </ActionForm>
              </div>
            ) : editorWaiting ? (
              <p className="rounded bg-amber-50 px-3 py-2 text-[0.8667rem] text-amber-800">Waiting for {request.editor?.name ?? "the editor"} to fill in the details.</p>
            ) : null}
            {questions.map((q) => (
              <div key={q.id} data-need-info className="space-y-2 rounded bg-amber-50 px-4 py-3 text-[0.8667rem] text-amber-900">
                <p>
                  <span className="font-semibold">{q.infoRequestedBy?.name ?? q.approver.name} needs more information before approving:</span>{" "}
                  <span className="whitespace-pre-wrap">{q.infoQuestion}</span>
                </p>
                <ActionForm action={portalAnswerInfo.bind(null, request.id, q.id)} submitLabel="Send answer" className="space-y-2">
                  <Field label="Your answer" name="answer" id={`answer-${q.id}`}>
                    <Textarea id={`answer-${q.id}`} name="answer" rows={3} />
                    <FieldError name="answer" />
                  </Field>
                </ActionForm>
              </div>
            ))}
            {created ? (
              <p role="status" className="rounded bg-green-50 px-3 py-2 text-[0.8667rem] text-green-800">
                {follows ? <>Thanks. The earlier request is closed, so your reply is now a new request, {ref}.</> : thanksFor(portal, ref)}
              </p>
            ) : added ? (
              <p role="status" className="rounded bg-green-50 px-3 py-2 text-[0.8667rem] text-green-800">
                Thanks. Your message was added here: this request carries on the one you wrote on.
              </p>
            ) : null}
            {follows ? (
              <p data-follow-up="of" className="text-[0.8667rem] text-sd-muted">
                This request follows{" "}
                <Link href={`/portal/requests/${follows.number}`} className="text-indigo-700 hover:underline">
                  {formatRef(follows, settings)}
                </Link>
                , which was closed.
              </p>
            ) : null}
            {next && opens(next) ? (
              <p data-follow-up="next" className="text-[0.8667rem] text-sd-muted">
                This request goes on in{" "}
                <Link href={`/portal/requests/${next.number}`} className="text-indigo-700 hover:underline">
                  {formatRef(next, settings)}
                </Link>
                .
              </p>
            ) : null}
            {reason === "editor" ? (
              iAmEditor ? null : <p className="text-[0.8rem] text-sd-muted">You can read this request because you were named to fill in its details.</p>
            ) : reason ? (
              <p className="text-[0.8rem] text-sd-muted">You can read this request because {READ_REASON[reason]}.</p>
            ) : null}
            {waitsOnMe ? (
              <p data-approval-waiting className="rounded bg-amber-50 px-3 py-2 text-[0.8667rem] text-amber-900">
                This request is waiting for your approval.{" "}
                <Link href="/approvals" className="font-semibold underline">
                  Decide on your Approvals page
                </Link>
                .
              </p>
            ) : null}
            {confirmFix ? (
              // The StatusBand's shape in green: the requester confirms the fix here.
              <div className="flex min-h-[4rem] rounded bg-green-50">
                <div className="w-[7.3333rem] shrink-0 rounded-l bg-green-100 px-4 py-3">
                  <div className="text-[0.8rem] text-green-800">Status</div>
                  <div className="mt-1 text-[0.8667rem] font-semibold text-green-800">Resolved</div>
                </div>
                <div className="min-w-0 flex-1 space-y-2 px-4 py-3">
                  <p className="text-[0.8667rem] font-semibold text-sd-text">We think this is fixed.</p>
                  {request.resolution ? <RichText html={request.resolutionHtml} text={request.resolution} className="text-[0.8667rem] text-sd-text" /> : null}
                  <div className="flex flex-wrap items-center gap-3">
                    <ActionForm action={portalCloseOrCancel.bind(null, request.id, "close")} submitLabel="Yes, it is fixed" className="flex flex-col gap-2">
                      <span className="sr-only">Confirm the fix</span>
                    </ActionForm>
                    <p className="text-[0.8667rem] text-sd-muted">
                      {reopenable ? "Still a problem? Reply and we will reopen it." : raisesNew ? "Still a problem? Reply and we will raise a new request." : "Still a problem? Raise a new request."}
                    </p>
                  </div>
                </div>
              </div>
            ) : showResolution ? (
              <div className="rounded bg-sd-panel px-4 py-3">
                <div className="text-[0.8rem] text-sd-muted">Resolution</div>
                <RichText html={request.resolutionHtml} text={request.resolution} className="mt-1 text-[0.8667rem] text-sd-text" />
              </div>
            ) : null}
          </div>
        ) : null
      }
      tabs={tabsInView.shown.length + tabsInView.more.length > 1 ? tabsInView.shown.map(tabLink) : undefined}
      moreTabs={tabsInView.more.length && tabsInView.shown.length + tabsInView.more.length > 1 ? tabsInView.more.map(tabLink) : undefined}
      current={tab}
      aside={
        // Only what the requester layout (Setup) shows; never tasks, worklogs, costs or problems.
        <div className="space-y-3">
          {pageLayout.cards.map((card) =>
            card === "properties" ? (
              pageLayout.properties.length ? (
                <PropertiesPanel key={card}>{propertyRows}</PropertiesPanel>
              ) : null
            ) : pageLayout.requesterCard ? (
              <PropertiesPanel key={card} title="Requester details">
                <PropRow label="Name">{request.requester.name}</PropRow>
                <PropRow label="Department">{request.requester.department?.name}</PropRow>
                {/* Contact details only on the requester's own requests, not a colleague's. */}
                {mine ? (
                  <>
                    <PropRow label="Email">{request.requester.email}</PropRow>
                    <PropRow label="Phone">{request.requester.phone ?? request.requester.mobile}</PropRow>
                    <PropRow label="Job title">{request.requester.jobTitle}</PropRow>
                  </>
                ) : null}
              </PropertiesPanel>
            ) : null,
          )}
        </div>
      }
    >
      {tab === "details" ? (
        // The Details tab's blocks, in the requester layout's order.
        <div className="space-y-4">
          {pageLayout.details.map((b) =>
            b === "properties" ? (
              <section key={b} className="space-y-2">
                <h2 className="text-[1.0667rem] font-semibold text-sd-title">Request properties</h2>
                <div className="grid gap-x-8 sm:grid-cols-2">{propertyRows}</div>
              </section>
            ) : b === "description" ? (
              <section key={b} className="space-y-2">
                <h2 className="text-[1.0667rem] font-semibold text-sd-title">Description</h2>
                {/* Only the sanitized formatting is rendered as HTML (src/components/rich-text.tsx). */}
                {request.description ? (
                  <RichText html={request.descriptionHtml} text={request.description} className="text-[0.8667rem]" />
                ) : (
                  <p className="text-[0.8667rem] text-slate-400">No description.</p>
                )}
              </section>
            ) : b === "resources" ? (
              hasAnswers ? (
                <section key={b} className="space-y-2">
                  <h2 className="text-[1.0667rem] font-semibold text-sd-title">Resource details</h2>
                  <AnswerList answers={request.answers} />
                </section>
              ) : null
            ) : hasFields ? (
              <section key={b} className="space-y-2">
                <h2 className="text-[1.0667rem] font-semibold text-sd-title">Additional fields</h2>
                <CustomFieldValues defs={portalFields} values={values} />
              </section>
            ) : null,
          )}
        </div>
      ) : tab === "tasks" ? (
        <PortalTasksTab requestId={request.id} />
      ) : tab === "checklists" ? (
        <PortalChecklistsTab requestId={request.id} />
      ) : tab === "reminders" ? (
        <section className="max-w-xl space-y-2">
          <h2 className="text-[1.0667rem] font-semibold text-sd-title">Reminders</h2>
          <PortalReminders requestId={request.id} reminders={reminders} idPrefix="tab" />
        </section>
      ) : tab === "announcements" ? (
        <PortalAnnouncementsTab requestId={request.id} reader={user} />
      ) : tab === "escalation" ? (
        <PortalEscalationTab
          requestId={request.id}
          viewerId={user.id}
          canEscalate={canEscalate}
          goesTo={canEscalate ? describeRecipients(await escalationRecipients(db, request, portal)) || "the service desk" : null}
          blocked={
            escalationOpen
              ? request.escalationByTechnician
                ? "The service desk has already escalated this request."
                : null
              : !portal.allowEscalate
                ? "Escalating requests is turned off."
                : completed || request.status.systemKey === "resolved"
                  ? "Only open requests can be escalated."
                  : !escalatable
                    ? "This request cannot be escalated."
                    : null
          }
        />
      ) : tab === "history" ? (
        <PortalHistoryTab requestId={request.id} viewerId={user.id} properties={pageLayout.properties} showApprovals={showApprovalsTab} />
      ) : tab === "resolution" ? (
        <section className="space-y-2">
          <h2 className="text-[1.0667rem] font-semibold text-sd-title">Resolution</h2>
          {/* Shown once the request is resolved; until then it may be a technician's draft. */}
          {(completed || request.status.systemKey === "resolved") && request.resolution ? (
            <RichText html={request.resolutionHtml} text={request.resolution} className="text-[0.8667rem]" />
          ) : (
            <p className="text-[0.8667rem] text-sd-muted">No resolution yet.</p>
          )}
        </section>
      ) : tab === "approvals" ? (
        <Table head={["Stage", "Approver", "Status"]} empty="No approvers yet.">
          {request.approvalStages.flatMap((s) =>
            s.approvals.map((a) => (
              <tr key={a.id}>
                <Td>
                  Stage {s.stage} ({s.status === "PENDING" ? (completed ? "not waiting" : s.isActive ? "waiting" : "not started") : s.status.toLowerCase()})
                </Td>
                <Td>{a.approver.name}</Td>
                <Td>
                  <Badge color={DECISION[a.status].color}>{DECISION[a.status].label}</Badge>
                </Td>
              </tr>
            )),
          )}
        </Table>
      ) : (
        <>
          <h2 className="text-[1.0667rem] font-semibold text-sd-title">Conversations</h2>
          {mine && (request.status.systemKey !== "canceled" || reopenable) ? (
            <Card id="composer" className="p-4">
              <ActionForm action={portalReply.bind(null, request.id)} submitLabel="Send message" className="space-y-3">
                <Field
                  label={
                    !completed
                      ? "Add a message"
                      : reopenable
                        ? "Reply (this reopens the request)"
                        : raisesNew
                          ? "Reply (this request stays closed; your reply raises a new one linked to it)"
                          : next && opens(next)
                            ? `Reply (it goes to ${formatRef(next, settings)})`
                            : "Reply (the request stays closed; raise a new request if the problem is back)"
                  }
                  hint={reopenUntil ? `Until ${formatDateTime(reopenUntil)}. A later reply raises a new request.` : undefined}
                  name="body"
                >
                  <RichTextEditor name="body" rows={4} pictures />
                  <FieldError name="body" />
                </Field>
                <Field label="Attachments" name="files">
                  <FileDrop id="files" />
                  <FieldError name="files" />
                </Field>
                {recipients.length ? (
                  <Field label="Also keep informed" name="recipients" id="portal-recipients" hint="They get the updates on this request by email.">
                    <CheckList id="portal-recipients" name="recipients" label="Also keep informed" options={recipients.filter((p) => !request.emailsToNotify.includes(p.email)).map((p) => ({ value: p.id, label: p.name }))} />
                    <FieldError name="recipients" />
                  </Field>
                ) : null}
              </ActionForm>
            </Card>
          ) : null}
          <ConversationTimeline>
            <TimelineEntry
              icon={<Mail className="h-3.5 w-3.5" aria-hidden />}
              label="Description"
              // The requester reads this page: their own words sit on the right.
              mine
              header={
                <>
                  <span className="font-medium text-indigo-600">{request.requesterId === user.id ? "You" : request.requester.name}</span>
                  <span>-</span>
                  <span>{formatDateTime(request.createdAt)}</span>
                </>
              }
              footer={
                hasAnswers || hasFields || request.attachments.length ? (
                  <>
                    {hasAnswers ? (
                      <div className={footerBlock}>
                        <AnswerList answers={request.answers} />
                      </div>
                    ) : null}
                    {hasFields ? (
                      <div className={footerBlock}>
                        <CustomFieldValues defs={portalFields} values={values} />
                      </div>
                    ) : null}
                    {request.attachments.length ? (
                      <div className={footerBlock}>
                        <Files files={request.attachments} />
                      </div>
                    ) : null}
                  </>
                ) : null
              }
            >
              {/* Only the sanitized formatting is rendered as HTML (src/components/rich-text.tsx). */}
              {request.description ? <RichText html={request.descriptionHtml} text={request.description} /> : <span className="text-slate-400">No description.</span>}
            </TimelineEntry>
            {request.comments.map((c) => (
              <TimelineEntry
                key={c.id}
                icon={c.kind === "NOTE" ? <StickyNote className="h-3.5 w-3.5" aria-hidden /> : <Mail className="h-3.5 w-3.5" aria-hidden />}
                label={COMMENT_LABEL[c.kind]}
                note={c.kind === "NOTE"}
                mine={c.kind === "REQUESTER_MESSAGE"}
                header={
                  <>
                    <span className="font-medium text-indigo-600">{c.authorId === user.id ? "You" : (c.author?.name ?? "Service desk")}</span>
                    <span>-</span>
                    <span>{formatDateTime(c.createdAt)}</span>
                  </>
                }
                footer={c.attachments.length ? <Files files={c.attachments} className="mt-2" /> : null}
              >
                {c.bodyHtml ? <RichText html={c.bodyHtml} pictures decorate={(h) => markMentionsHtml(h, new Set())} /> : plainMentions(c.body)}
              </TimelineEntry>
            ))}
          </ConversationTimeline>
        </>
      )}
    </RecordScreen>
  );
}
