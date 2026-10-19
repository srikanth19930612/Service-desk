import { ProjectLinks } from "@/components/project-links";
import { trackView } from "@/lib/recent";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Select, Textarea } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { limitStatusChoices } from "@/lib/requests/life-cycle";
import { loadRequestOptions } from "@/lib/requests/options";
import { isOverdueNow } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { filledTemplates } from "@/lib/requests/response-templates";
import { getSetting } from "@/lib/settings";
import { formatDateTime, formatDuration } from "@/lib/time";
import { follow, pickUp, quickUpdate, trash, unarchive } from "./actions";
import { ApprovalsTab } from "./tabs/approvals";
import { ChevronLeft, Ticket } from "lucide-react";
import { parseItems } from "@/lib/requests/checklists";
import { MoreActions } from "./more-actions";
import { myReminders } from "@/lib/reminders";
import { ChecklistsTab } from "./tabs/checklists";
import { ConversationsTab } from "./tabs/conversations";
import { DetailsTab } from "./tabs/details";
import { HistoryTab } from "./tabs/history";
import { StatusTimeTab } from "./tabs/status-time";
import { TasksTab } from "./tabs/tasks";
import { WorklogsTab } from "./tabs/worklogs";
import { RequestAssetsPanel } from "@/components/ci-links";
import { ChangesCard, ProblemCard } from "./problem-card";
import { SidePanel } from "./side-panel";
import { REQUEST_DETAIL_INCLUDE } from "./detail-data";
import { contractWhereFor } from "@/lib/contracts/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { AcknowledgeBox } from "@/components/acknowledge-box";



const TABS = [
  ["conversations", "Conversations"],
  ["details", "Details"],
  ["tasks", "Tasks"],
  ["checklists", "Checklists"],
  ["worklogs", "Time spent"],
  ["approvals", "Approvals"],
  ["status-time", "Time in status"],
  ["history", "History"],
] as const;

