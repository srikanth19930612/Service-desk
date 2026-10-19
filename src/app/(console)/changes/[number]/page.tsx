import { ChevronLeft, GitBranch } from "lucide-react";
import { ProjectLinks } from "@/components/project-links";
import { trackView } from "@/lib/recent";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { RecordScreen } from "@/components/screens";
import { AssetLinksPanel } from "@/components/asset-links";
import { CiLinksPanel } from "@/components/ci-links";
import { HistoryTab, NotesTab, TasksTab, TimeTab } from "@/components/work-tabs";
import { can, requireUser } from "@/lib/auth/session";
import { loadChangeOptions } from "@/lib/changes/options";
import { changeWhereFor } from "@/lib/changes/scope";
import { scheduleConflicts } from "@/lib/changes/service";
import { CHANGE_ROLES, CHANGE_STAGE_LABEL, earlierStages, nextStage } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { scopeFor } from "@/lib/permissions";
import { problemWhereFor } from "@/lib/problems/scope";
import { releaseWhereFor } from "@/lib/releases/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor, type ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import {
  advanceAction,
  cancelAction,
  copyChangeAction,
  linkChangeToChangeAction,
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

const TABS = [
  ["overview", "Overview"],
  ["planning", "Planning"],
  ["cab", "CAB"],
  ["stages", "Stage notes"],
  ["links", "Associations"],
  ["assets", "Assets"],
  ["cis", "CIs and impact"],
  ["tasks", "Tasks"],
  ["notes", "Notes"],
  ["time", "Time spent"],
  ["history", "History"],
] as const;

const HISTORY_LABELS: Record<string, string> = {
  "change.created": "Change created",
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
  "change.copied": "Copied to a new change",
  "change.copied_from": "Copied from another change",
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
};

const CAB_BADGE = {
  NOT_REQUESTED: null,
  PENDING: { label: "Waiting for CAB", color: "#d97706" },
  APPROVED: { label: "CAB approved", color: "#16a34a" },
  REJECTED: { label: "CAB rejected", color: "#dc2626" },
} as const;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm">{children || "—"}</dd>
    </div>
  );
}

