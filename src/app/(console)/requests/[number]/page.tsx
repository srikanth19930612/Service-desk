import { RecordAnnouncements } from "@/components/record-announcements";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { RecordReminders } from "@/components/reminders";
import { ProjectLinks } from "@/components/project-links";
import { trackView } from "@/lib/recent";
import { ReplyAll, StickyNote } from "lucide-react";
import Link from "next/link";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";
import { offersPickUp } from "@/lib/requests/pick-up";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError, OverwriteBox } from "@/components/action-form";
import { ActionGroup, BackButton, groupItem, groupPopover, MetaChip, MetaField, MetaSep, ModuleIcon, PrevNext, RecordScreen, type RecordTab } from "@/components/screens";
import { TrackChanges } from "@/components/screens-client";
import { Badge, Card, cx, Field, Select, Textarea } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { neighbourNumbers } from "@/lib/neighbours";
import { onlineUserIds } from "@/lib/presence";
import { limitStatusChoices } from "@/lib/requests/life-cycle";
import { loadRequestOptions } from "@/lib/requests/options";
import { isOverdueNow, markSeenByTechnician } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { filledTemplates } from "@/lib/requests/response-templates";
import { rcaMissing } from "@/lib/requests/rca";
import { BOUNCE_TEXT } from "@/lib/mail/bounce";
import { undeliverable } from "@/lib/mail/undelivered";
import { getSetting } from "@/lib/settings";
import { formatDateTime, formatDuration } from "@/lib/time";
import { timerMinutesNow } from "@/lib/requests/service-extras";
import { assetWhereFor } from "@/lib/assets/scope";
import { timerActionOf } from "@/lib/requests/request-timer";
import { conversationOrderFor } from "@/lib/requests/conversation-order-store";
import { elapsedText, workingOf, workingText } from "@/lib/requests/worklog-timer";
import { acceptCancelFlagAction, autoStartTimerAction, cancelStatusScheduleAction, changeEditorAction, escalateAction, handleEscalationAction, passEscalationAction, pickUp, quickUpdate, rejectCancelFlagAction, unarchive } from "./actions";
import { describeRecipients, ESCALATION_REASON_MAX, isEscalationRecipient, managerAbove, technicianEscalationRecipients } from "@/lib/requests/escalations";
import { CheckList } from "@/components/check-list";
import { AutoStartTimer } from "./auto-start-timer";
import { requestMark } from "@/lib/requests/live";
import { LiveRequests } from "@/components/live-requests";
import { ApprovalsTab } from "./tabs/approvals";
import { parseItems } from "@/lib/requests/checklists";
import { MoreActions } from "./more-actions";
import { myReminders } from "@/lib/reminders";
import { ChecklistsTab } from "./tabs/checklists";
import { ConversationsTab } from "./tabs/conversations";
import { DetailsTab } from "./tabs/details";
import { HistoryTab } from "./tabs/history";
import { parseHistoryFilter } from "@/lib/requests/history-view";
import { StatusTimeTab } from "./tabs/status-time";
import { TasksTab } from "./tabs/tasks";
import { WorklogsTab } from "./tabs/worklogs";
import { RequestAssetsPanel } from "@/components/ci-links";
import { ChangesCard, ProblemCard } from "./problem-card";
import { SidePanel } from "./side-panel";
import { REQUEST_DETAIL_INCLUDE } from "./detail-data";
import { contractWhereFor } from "@/lib/contracts/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { isDecidable } from "@/lib/my-approvals";
import { AcknowledgeBox } from "@/components/acknowledge-box";
import { FcrBox, suggestedFcr } from "@/components/status-scheduler-fields";
import { recordNumber } from "@/lib/record-number";
import { REQUEST_TABS, splitTabs, type RequestTabKey } from "@/lib/request-layout";
import { requestLayoutOf } from "@/lib/request-layout-store";
import { isCustomProperty } from "@/lib/custom-property";

// The tabs, the Details tab's blocks and the side panel follow the request details page layout
// (Setup > Request details page, or the technician's own): by default the reference's order,
// every tab in view.
const TAB_LABEL = Object.fromEntries(REQUEST_TABS) as Record<RequestTabKey, string>;