export default async function RequestDetailPage({ params, searchParams }: PageProps<"/requests/[number]">) {
  const user = await requireUser();
  const number = Number((await params).number);
  const sp = await searchParams;
  const tab = String(sp.tab ?? "conversations");
  const solutionQuery = typeof sp.sq === "string" ? sp.sq : "";
  const scope = requestWhereFor(user, "view");
  if (!scope || !Number.isInteger(number)) notFound();
  const request = await db.request.findFirst({ where: { AND: [scope, { number }] }, include: REQUEST_DETAIL_INCLUDE });
  if (!request) notFound();
  await trackView(user.id, "Request", request.id);

  const [settings, allOptions, reminders, shares, counts, previous] = await Promise.all([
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
  ]);
  // The status pickers offer only the moves the template's life cycle allows this person.
  const options = { ...allOptions, status: await limitStatusChoices(db, allOptions.status, request, user.id) };
  // Prefixes of the records the side panel links to, and the links this person may see
  // (records in the trash or outside their release / contract scope stay hidden).
  const releaseScope = releaseWhereFor(user, "view");
  const contractScope = contractWhereFor(user, "view");
  const [itsm, ops, releaseLinks, contractLinks, closureRules] = await Promise.all([
    getSetting("itsm"),
    getSetting("operations"),
    releaseScope
      ? db.requestRelease.findMany({
          where: { requestId: request.id, release: releaseScope },
          select: { releaseId: true, release: { select: { number: true, title: true, status: { select: { name: true } } } } },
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
  ]);
  const prefixes = { release: itsm.releasePrefix, contract: ops.contractPrefix };
  const associations = { releases: releaseLinks, contracts: contractLinks };
  const ref = formatRef(request, settings);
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
  const closedId = allOptions.status.find((s) => s.systemKey === "closed")?.value ?? "";
  const canceledId = allOptions.status.find((s) => s.systemKey === "canceled")?.value ?? "";
  const completable = request.status.statusType !== "COMPLETED" && Boolean(closedId) && Boolean(canceledId);
  // Admin-defined entries of the More actions menu (Admin > Custom menu).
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

  return (
    <div className="space-y-4">
      {/* The action bar, as on the reference: grouped actions on the left, the overflow menu on the right. */}
      <div className="-mx-4 -mt-4 flex flex-wrap items-center gap-2 border-b border-sd-border bg-white px-4 py-2 md:-mx-6 md:-mt-6 md:px-6">
        <Link href="/requests" aria-label="Back to requests" className="flex h-[30px] w-[30px] items-center justify-center rounded border border-sd-input text-slate-600 hover:bg-slate-50">
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </Link>
        <div className="flex flex-wrap items-center gap-1">
          {canEdit ? (
            <ButtonLink href={`/requests/${number}/edit`} variant="secondary">
              Edit
            </ButtonLink>
          ) : null}
          {canEdit && completable ? (
            <details className="relative">
              <summary className="inline-flex h-[30px] cursor-pointer list-none items-center rounded border border-sd-input bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Close</summary>
              <div className="absolute left-0 z-30 mt-1 w-80 rounded-md border border-sd-border bg-white p-3 shadow-lg">
                <ActionForm action={quickUpdate.bind(null, request.id)} submitLabel="Close request" className="space-y-2">
                  <input type="hidden" name="statusId" value={closedId} />
                  <Field label="Closure code" name="closureCodeId" id="close-code">
                    <Select id="close-code" name="closureCodeId" options={allOptions.closureCode} placeholder="— None —" />
                  </Field>
                  <Field label="Closure comments" name="closureComments" id="close-comments">
                    <Textarea id="close-comments" name="closureComments" rows={2} />
                  </Field>
                  <AcknowledgeBox show={closureRules.request.confirmAcknowledgement} id="close-ack" />
                  <FieldError name="statusId" />
                  <FieldError name="closureCodeId" />
                </ActionForm>
              </div>
            </details>
          ) : null}
          {canEdit && completable ? (
            <details className="relative">
              <summary className="inline-flex h-[30px] cursor-pointer list-none items-center rounded border border-sd-input bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Cancel</summary>
              <div className="absolute left-0 z-30 mt-1 w-80 rounded-md border border-sd-border bg-white p-3 shadow-lg">
                <ActionForm action={quickUpdate.bind(null, request.id)} submitLabel="Cancel request" className="space-y-2">
                  <input type="hidden" name="statusId" value={canceledId} />
                  <Field label="Reason" name="reason" id="cancel-reason">
                    <Textarea id="cancel-reason" name="reason" rows={2} />
                  </Field>
                  <FieldError name="statusId" />
                </ActionForm>
              </div>
            </details>
          ) : null}
          {request.technicianId !== user.id && !request.archivedAt && can(user, "requests", "assign") ? (
            <ConfirmButton action={pickUp.bind(null, request.id)} label="Pick up" variant="secondary" />
          ) : null}
          {canEdit && can(user, "requests", "assign") ? (
            <details className="relative">
              <summary className="inline-flex h-[30px] cursor-pointer list-none items-center rounded border border-sd-input bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">Assign</summary>
              <div className="absolute left-0 z-30 mt-1 w-80 rounded-md border border-sd-border bg-white p-3 shadow-lg">
                <ActionForm action={quickUpdate.bind(null, request.id)} submitLabel="Assign" className="space-y-2">
                  <Field label="Group" name="groupId" id="assign-group">
                    <Select id="assign-group" name="groupId" options={options.group} placeholder="— None —" defaultValue={request.groupId ?? ""} />
                  </Field>
                  <Field label="Technician" name="technicianId" id="assign-technician">
                    <Select id="assign-technician" name="technicianId" options={options.technician} placeholder="— Unassigned —" defaultValue={request.technicianId ?? ""} />
                  </Field>
                  <FieldError name="technicianId" />
                </ActionForm>
              </div>
            </details>
          ) : null}
          <ButtonLink href={`/print/requests/${request.number}`} target="_blank" variant="secondary">
            Print
          </ButtonLink>
          <ConfirmButton action={follow.bind(null, request.id)} label={following ? "Unfollow" : "Follow"} variant="secondary" />
          {canDelete ? <ConfirmButton action={trash.bind(null, request.id)} label="Move to trash" variant="secondary" confirm="Move this request to the trash?" /> : null}
        </div>
        <div className="ml-auto">
          <MoreActions request={request} announceHref={can(user, "admin.portal", "manage") ? `/admin/announcements/new?fromRequest=${request.id}` : null} canEdit={canEdit} canCreate={can(user, "requests", "create")} reminders={reminders} settings={settings} timeZone={tz} shares={shares.map((s) => ({ userId: s.userId, name: s.user.name, userType: s.user.userType }))}
            followers={request.followers.map((f) => ({ userId: f.userId, name: f.user.name }))}
            technicians={options.technician.map((t) => ({ value: t.value, label: t.label }))}
            technicianName={request.technician && request.technicianId !== user.id ? request.technician.name : null}
            menuItems={menuItems}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600" aria-hidden>
          <Ticket className="h-5 w-5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-xl text-slate-400">{ref}</span>
            <h1 className="text-xl font-semibold text-sd-title">{request.subject}</h1>
            <Badge color={request.status.color}>{request.status.name}</Badge>
            {overdue ? <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Overdue</span> : null}
            {request.slaPausedAt && request.status.statusType !== "COMPLETED" ? (
              <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">SLA paused</span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-slate-600">
            {request.kind === "INCIDENT" ? "Incident" : "Service request"} · Priority: {request.priority?.name ?? "not set"} · Requested by {request.requester.name} on {formatDateTime(request.createdAt, tz)}
            {request.createdBy && request.createdBy.name !== request.requester.name ? ` · logged by ${request.createdBy.name}` : ""}
            {request.mode ? ` · via ${request.mode.name}` : ""}
          </p>
          {request.archivedAt ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-amber-700">
              Archived on {formatDateTime(request.archivedAt, tz)}: read-only.
              {mayEdit ? <ConfirmButton action={unarchive.bind(null, request.id)} label="Restore from archive" variant="secondary" /> : null}
            </p>
          ) : null}
          {request.mergedInto ? (
            <p className="mt-1 text-sm text-amber-700">
              Merged into{" "}
              <Link href={`/requests/${request.mergedInto.number}`} className="underline">
                {formatRef(request.mergedInto, settings)}
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0">
          <nav className="mb-4 flex flex-wrap gap-1 border-b border-slate-200 text-sm" aria-label="Request sections">
            {TABS.map(([key, label]) => (
              <Link
                key={key}
                href={`/requests/${number}?tab=${key}`}
                className={`-mb-px border-b-2 px-3 py-2 ${tab === key ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
              >
                {label}
                {badgeCount[key] && badgeCount[key] !== "0" ? <span className="ml-1 text-xs text-slate-400">{badgeCount[key]}</span> : null}
              </Link>
            ))}
          </nav>
          {tab === "details" ? (
            <div className="space-y-4">
              <DetailsTab
                request={request}
                options={options}
                canEdit={canEdit}
                canClose={can(user, "requests", "close")}
                solutionQuery={solutionQuery}
                canWriteSolution={can(user, "solutions", "create")}
                solutionViewer={{ id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") }}
                resolutionTemplates={canEdit ? await filledTemplates(request.id, "RESOLUTION", user) : []}
              />
              <ProblemCard request={request} user={user} canEdit={canEdit} />
              <ChangesCard request={request} user={user} />
              <ProjectLinks user={user} requestId={request.id} />
              <RequestAssetsPanel requestId={request.id} canEdit={canEdit} user={user} />
            </div>
          ) : tab === "checklists" ? (
            <ChecklistsTab requestId={request.id} canEdit={canEdit} timeZone={tz} />
          ) : tab === "tasks" ? (
            <TasksTab requestId={request.id} options={options} canEdit={canEdit} />
          ) : tab === "worklogs" ? (
            <WorklogsTab requestId={request.id} userId={user.id} options={options} canEdit={canEdit} timeZone={tz} />
          ) : tab === "approvals" ? (
            <ApprovalsTab requestId={request.id} userId={user.id} canEdit={canEdit} timeZone={tz} />
          ) : tab === "status-time" ? (
            <StatusTimeTab request={request} />
          ) : tab === "history" ? (
            <HistoryTab requestId={request.id} timeZone={tz} />
          ) : (
            <ConversationsTab
              request={request}
              canReply={canEdit}
              notePublicByDefault={settings.notePublicByDefault}
              timeZone={tz}
              templates={canEdit ? await filledTemplates(request.id, "REPLY", user) : []}
            />
          )}
        </div>
        <SidePanel request={request} options={options} canEdit={canEdit} settings={settings} previous={previous} summary={summary} prefixes={prefixes} associations={associations} askAcknowledgement={closureRules.request.confirmAcknowledgement} />
      </div>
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
    </div>
  );
}