export default async function ChangePage({ params, searchParams }: PageProps<"/changes/[number]">) {
  const user = await requireUser();
  const number = Number((await params).number);
  const tab = String((await searchParams).tab ?? "overview");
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
  const [settings, options, editable, conflicts, overlapping] = await Promise.all([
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
  ]);
  const open = !change.completedAt && !change.isDeleted;
  const canEdit = editable > 0 && open;
  const ref = `${settings.changePrefix}${change.number}`;
  const owner = { kind: "change" as const, id: change.id };
  const stages = change.workflow.stages;
  const currentIndex = stages.indexOf(change.stage);
  const next = nextStage(stages, change.stage);
  const earlier = earlierStages(stages, change.stage);
  const stageStatuses = options.stageStatus.filter((s) => s.stage === change.stage && !s.isSystem);
  const cabBadge = CAB_BADGE[change.cabStatus];
  const notes = (change.stageNotes as Record<string, string> | null) ?? {};

  return (
    <RecordScreen
      actions={
        <>
          <ButtonLink href="/changes" variant="ghost" className="-ml-2 px-2">
            <ChevronLeft className="h-4 w-4" aria-hidden /> Changes
          </ButtonLink>
          {change.isDeleted ? (
            <ConfirmButton action={restoreChangeAction.bind(null, change.id)} label="Restore" />
          ) : (
            <>
              {canEdit ? (
                <ButtonLink href={`/changes/${number}/edit`} variant="secondary">
                  Edit
                </ButtonLink>
              ) : null}
              {can(user, "changes", "create") ? <ConfirmButton action={copyChangeAction.bind(null, change.id)} label="Copy change" variant="secondary" confirm="Create a new change with the same details?" /> : null}
              {deleteScope ? <ConfirmButton action={trashChangeAction.bind(null, change.id)} label="Move to trash" variant="ghost" confirm="Move this change to the trash?" /> : null}
            </>
          )}
        </>
      }
      icon={<GitBranch className="h-5 w-5" aria-hidden />}
      reference={ref}
      title={change.title}
      badges={
        <>
            {change.changeType ? <Badge color={change.changeType.color}>{change.changeType.name}</Badge> : null}
            <Badge color={change.status.color}>{change.status.name}</Badge>
            {change.risk ? <Badge color={change.risk.color}>{change.risk.name} risk</Badge> : null}
            {cabBadge ? <Badge color={cabBadge.color}>{cabBadge.label}</Badge> : null}
            {change.template?.preApproved && !change.workflow.stages.includes("cab") ? <Badge color="#16a34a">Standard change</Badge> : null}
            {change.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
        </>
      }
      meta={
        <>
            {change.workflow.name} · requested by {change.requester?.name ?? "unknown"} on {formatDateTime(change.createdAt)}
            {change.owner ? ` · owner ${change.owner.name}` : ""}
        </>
      }
    >

      <ol className="flex flex-wrap gap-1 text-xs" aria-label="Stages">
        {stages.map((s, i) => (
          <li
            key={s}
            aria-current={i === currentIndex ? "step" : undefined}
            className={`rounded-full border px-3 py-1 ${
              i === currentIndex ? "border-indigo-600 bg-indigo-600 text-white" : i < currentIndex ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            {i < currentIndex ? "✓ " : ""}
            {CHANGE_STAGE_LABEL[s] ?? s}
          </li>
        ))}
      </ol>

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

      {canEdit ? (
        <Card className="grid gap-4 p-4 lg:grid-cols-3">
          <ActionForm action={setStatusAction.bind(null, change.id)} submitLabel="Update status" className="space-y-2">
            <Field label={`Status in ${CHANGE_STAGE_LABEL[change.stage]}`} name="statusId">
              {stageStatuses.length ? (
                <Select name="statusId" options={stageStatuses} defaultValue={change.statusId} />
              ) : (
                <p className="mt-1 text-sm text-slate-500">Set by the CAB decision.</p>
              )}
            </Field>
            <Field label="Comment" name="comment" id="status-comment">
              <Input name="comment" id="status-comment" />
            </Field>
          </ActionForm>
          {next ? (
            <ActionForm action={advanceAction.bind(null, change.id)} submitLabel={`Move to ${CHANGE_STAGE_LABEL[next]}`} className="space-y-2">
              <p className="text-sm text-slate-600">
                {change.stage === "cab" && change.cabStatus !== "APPROVED"
                  ? "Waiting for the CAB to approve."
                  : next === "cab"
                    ? `Starts a CAB evaluation${change.cab ? ` with ${change.cab.name}` : " (choose a CAB first)"}.`
                    : "Stage tasks must be finished first."}
              </p>
              <Field label="Comment" name="comment" id="advance-comment">
                <Input name="comment" id="advance-comment" />
              </Field>
            </ActionForm>
          ) : (
            <div className="text-sm text-slate-600">This is the last stage. Set the status to completed to close the change.</div>
          )}
          <div className="space-y-4">
            {earlier.length ? (
              <ActionForm action={sendBackAction.bind(null, change.id)} submitLabel="Send back" className="space-y-2">
                <Field label="Send back to" name="target">
                  <Select name="target" options={earlier.map((s) => ({ value: s, label: CHANGE_STAGE_LABEL[s] }))} defaultValue={earlier[earlier.length - 1]} />
                </Field>
                <Field label="Reason" name="comment" id="sendback-comment">
                  <Input name="comment" id="sendback-comment" />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
            ) : null}
            {can(user, "changes", "close") ? (
              <details>
                <summary className="cursor-pointer text-sm text-red-700">Cancel this change</summary>
                <ActionForm action={cancelAction.bind(null, change.id)} submitLabel="Cancel change" className="mt-2 space-y-2">
                  <Field label="Reason for cancelling" name="comment" id="cancel-comment">
                    <Input name="comment" id="cancel-comment" />
                    <FieldError name="comment" />
                  </Field>
                </ActionForm>
              </details>
            ) : null}
          </div>
        </Card>
      ) : null}

      <RecordFieldValues module="CHANGE" values={change.customFields} />
      <ProjectLinks user={user} changeId={change.id} />
      <nav className="flex flex-wrap gap-1 border-b border-slate-200 text-sm" aria-label="Change sections">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/changes/${number}?tab=${key}`}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === key ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "planning" ? (
        <Card className="p-5">
          <ActionForm action={savePlan.bind(null, change.id)} hideSubmit={!canEdit} className="space-y-4">
            {(
              [
                ["impactDetails", "Impact", "Who and what is affected, and for how long."],
                ["rolloutPlan", "Rollout plan", "The steps to make the change."],
                ["backoutPlan", "Backout plan", "How to undo it if something goes wrong."],
                ["checklist", "Checklist", "Checks before, during and after."],
              ] as const
            ).map(([name, label, hint]) => (
              <Field key={name} label={label} name={name} hint={hint}>
                <Textarea name={name} rows={5} defaultValue={change[name] ?? ""} disabled={!canEdit} />
              </Field>
            ))}
          </ActionForm>
        </Card>
      ) : tab === "cab" ? (
        <CabTab changeId={change.id} />
      ) : tab === "stages" ? (
        <div className="space-y-4">
          {stages.map((s, i) => (
            <Card key={s} className="p-4">
              <ActionForm action={saveStageNoteAction.bind(null, change.id, s)} hideSubmit={!canEdit || i > currentIndex} className="space-y-2">
                <Field label={`${CHANGE_STAGE_LABEL[s]} notes`} name="note" id={`note-${s}`}>
                  <Textarea name="note" id={`note-${s}`} rows={3} defaultValue={notes[s] ?? ""} disabled={!canEdit || i > currentIndex} />
                </Field>
              </ActionForm>
              <div className="mt-3">
                <TasksTab owner={owner} canEdit={canEdit && i >= currentIndex} technicians={options.technician} stage={s} />
              </div>
            </Card>
          ))}
        </div>
      ) : tab === "links" ? (
        <LinksTab
          changeId={change.id}
          changeNumber={change.number}
          canEdit={editable > 0 && !change.isDeleted}
          user={user}
          problemPrefix={settings.problemPrefix}
          releasePrefix={settings.releasePrefix}
          changePrefix={settings.changePrefix}
        />
      ) : tab === "assets" ? (
        <AssetLinksPanel kind="change" ownerId={change.id} canEdit={canEdit} user={user} />
      ) : tab === "cis" ? (
        <CiLinksPanel kind="change" ownerId={change.id} canEdit={editable > 0 && !change.isDeleted} user={user} showImpact />
      ) : tab === "tasks" ? (
        <TasksTab owner={owner} canEdit={canEdit} technicians={options.technician} stageLabels={CHANGE_STAGE_LABEL} stage={null} />
      ) : tab === "notes" ? (
        <NotesTab owner={owner} userId={user.id} canEdit={canEdit} />
      ) : tab === "time" ? (
        <TimeTab owner={owner} userId={user.id} canEdit={canEdit} types={options.worklogType} />
      ) : tab === "history" ? (
        <HistoryTab owner={owner} labels={HISTORY_LABELS} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-4">
            <Card className="p-5">
              <h2 className="mb-2 text-sm font-semibold">Description</h2>
              <p className="text-sm whitespace-pre-wrap text-slate-700">{change.description || "No description."}</p>
              {change.statusComment ? <p className="mt-3 text-sm text-slate-500">Latest comment: {change.statusComment}</p> : null}
            </Card>
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-semibold">Closure</h2>
              <ActionForm action={saveClosure.bind(null, change.id)} hideSubmit={!canEdit} className="grid gap-3 sm:grid-cols-2">
                <Field label="Closure code" name="closureCodeId">
                  <Select name="closureCodeId" options={options.changeClosureCode} placeholder="— None —" defaultValue={change.closureCodeId ?? ""} disabled={!canEdit} />
                </Field>
                <Field label="Closure comments" name="closureComments">
                  <Input name="closureComments" defaultValue={change.closureComments ?? ""} disabled={!canEdit} />
                </Field>
              </ActionForm>
              {change.completedAt ? <p className="mt-2 text-xs text-slate-500">Closed {formatDateTime(change.completedAt)}</p> : null}
            </Card>
          </div>
          <Card className="p-5">
            <dl className="grid gap-3">
              <Row label="Stage">{CHANGE_STAGE_LABEL[change.stage]}</Row>
              <Row label="Scheduled">
                {change.scheduledStart ? `${formatDateTime(change.scheduledStart)} – ${change.scheduledEnd ? formatDateTime(change.scheduledEnd) : "?"}` : null}
              </Row>
              <Row label="Downtime">
                {change.downtimeStart ? `${formatDateTime(change.downtimeStart)} – ${change.downtimeEnd ? formatDateTime(change.downtimeEnd) : "?"}` : null}
              </Row>
              <Row label="Downtime type">{change.downtimeType?.name}</Row>
              {CHANGE_ROLES.map((r) => (
                <Row key={r.key} label={r.label}>
                  {(change[r.key] as { name: string } | null)?.name}
                </Row>
              ))}
              <Row label="CAB">{change.cab?.name}</Row>
              <Row label="Group">{change.group?.name}</Row>
              <Row label="Site">{change.site?.name}</Row>
              <Row label="Impact / urgency">{[change.impact?.name, change.urgency?.name].filter(Boolean).join(" / ")}</Row>
              <Row label="Priority">{change.priority?.name}</Row>
              <Row label="Reason">{change.reason?.name}</Row>
              <Row label="Category">{[change.category?.name, change.subCategory?.name, change.item?.name].filter(Boolean).join(" › ")}</Row>
              <Row label="Services affected">{change.servicesAffected}</Row>
              <Row label="Retrospective">{change.retrospective ? "Yes" : "No"}</Row>
            </dl>
          </Card>
        </div>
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
  const linkRows = await db.changeLink.findMany({ where: { OR: [{ fromId: changeId }, { toId: changeId }] }, select: { fromId: true, toId: true } });
  const linkedIds = linkRows.map((r) => (r.fromId === changeId ? r.toId : r.fromId));
  const linkedChanges = cScope && linkedIds.length ? await db.change.findMany({ where: { AND: [cScope, { id: { in: linkedIds } }] }, include: { status: { select: { name: true, color: true } } }, orderBy: { number: "asc" } }) : [];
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
      <section className="space-y-3">
        <h2 className="font-semibold">Linked changes</h2>
        <Table head={["Change", "Title", "Stage / status", ""]} empty="No changes linked.">
          {linkedChanges.map((c) => (
            <tr key={c.id}>
              <Td className="whitespace-nowrap">
                <Link href={`/changes/${c.number}`} className="text-indigo-700 hover:underline">
                  {changePrefix}
                  {c.number}
                </Link>
              </Td>
              <Td>{c.title}</Td>
              <Td>
                <span className="mr-2 text-xs text-slate-500">{CHANGE_STAGE_LABEL[c.stage]}</span>
                <Badge color={c.status.color}>{c.status.name}</Badge>
              </Td>
              <Td className="text-right">{canEdit ? <ConfirmButton action={unlinkChangeFromChangeAction.bind(null, changeId, c.id)} label="Unlink" variant="ghost" /> : null}</Td>
            </tr>
          ))}
        </Table>
        {canEdit ? (
          <ActionForm action={linkChangeToChangeAction.bind(null, changeId)} submitLabel="Link change" className="flex flex-wrap items-end gap-3">
            <Field label="Change number" name="change">
              <Input name="change" placeholder={`${changePrefix}1`} className="w-40" />
              <FieldError name="change" />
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