export default async function RequestDetailPage({ params, searchParams }: PageProps<"/requests/[number]">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const sp = await searchParams;
  const askedTab = typeof sp.tab === "string" ? sp.tab : null;
  const solutionQuery = typeof sp.sq === "string" ? sp.sq : "";
  // ?compose= opens the reply or note composer on the conversation; ?hide= filters it.
  const compose = sp.compose === "reply" || sp.compose === "note" ? sp.compose : null;
  const hide = (Array.isArray(sp.hide) ? sp.hide : sp.hide ? [sp.hide] : []).filter((h) => h === "emails" || h === "notes");
  // Phase 239: ?show= adds the kinds left out at first (Auto notifications).
  const show = (Array.isArray(sp.show) ? sp.show : sp.show ? [sp.show] : []).filter((s) => s === "auto");
  const scope = requestWhereFor(user, "view");
  if (!scope || !Number.isInteger(number)) notFound();
  const found = await db.request.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } });
  if (!found) notFound();
  // Phase 303/304: the panel, Close, Cancel and Assign post when the page was drawn, so a change they
  // would make to a field someone else changed since is refused until the person saves anyway; Phase
  // 397: the Resolution form too. Read before the request (as on the edit pages): a change saved while
  // the page is being drawn then counts as not seen, whether or not it is in what the page shows.
  const seen = await seenMark("Request", found.id);
  // Phase 402: what the page stands on, read before the request as well; it redraws on a change.
  const liveMark = await requestMark(user, found.id);
  const request = await db.request.findFirst({ where: { AND: [scope, { id: found.id }] }, include: REQUEST_DETAIL_INCLUDE });
  if (!request) notFound();
  await trackView(user.id, "Request", request.id);
  // The assigned technician has now seen it (the list stops showing it in bold).
  if (request.technicianId === user.id) await markSeenByTechnician(request.id);

  const [settings, allOptions, reminders, shares, counts, previous, neighbours, online] = await Promise.all([
    getSetting("requests"),
    loadRequestOptions(),
    myReminders(user.id, { requestId: request.id, take: 20 }),
    db.requestShare.findMany({ where: { requestId: request.id }, orderBy: { createdAt: "asc" }, include: { user: { select: { name: true, userType: true } } } }),
    Promise.all([
      db.requestComment.count({ where: { requestId: request.id } }),
      db.requestTask.count({ where: { requestId: request.id } }),
      db.worklog.aggregate({ where: { requestId: request.id }, _sum: { minutes: true } }),
    ]),
    // The requester's other requests this person may see, newest first.
    db.request.findMany({
      where: { AND: [scope, { requesterId: request.requesterId, id: { not: request.id } }] },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, number: true, kind: true, subject: true, createdAt: true, status: { select: { name: true } } },
    }),
    // The previous and next arrows walk the working list (no trash, no archive).
    neighbourNumbers(db.request.findFirst, { AND: [scope, { isDeleted: false, archivedAt: null }] }, request.number),
    onlineUserIds(request.technicianId ? [request.technicianId] : []),
  ]);
  // The status pickers offer only the moves the template's life cycle allows this person.
  const options = { ...allOptions, status: await limitStatusChoices(db, allOptions.status, request, user.id) };
  // Phase 236: the requester's assets this person may see (the side panel's Assets owned).
  const assetScope = assetWhereFor(user, "view");
  const ownedAssets = assetScope
    ? await db.asset.findMany({ where: { AND: [assetScope, { userId: request.requesterId }] }, orderBy: { name: "asc" }, take: 20, select: { id: true, name: true } })
    : null;
  // Prefixes of the records the side panel links to, and the links this person may see
  // (records in the trash or outside their release / contract scope stay hidden).
  const releaseScope = releaseWhereFor(user, "view");
  const contractScope = contractWhereFor(user, "view");
  const purchaseScope = purchaseWhereFor(user, "view");
  const [itsm, ops, releaseLinks, contractLinks, closureRules, purchaseLinks] = await Promise.all([
    getSetting("itsm"),
    getSetting("operations"),
    releaseScope
      ? db.requestRelease.findMany({
          where: { requestId: request.id, release: releaseScope },
          select: { releaseId: true, kind: true, release: { select: { number: true, title: true, status: { select: { name: true } } } } },
          orderBy: { createdAt: "asc" },
        })
      : null,
    contractScope
      ? db.requestContract.findMany({
          where: { requestId: request.id, contract: contractScope },
          select: { contractId: true, contract: { select: { number: true, name: true, endDate: true } } },
          orderBy: { createdAt: "asc" },
        })
      : null,
    getSetting("closureRules"),
    purchaseScope
      ? db.purchaseOrder.findMany({ where: { AND: [purchaseScope, { requestId: request.id }] }, select: { id: true, number: true, title: true, status: true }, orderBy: { number: "asc" } })
      : null,
  ]);
  const prefixes = { release: itsm.releasePrefix, contract: ops.contractPrefix, purchase: ops.purchasePrefix };
  const associations = { releases: releaseLinks, contracts: contractLinks, purchases: purchaseLinks };
  const ref = formatRef(request, settings);
  // A request opens on Conversations, or on Details when Request settings say so.
  const tab = askedTab ?? (settings.openOnConversations || compose ? "conversations" : "details");
  const tz = request.site?.timeZone;
  // Rights on this record, not just the permission: a request shared with someone is read-only for them.
  const allowed = async (action: string, includeArchived = false) => {
    const w = oneRequestWhere(user, action, request.id, { includeArchived });
    return w ? (await db.request.count({ where: w })) > 0 : false;
  };
  const [mayEdit, canDelete] = await Promise.all([allowed("edit", true), allowed("delete")]);
  // An archived request is read-only until someone who may edit it restores it.
  const canEdit = mayEdit && !request.archivedAt;
  const following = request.followers.some((f) => f.userId === user.id);
  const overdue = isOverdueNow(request);
  const paused = Boolean(request.slaPausedAt) && request.status.statusType !== "COMPLETED";
  // Phase 450: the report still to upload before it can be closed. Phase 449: people its mails do not reach.
  const rcaWanted = await rcaMissing(db, request);
  const unreached = [...(await undeliverable([request.requester.email, ...request.emailsToNotify]))];
  const closedId = allOptions.status.find((s) => s.systemKey === "closed")?.value ?? "";
  const canceledId = allOptions.status.find((s) => s.systemKey === "canceled")?.value ?? "";
  const completable = request.status.statusType !== "COMPLETED" && Boolean(closedId) && Boolean(canceledId);
  const seenField = <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />;
  const overwriteBox = <OverwriteBox href={`/requests/${request.number}`} />;
  // Waiting for the request editor: technicians may hand the update to someone else.
  const editorWaiting = Boolean(request.editorWaitingSince) && request.status.statusType !== "COMPLETED";
  const editorChoices =
    editorWaiting && canEdit
      ? await db.user.findMany({ where: { isActive: true, userType: { not: "TECHNICIAN" }, id: { notIn: [request.requesterId, ...(request.editorId ? [request.editorId] : [])] } }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 })
      : [];
  // Phase 399: a requester escalation still open, with who it went to (names kept as ids on the request).
  const escalationOpen = Boolean(request.escalationRaisedAt) && request.status.statusType !== "COMPLETED";
  const [escalatedTo, escalatedGroup] = escalationOpen
    ? await Promise.all([
        request.escalationToIds.length ? db.user.findMany({ where: { id: { in: request.escalationToIds } }, select: { id: true, name: true } }) : [],
        request.escalationToGroupId ? db.technicianGroup.findUnique({ where: { id: request.escalationToGroupId }, select: { name: true } }) : null,
      ])
    : [[], null];
  // In the order it named them (the manager first).
  const escalationTo = describeRecipients({ people: request.escalationToIds.flatMap((id) => escalatedTo.filter((u) => u.id === id)), group: escalatedGroup });
  // The people it went to (and its group's members) may mark it handled too, without the right to edit the request.
  const canHandleEscalation = escalationOpen && (canEdit || (!request.archivedAt && (await isEscalationRecipient(db, request, user.id))));
  // Phase 400: a technician who may edit an open request escalates it; the Setup list it goes to
  // before anything is picked (their manager, the escalation contacts and group), in words.
  const canEscalate = canEdit && !escalationOpen && completable && !request.mergedInto;
  const portalSettings = canEscalate || canHandleEscalation ? await getSetting("portal") : null;
  const escalationGoesTo = canEscalate && portalSettings ? await technicianEscalationRecipients(db, request, user.id, portalSettings, { userIds: [], groupId: "" }) : null;
  const escalationDefault = escalationGoesTo ? describeRecipients(escalationGoesTo) : "";
  // Phase 447: the manager who gets the request with it, and the one an open escalation can be passed up to.
  const escalationMovesTo = portalSettings?.escalateTransfer ? escalationGoesTo?.manager?.name : undefined;
  const nextUp = canHandleEscalation && portalSettings?.escalateToManager && !request.archivedAt ? await managerAbove(db, request, user.id) : null;
  const setupGroupName = portalSettings?.escalationGroupId ? (options.group.find((g) => g.value === portalSettings.escalationGroupId)?.label ?? null) : null;
  // Admin-defined entries of the Actions menu (Admin > Custom menu).
  const menuItems = canEdit ? await db.customMenuItem.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { id: true, label: true } }) : [];
  // The side panel's counters, as the reference shows them (done/total).
  const [tasksDone, checklistRows] = await Promise.all([
    db.requestTask.count({ where: { requestId: request.id, status: "COMPLETED" } }),
    db.requestChecklist.findMany({ where: { requestId: request.id }, select: { items: true } }),
  ]);
  const summary = {
    tasks: `${tasksDone}/${counts[1]}`,
    checklists: `${checklistRows.filter((c) => parseItems(c.items).every((i) => i.done)).length}/${checklistRows.length}`,
    reminders: reminders.length,
  };
  const badgeCount: Record<string, string> = {
    conversations: String(counts[0]),
    tasks: String(counts[1]),
    worklogs: counts[2]._sum.minutes ? formatDuration(counts[2]._sum.minutes) : "",
  };
  const { layout, allowPersonal } = await requestLayoutOf(user.id);
  // Additional fields the layout shows in the side panel.
  const customDefs = layout.properties.some(isCustomProperty) ? await db.customField.findMany({ where: { isActive: true } }) : [];
  // Phase 230: the running worklog timers (worklogs without an end), for the Worklog timer row;
  // each shows the time it would log now, the viewer's own first.
  const runningLogs = layout.properties.includes("worklogTimer")
    ? await db.worklog.findMany({ where: { requestId: request.id, endedAt: null }, orderBy: { startedAt: "asc" }, select: { id: true, technicianId: true, startedAt: true, technician: { select: { name: true } } } })
    : [];
  const working = workingOf(
    runningLogs.map((l) => l.technicianId),
    user.id,
  );
  const timer = {
    text: workingText(working.mine, working.others),
    timers: await Promise.all(
      [...runningLogs]
        .sort((a, b) => Number(b.technicianId === user.id) - Number(a.technicianId === user.id))
        .map(async (l) => ({
          id: l.id,
          name: l.technician.name,
          mine: l.technicianId === user.id,
          elapsed: elapsedText(await timerMinutesNow(request.id, l.startedAt)),
          startedOn: formatDateTime(l.startedAt, tz),
        })),
    ),
  };
  const resolutionTemplates = tab === "details" && canEdit ? await filledTemplates(request.id, "RESOLUTION", user) : [];
  const asTab = (key: RequestTabKey): RecordTab => ({
    key,
    label: TAB_LABEL[key],
    href: `/requests/${number}?tab=${key}`,
    badge: badgeCount[key] && badgeCount[key] !== "0" ? badgeCount[key] : undefined,
  });
  const split = splitTabs(layout);
  const tabs = split.shown.map(asTab);
  const moreTabs = split.more.map(asTab);
  const loggedBy = request.createdBy && request.createdBy.name !== request.requester.name ? request.createdBy.name : null;
  const via = [loggedBy ? `logged by ${loggedBy}` : null, request.mode ? `via ${request.mode.name}` : null].filter(Boolean).join(" · ");

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/requests" label="requests" />
          <ActionGroup>
            {canEdit ? (
              <Link href={`/requests/${number}/edit`} className={groupItem}>
                Edit
              </Link>
            ) : null}
            {canEdit && completable ? (
              <details name="record-actions" className="relative">
                <summary className={groupItem}>Close</summary>
                <div className={groupPopover}>
                  <ActionForm action={quickUpdate.bind(null, request.id)} submitLabel="Close request" className="space-y-2">
                    <input type="hidden" name="statusId" value={closedId} />
                    <Field label="Closure code" name="closureCodeId" id="close-code">
                      <Select id="close-code" name="closureCodeId" options={allOptions.closureCode} placeholder="— None —" />
                    </Field>
                    <Field label="Closure comments" name="closureComments" id="close-comments">
                      <Textarea id="close-comments" name="closureComments" rows={2} />
                    </Field>
                    <FcrBox suggested={suggestedFcr(request)} id="close-fcr" />
                    <AcknowledgeBox show={closureRules.request.confirmAcknowledgement} id="close-ack" />
                    {rcaWanted ? (
                      <Field label="RCA report" name="rcaFile" id="close-rca" hint="Needed before this request can be closed.">
                        <input id="close-rca" type="file" name="rcaFile" className="block w-full text-xs" />
                        <FieldError name="rcaFile" />
                      </Field>
                    ) : null}
                    <FieldError name="statusId" />
                    <FieldError name="closureCodeId" />
                    {seenField}
                    {overwriteBox}
                  </ActionForm>
                </div>
              </details>
            ) : null}
            {canEdit && completable ? (
              <details name="record-actions" className="relative">
                <summary className={groupItem}>Cancel</summary>
                <div className={groupPopover}>
                  <ActionForm action={quickUpdate.bind(null, request.id)} submitLabel="Cancel request" className="space-y-2">
                    <input type="hidden" name="statusId" value={canceledId} />
                    <Field label="Reason" name="reason" id="cancel-reason">
                      <Textarea id="cancel-reason" name="reason" rows={2} />
                    </Field>
                    <FieldError name="statusId" />
                    {seenField}
                    {overwriteBox}
                  </ActionForm>
                </div>
              </details>
            ) : null}
            {offersPickUp(request.technicianId) && !request.archivedAt && can(user, "requests", "assign") ? <ConfirmButton action={pickUp.bind(null, request.id)} label="Pick up" variant="group" /> : null}
            {canEdit && can(user, "requests", "assign") ? (
              <details name="record-actions" className="relative">
                <summary className={groupItem}>Assign</summary>
                <div className={groupPopover}>
                  <ActionForm action={quickUpdate.bind(null, request.id)} submitLabel="Assign" className="space-y-2">
                    {/* Phase 272: drawn again from the request's values after any change on the page,
                        and only what is changed here is sent (the group alone keeps the technician). */}
                    <TrackChanges key={request.updatedAt.getTime()} className="space-y-2">
                      <Field label="Group" name="groupId" id="assign-group">
                        <Select id="assign-group" name="groupId" options={options.group} placeholder="— None —" defaultValue={request.groupId ?? ""} />
                      </Field>
                      <Field label="Technician" name="technicianId" id="assign-technician">
                        <Select id="assign-technician" name="technicianId" options={options.technician} placeholder="— Unassigned —" defaultValue={request.technicianId ?? ""} />
                      </Field>
                      <FieldError name="technicianId" />
                    </TrackChanges>
                    {seenField}
                    {overwriteBox}
                  </ActionForm>
                </div>
              </details>
            ) : null}
            {canEscalate ? (
              <details name="record-actions" className="relative" data-escalate>
                <summary className={groupItem}>Escalate</summary>
                <div className={cx(groupPopover, "w-[22rem]")}>
                  <ActionForm action={escalateAction.bind(null, request.id)} submitLabel="Escalate" className="space-y-2">
                    <p className="text-xs text-slate-600">
                      {escalationDefault ? <>It goes to {escalationDefault}, and anyone you pick.</> : <>Nobody is set up to get escalations: pick who it goes to.</>} They get the whole conversation by email.
                      {escalationMovesTo ? <> The request is assigned to {escalationMovesTo}.</> : null} The requester is not notified.
                    </p>
                    <Field label="Why are you escalating it?" name="reason" id="escalate-reason">
                      <Textarea id="escalate-reason" name="reason" rows={3} maxLength={ESCALATION_REASON_MAX} required />
                      <FieldError name="reason" />
                    </Field>
                    <Field label="Also send to" name="userIds" id="escalate-users">
                      <CheckList
                        id="escalate-users"
                        name="userIds"
                        label="Also send to"
                        options={options.technician.filter((t) => t.value !== user.id).map((t) => ({ value: t.value, label: t.label }))}
                        empty="No technicians."
                      />
                      <FieldError name="userIds" />
                    </Field>
                    <Field label={setupGroupName ? `Group (in place of ${setupGroupName})` : "Group"} name="groupId" id="escalate-group">
                      <Select id="escalate-group" name="groupId" options={options.group} placeholder="— None —" />
                    </Field>
                  </ActionForm>
                </div>
              </details>
            ) : null}
            <Link href={`/print/requests/${request.number}`} target="_blank" className={groupItem}>
              Print
            </Link>
          </ActionGroup>
        </>
      }
      menu={
        <MoreActions
          request={request}
          announceHref={canEdit ? `/requests/${request.number}?tab=announcements` : null}
          canEdit={canEdit}
          canCreate={can(user, "requests", "create")}
          serviceTemplates={
            request.kind === "INCIDENT" && can(user, "requests", "create")
              ? (await db.requestTemplate.findMany({ where: { isActive: true, kind: "SERVICE_REQUEST" }, orderBy: { name: "asc" }, select: { id: true, name: true } })).map((t) => ({ value: t.id, label: t.name }))
              : undefined
          }
          canDelete={canDelete}
          following={following}
          reminders={reminders}
          settings={settings}
          timeZone={tz}
          shares={shares.map((s) => ({ userId: s.userId, name: s.user.name, userType: s.user.userType }))}
          followers={request.followers.map((f) => ({ userId: f.userId, name: f.user.name }))}
          technicians={options.technician.map((t) => ({ value: t.value, label: t.label }))}
          technicianName={request.technician && request.technicianId !== user.id ? request.technician.name : null}
          menuItems={menuItems}
          timer={timerActionOf(request.status)}
          statuses={options.status.map((s) => ({ value: s.value, label: s.label }))}
        />
      }
      prevNext={<PrevNext prevHref={neighbours.newer ? `/requests/${neighbours.newer}` : undefined} nextHref={neighbours.older ? `/requests/${neighbours.older}` : undefined} noun="request" />}
      icon={<ModuleIcon module={request.kind === "INCIDENT" ? "incident" : "service"} size="lg" />}
      reference={ref}
      title={request.subject}
      badges={
        overdue || paused ? (
          <>
            {overdue ? <span className="inline-flex h-[1.375rem] items-center rounded-full bg-red-50 px-2 text-xs font-medium text-red-700 ring-1 ring-red-200 ring-inset">Overdue</span> : null}
            {paused ? <span className="inline-flex h-[1.375rem] items-center rounded-full bg-amber-50 px-2 text-xs font-medium text-amber-800 ring-1 ring-amber-200 ring-inset">SLA paused</span> : null}
          </>
        ) : null
      }
      titleRight={
        canEdit ? (
          <>
            <Link href={`/requests/${number}?compose=reply#composer`} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-indigo-600 px-4 text-[0.8125rem] font-bold text-white hover:bg-indigo-700">
              <ReplyAll className="h-4 w-4" aria-hidden />
              Reply all
            </Link>
            <Link
              href={`/requests/${number}?compose=note#composer`}
              aria-label="Add note"
              title="Add note"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-amber-50 text-amber-700 hover:bg-amber-100"
            >
              <StickyNote className="h-4 w-4" aria-hidden />
            </Link>
          </>
        ) : null
      }
      meta={
        <>
          <MetaChip>{request.template?.name ?? (request.kind === "INCIDENT" ? "Incident" : "Service request")}</MetaChip>
          <MetaSep />
          <MetaField label="Priority">
            {request.priority ? (
              <Badge color={request.priority.color ?? "#94a3b8"} shape="square">
                {request.priority.name}
              </Badge>
            ) : (
              "Not set"
            )}
          </MetaField>
          <MetaSep />
          <span>
            <span className="text-sd-muted">Requested by </span>
            <Link href={`/requests?view=all&q=${encodeURIComponent(request.requester.email)}`} className="text-indigo-600 hover:underline">
              {request.requester.name}
            </Link>
            {/* Phase 421: the customer company the request is for. */}
            {request.customer ? (
              <span className="text-sd-text" data-request-customer>
                {" "}
                ({request.customer.name})
              </span>
            ) : null}
            <span className="text-sd-muted"> on {formatDateTime(request.createdAt, tz)}</span>
          </span>
          {via ? (
            <>
              <MetaSep />
              <span className="text-sd-muted">{via}</span>
            </>
          ) : null}
        </>
      }
      band={
        unreached.length || (request.cancelRequestedAt && request.status.statusType !== "COMPLETED") || escalationOpen || editorWaiting || request.archivedAt || request.mergedInto || request.followUpOf || request.followUps.length || request.statusSchedule ? (
          <div className="space-y-1 rounded-lg bg-amber-50 px-4 py-3 text-[0.8125rem] text-amber-900">
            {unreached.map(([address, b]) => (
              <div key={address} data-band="undelivered">
                <span className="font-medium">Emails do not reach {address}.</span> {BOUNCE_TEXT[b.kind]} (Since {formatDateTime(new Date(b.at), tz)}
                {b.code ? `, code ${b.code}` : ""}.){" "}
                {address === request.requester.email.toLowerCase() && can(user, "admin.users", "manage") ? (
                  <Link href={`/admin/users/${request.requesterId}?from=requesters`} className="underline">
                    Correct the address
                  </Link>
                ) : null}
              </div>
            ))}
            {request.statusSchedule ? (
              <div className="flex flex-wrap items-center gap-2" data-band="status-schedule">
                <span>
                  {request.statusSchedule.failedAt ? (
                    <>
                      <span className="font-medium">Scheduled status change not made:</span> to {request.statusSchedule.status.name} on {formatDateTime(request.statusSchedule.runAt, tz)}. {request.statusSchedule.error}
                    </>
                  ) : (
                    <>
                      <span className="font-medium">Status change scheduled:</span> to {request.statusSchedule.status.name} on {formatDateTime(request.statusSchedule.runAt, tz)}
                      {request.statusSchedule.createdBy ? ` (set by ${request.statusSchedule.createdBy.name})` : ""}.
                    </>
                  )}
                </span>
                {canEdit ? <ConfirmButton action={cancelStatusScheduleAction.bind(null, request.id)} label="Cancel schedule" variant="secondary" confirm="Cancel the scheduled status change?" /> : null}
              </div>
            ) : null}
            {editorWaiting ? (
              <div className="flex flex-wrap items-center gap-2" data-band="editor">
                <span>
                  <span className="font-medium">Waiting for the editor:</span> {request.editor?.name ?? "nobody"} is to fill in the details (since {formatDateTime(request.editorWaitingSince!, tz)}).
                </span>
                {canEdit ? (
                  <details name="record-actions" className="relative">
                    <summary className={cx(groupItem, "rounded border border-sd-input")}>Change editor</summary>
                    <div className={groupPopover}>
                      <ActionForm action={changeEditorAction.bind(null, request.id)} submitLabel="Change editor" className="space-y-2">
                        <Field label="New editor" name="editorId" id="new-editor">
                          <Select id="new-editor" name="editorId" options={editorChoices.map((u) => ({ value: u.id, label: u.name }))} placeholder="— Choose —" />
                          <FieldError name="editorId" />
                        </Field>
                      </ActionForm>
                    </div>
                  </details>
                ) : null}
              </div>
            ) : null}
            {request.cancelRequestedAt && request.status.statusType !== "COMPLETED" ? (
              <div className="flex flex-wrap items-center gap-2" data-band="cancel-flag">
                <span>
                  <span className="font-medium">Cancel flag:</span> {request.cancelRequestedBy?.name ?? "The requester"} asked to cancel on {formatDateTime(request.cancelRequestedAt, tz)}.
                  {request.cancelRequestReason ? <> Reason: {request.cancelRequestReason}</> : null}
                </span>
                {canEdit && can(user, "requests", "close") ? <ConfirmButton action={acceptCancelFlagAction.bind(null, request.id)} label="Accept and cancel" variant="secondary" confirm="Cancel this request as the requester asked?" /> : null}
                {canEdit ? (
                  <details name="record-actions" className="relative">
                    <summary className={cx(groupItem, "rounded border border-sd-input")}>Reject</summary>
                    <div className={groupPopover}>
                      <ActionForm action={rejectCancelFlagAction.bind(null, request.id)} submitLabel="Keep it open" className="space-y-2">
                        <Field label="Why it stays open" name="reason" id="cancel-flag-reason">
                          <Textarea id="cancel-flag-reason" name="reason" rows={2} />
                          <FieldError name="reason" />
                        </Field>
                      </ActionForm>
                    </div>
                  </details>
                ) : null}
              </div>
            ) : null}
            {escalationOpen && request.escalationRaisedAt ? (
              <div className="flex flex-wrap items-center gap-2" data-band="escalation">
                <span>
                  <span className="font-medium">
                    Escalated by {request.escalationRaisedBy?.name ?? (request.escalationByTechnician ? "the service desk" : "the requester")}
                    {request.escalationByTechnician && request.escalationRaisedBy ? " (technician)" : null}
                  </span>{" "}
                  on {formatDateTime(request.escalationRaisedAt, tz)}:{" "}
                  <span className="whitespace-pre-wrap">{request.escalationReason}</span>
                  {" "}
                  ({escalationTo ? `sent to ${escalationTo}` : "nobody was told"}).
                </span>
                {nextUp ? (
                  <details name="record-actions" className="relative" data-pass-up>
                    <summary className={cx(groupItem, "rounded border border-sd-input")}>Escalate to {nextUp.name}</summary>
                    <div className={groupPopover}>
                      <ActionForm action={passEscalationAction.bind(null, request.id)} submitLabel="Escalate" className="space-y-2">
                        <p className="text-xs text-slate-600">
                          {nextUp.name} is the next manager up and gets the whole conversation by email.
                          {portalSettings?.escalateTransfer ? <> The request is assigned to them.</> : null} The requester is not notified.
                        </p>
                        <Field label="Why does it go further up?" name="reason" id="pass-up-reason">
                          <Textarea id="pass-up-reason" name="reason" rows={3} maxLength={ESCALATION_REASON_MAX} required />
                          <FieldError name="reason" />
                        </Field>
                      </ActionForm>
                    </div>
                  </details>
                ) : null}
                {canHandleEscalation ? (
                  <details name="record-actions" className="relative">
                    <summary className={cx(groupItem, "rounded border border-sd-input")}>Mark handled</summary>
                    <div className={groupPopover}>
                      <ActionForm action={handleEscalationAction.bind(null, request.id)} submitLabel="Mark handled" className="space-y-2">
                        <Field label={request.escalationByTechnician ? "Note (optional)" : "Note (optional; the requester sees it on the portal)"} name="note" id="escalation-note">
                          <Textarea id="escalation-note" name="note" rows={2} maxLength={2000} />
                          <FieldError name="note" />
                        </Field>
                      </ActionForm>
                    </div>
                  </details>
                ) : null}
              </div>
            ) : null}
            {request.archivedAt ? (
              <div className="flex flex-wrap items-center gap-2">
                Archived on {formatDateTime(request.archivedAt, tz)}: read-only.
                {mayEdit ? <ConfirmButton action={unarchive.bind(null, request.id)} label="Restore from archive" variant="secondary" /> : null}
              </div>
            ) : null}
            {request.mergedInto ? (
              <div>
                Merged into{" "}
                <Link href={`/requests/${request.mergedInto.number}`} className="underline">
                  {formatRef(request.mergedInto, settings)}
                </Link>
              </div>
            ) : null}
            {request.followUpOf ? (
              <div data-band="follow-up-of">
                Raised by a late reply to{" "}
                <Link href={`/requests/${request.followUpOf.number}`} className="underline">
                  {formatRef(request.followUpOf, settings)}
                </Link>
                , which was closed.
              </div>
            ) : null}
            {request.followUps.length ? (
              <div data-band="follow-ups">
                A later reply raised a new request:{" "}
                {request.followUps.map((f, i) => (
                  <span key={f.id}>
                    {i ? ", " : null}
                    <Link href={`/requests/${f.number}`} className="underline">
                      {formatRef(f, settings)}
                    </Link>
                  </span>
                ))}
                .{request.status.statusType === "COMPLETED" ? " Further replies go there." : null}
              </div>
            ) : null}
          </div>
        ) : null
      }
      tabs={tabs}
      moreTabs={moreTabs}
      tabsExtra={
        allowPersonal && user.userType === "TECHNICIAN" ? (
          <Link href={`/requests/layout?back=${number}`} className="text-[0.8rem] text-indigo-700 hover:underline">
            Arrange this page
          </Link>
        ) : null
      }
      current={tab}
      aside={
        <>
          <LiveRequests mark={liveMark ?? ""} requestId={request.id} href={`/requests/${request.number}`} seenField={SEEN_FIELD} />
          {settings.worklogAutoStart && canEdit && request.technicianId === user.id && request.status.statusType !== "COMPLETED" ? (
            <AutoStartTimer start={autoStartTimerAction.bind(null, request.id)} />
          ) : null}
          <SidePanel
              seen={seen}
            order={layout.pane}
            properties={layout.properties}
            customDefs={customDefs}
            timer={timer}
            request={request}
            options={options}
            canEdit={canEdit}
            settings={settings}
            previous={previous}
            ownedAssets={ownedAssets}
            summary={summary}
            prefixes={prefixes}
            canCreateRelease={can(user, "releases", "create")}
            associations={associations}
            technicianOnline={Boolean(request.technicianId && online.has(request.technicianId))}
            askAcknowledgement={closureRules.request.confirmAcknowledgement}
          />
        </>
      }
    >
      {tab === "details" ? (
        <>
          {layout.details.map((b) =>
            b === "details" ? (
              <DetailsTab
                key={b}
                request={request}
                options={options}
                canEdit={canEdit}
                canClose={can(user, "requests", "close")}
                solutionQuery={solutionQuery}
                canWriteSolution={can(user, "solutions", "create")}
                solutionViewer={{ id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") }}
                resolutionTemplates={resolutionTemplates}
                seen={seen}
              />
            ) : b === "problem" ? (
              <ProblemCard key={b} request={request} user={user} canEdit={canEdit} />
            ) : b === "changes" ? (
              <ChangesCard key={b} request={request} user={user} />
            ) : b === "projects" ? (
              <ProjectLinks key={b} user={user} requestId={request.id} />
            ) : (
              <RequestAssetsPanel key={b} requestId={request.id} canEdit={canEdit} user={user} />
            ),
          )}
        </>
      ) : tab === "checklists" ? (
        <ChecklistsTab requestId={request.id} canEdit={canEdit} timeZone={tz} />
      ) : tab === "tasks" ? (
        <TasksTab requestId={request.id} options={options} canEdit={canEdit} />
      ) : tab === "worklogs" ? (
        <WorklogsTab requestId={request.id} userId={user.id} options={options} canEdit={canEdit} timeZone={tz} />
      ) : tab === "approvals" ? (
        <ApprovalsTab requestId={request.id} userId={user.id} canEdit={canEdit} decidable={isDecidable(request)} timeZone={tz} />
      ) : tab === "status-time" ? (
        <StatusTimeTab request={request} />
      ) : tab === "reminders" ? (
        <RecordReminders kind="request" recordId={request.id} userId={user.id} />
      ) : tab === "announcements" ? (
        <RecordAnnouncements kind="request" recordId={request.id} viewer={user} canEdit={canEdit} defaults={{ title: request.subject, body: request.description, bodyHtml: request.descriptionHtml }} />
      ) : tab === "history" ? (
        <HistoryTab requestId={request.id} number={request.number} timeZone={tz} filter={parseHistoryFilter(sp)} />
      ) : (
        <ConversationsTab
          request={request}
          canReply={canEdit}
          notePublicByDefault={settings.notePublicByDefault}
          noteEmailTechnician={settings.noteEmailTechnician}
          voiceTyping={settings.voiceTyping}
          timeZone={tz}
          templates={canEdit ? await filledTemplates(request.id, "REPLY", user) : []}
          compose={compose}
          hide={hide}
          show={show}
          order={await conversationOrderFor(user.id)}
          viewerId={user.id}
          canDeleteRequest={canDelete && user.userType === "TECHNICIAN"}
        />
      )}
      {request.mergedRequests.length ? (
        <Card className="p-4 text-sm">
          Merged into this request:{" "}
          {request.mergedRequests.map((m) => (
            <Link key={m.number} href={`/requests/${m.number}`} className="mr-2 text-indigo-700 underline">
              {formatRef(m, settings)}
            </Link>
          ))}
        </Card>
      ) : null}
    </RecordScreen>
  );
}
