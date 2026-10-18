import { ProjectLinks } from "@/components/project-links";
import { trackView } from "@/lib/recent";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { Badge, ButtonLink, Card } from "@/components/ui";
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
import { follow, pickUp, trash, unarchive } from "./actions";
import { ApprovalsTab } from "./tabs/approvals";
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
  // Admin-defined entries of the More actions menu (Admin > Custom menu).
  const menuItems = canEdit ? await db.customMenuItem.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { id: true, label: true } }) : [];
  const badgeCount: Record<string, string> = {
    conversations: String(counts[0]),
    tasks: String(counts[1]),
    worklogs: counts[2]._sum.minutes ? formatDuration(counts[2]._sum.minutes) : "",
  };

  return (
    <div className="space-y-4">
      <Link href="/requests" className="text-sm text-indigo-700 hover:underline">
        ← Requests
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className="font-medium">{ref}</span>
            <Badge>{request.kind === "INCIDENT" ? "Incident" : "Service request"}</Badge>
            <Badge color={request.status.color}>{request.status.name}</Badge>
            {request.priority ? <Badge color={request.priority.color}>{request.priority.name}</Badge> : null}
            {overdue ? <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Overdue</span> : null}
            {request.slaPausedAt && request.status.statusType !== "COMPLETED" ? (
              <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">SLA paused</span>
            ) : null}
          </div>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">{request.subject}</h1>
          <p className="text-sm text-slate-500">
            Raised by {request.requester.name} on {formatDateTime(request.createdAt, tz)}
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
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <ButtonLink href={`/requests/${number}/edit`} variant="secondary">
              Edit
            </ButtonLink>
          ) : null}
          {request.technicianId !== user.id && !request.archivedAt && can(user, "requests", "assign") ? (
            <ConfirmButton action={pickUp.bind(null, request.id)} label="Pick up" />
          ) : null}
          <ConfirmButton action={follow.bind(null, request.id)} label={following ? "Unfollow" : "Follow"} variant="secondary" />
          {canDelete ? <ConfirmButton action={trash.bind(null, request.id)} label="Move to trash" variant="secondary" confirm="Move this request to the trash?" /> : null}
          <MoreActions request={request} canEdit={canEdit} canCreate={can(user, "requests", "create")} reminders={reminders} settings={settings} timeZone={tz} shares={shares.map((s) => ({ userId: s.userId, name: s.user.name, userType: s.user.userType }))}
            followers={request.followers.map((f) => ({ userId: f.userId, name: f.user.name }))}
            technicians={options.technician.map((t) => ({ value: t.value, label: t.label }))}
            technicianName={request.technician && request.technicianId !== user.id ? request.technician.name : null}
            menuItems={menuItems}
          />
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
        <SidePanel request={request} options={options} canEdit={canEdit} settings={settings} previous={previous} />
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
