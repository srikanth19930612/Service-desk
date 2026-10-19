import { ChevronLeft, Rocket } from "lucide-react";
import { trackView } from "@/lib/recent";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { AssetLinksPanel } from "@/components/asset-links";
import { CiLinksPanel } from "@/components/ci-links";
import { RecordScreen } from "@/components/screens";
import { HistoryTab, NotesTab, TasksTab, TimeTab } from "@/components/work-tabs";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { loadReleaseOptions } from "@/lib/releases/options";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_ROLES, RELEASE_STAGE_KEYS, RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { requestWhereFor, type ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { formatRef } from "@/lib/requests/ref";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { problemWhereFor } from "@/lib/problems/scope";
import { RELEASE_PROBLEM_KINDS } from "@/lib/record-links";
import {
  addSubReleaseAction,
  advanceReleaseAction,
  cancelReleaseAction,
  linkChangeAction,
  linkReleaseProblemAction,
  removeParentReleaseAction,
  removeSubReleaseAction,
  setParentReleaseAction,
  unlinkReleaseProblemAction,
  restoreReleaseAction,
  saveReleaseClosure,
  saveReleaseNote,
  saveReleasePlan,
  sendBackReleaseAction,
  setReleaseStatusAction,
  trashReleaseAction,
  unlinkChangeAction,
} from "../actions";

const TABS = [
  ["overview", "Overview"],
  ["planning", "Planning"],
  ["stages", "Stage notes"],
  ["changes", "Changes"],
  ["requests", "Requests"],
  ["problems", "Problems"],
  ["sub", "Sub releases"],
  ["assets", "Assets"],
  ["cis", "CIs"],
  ["tasks", "Tasks"],
  ["notes", "Notes"],
  ["time", "Time spent"],
  ["history", "History"],
] as const;

const HISTORY_LABELS: Record<string, string> = {
  "release.created": "Release created",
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
  "release.problem_linked": "Problem linked",
  "release.problem_unlinked": "Problem unlinked",
  "release.restored": "Restored from trash",
};

export default async function ReleasePage({ params, searchParams }: PageProps<"/releases/[number]">) {
  const user = await requireUser();
  const number = Number((await params).number);
  const tab = String((await searchParams).tab ?? "overview");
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
  const [settings, options, editable] = await Promise.all([
    getSetting("itsm"),
    loadReleaseOptions(),
    editScope ? db.release.count({ where: { AND: [editScope, { id: release.id }] } }) : 0,
  ]);
  const open = !release.completedAt && !release.isDeleted;
  const canEdit = editable > 0 && open;
  const ref = `${settings.releasePrefix}${release.number}`;
  const owner = { kind: "release" as const, id: release.id };
  const current = RELEASE_STAGE_KEYS.indexOf(release.stage);
  const next = RELEASE_STAGE_KEYS[current + 1];
  const earlier = RELEASE_STAGE_KEYS.slice(0, current);
  const stageStatuses = options.stageStatus.filter((s) => s.stage === release.stage && !s.isSystem);
  const notes = (release.stageNotes as Record<string, string> | null) ?? {};

  return (
    <RecordScreen
      actions={
        <>
          <ButtonLink href="/releases" variant="ghost" className="-ml-2 px-2">
            <ChevronLeft className="h-4 w-4" aria-hidden /> Releases
          </ButtonLink>
          {release.isDeleted ? (
            <ConfirmButton action={restoreReleaseAction.bind(null, release.id)} label="Restore" />
          ) : (
            <>
              {canEdit ? (
                <ButtonLink href={`/releases/${number}/edit`} variant="secondary">
                  Edit
                </ButtonLink>
              ) : null}
              {deleteScope ? <ConfirmButton action={trashReleaseAction.bind(null, release.id)} label="Move to trash" variant="ghost" confirm="Move this release to the trash?" /> : null}
            </>
          )}
        </>
      }
      icon={<Rocket className="h-5 w-5" aria-hidden />}
      reference={ref}
      title={release.title}
      badges={
        <>
            <Badge color={release.status.color}>{release.status.name}</Badge>
            {release.risk ? <Badge color={release.risk.color}>{release.risk.name} risk</Badge> : null}
            {release.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
        </>
      }
      meta={
        <>
            Requested by {release.requester?.name ?? "unknown"} on {formatDateTime(release.createdAt)}
            {release.manager ? ` · release manager ${release.manager.name}` : ""}
        </>
      }
    >

      <ol className="flex flex-wrap gap-1 text-xs" aria-label="Stages">
        {RELEASE_STAGE_KEYS.map((s, i) => (
          <li
            key={s}
            aria-current={i === current ? "step" : undefined}
            className={`rounded-full border px-3 py-1 ${i === current ? "border-indigo-600 bg-indigo-600 text-white" : i < current ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-500"}`}
          >
            {i < current ? "✓ " : ""}
            {RELEASE_STAGE_LABEL[s]}
          </li>
        ))}
      </ol>

      {canEdit ? (
        <Card className="grid gap-4 p-4 lg:grid-cols-3">
          <ActionForm action={setReleaseStatusAction.bind(null, release.id)} submitLabel="Update status" className="space-y-2">
            <Field label={`Status in ${RELEASE_STAGE_LABEL[release.stage]}`} name="statusId">
              <Select name="statusId" options={stageStatuses} defaultValue={release.statusId} />
            </Field>
            <Field label="Comment" name="comment" id="status-comment">
              <Input name="comment" id="status-comment" />
            </Field>
          </ActionForm>
          {next ? (
            <ActionForm action={advanceReleaseAction.bind(null, release.id)} submitLabel={`Move to ${RELEASE_STAGE_LABEL[next]}`} className="space-y-2">
              <p className="text-sm text-slate-600">Stage tasks must be finished first.</p>
              <Field label="Comment" name="comment" id="advance-comment">
                <Input name="comment" id="advance-comment" />
              </Field>
            </ActionForm>
          ) : (
            <div className="text-sm text-slate-600">This is the last stage. Set the status to completed to close the release.</div>
          )}
          <div className="space-y-4">
            {earlier.length ? (
              <ActionForm action={sendBackReleaseAction.bind(null, release.id)} submitLabel="Send back" className="space-y-2">
                <Field label="Send back to" name="target">
                  <Select name="target" options={earlier.map((s) => ({ value: s, label: RELEASE_STAGE_LABEL[s] }))} defaultValue={earlier[earlier.length - 1]} />
                </Field>
                <Field label="Reason" name="comment" id="sendback-comment">
                  <Input name="comment" id="sendback-comment" />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
            ) : null}
            {can(user, "releases", "close") ? (
              <details>
                <summary className="cursor-pointer text-sm text-red-700">Cancel this release</summary>
                <ActionForm action={cancelReleaseAction.bind(null, release.id)} submitLabel="Cancel release" className="mt-2 space-y-2">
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

      <RecordFieldValues module="RELEASE" values={release.customFields} />
      <nav className="flex flex-wrap gap-1 border-b border-slate-200 text-sm" aria-label="Release sections">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/releases/${number}?tab=${key}`}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === key ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "planning" ? (
        <Card className="p-5">
          <ActionForm action={saveReleasePlan.bind(null, release.id)} hideSubmit={!canEdit} className="space-y-4">
            <Field label="Rollout plan" name="rolloutPlan" hint="How the release goes live.">
              <Textarea name="rolloutPlan" rows={5} defaultValue={release.rolloutPlan ?? ""} disabled={!canEdit} />
            </Field>
            <Field label="Backout plan" name="backoutPlan" hint="How to undo it.">
              <Textarea name="backoutPlan" rows={5} defaultValue={release.backoutPlan ?? ""} disabled={!canEdit} />
            </Field>
          </ActionForm>
        </Card>
      ) : tab === "stages" ? (
        <div className="space-y-4">
          {RELEASE_STAGE_KEYS.map((s, i) => (
            <Card key={s} className="p-4">
              <ActionForm action={saveReleaseNote.bind(null, release.id, s)} hideSubmit={!canEdit || i > current} className="space-y-2">
                <Field label={`${RELEASE_STAGE_LABEL[s]} notes`} name="note" id={`note-${s}`}>
                  <Textarea name="note" id={`note-${s}`} rows={3} defaultValue={notes[s] ?? ""} disabled={!canEdit || i > current} />
                </Field>
              </ActionForm>
              <div className="mt-3">
                <TasksTab owner={owner} canEdit={canEdit && i >= current} technicians={options.technician} stage={s} />
              </div>
            </Card>
          ))}
        </div>
      ) : tab === "assets" ? (
        <AssetLinksPanel kind="release" ownerId={release.id} canEdit={canEdit} user={user} />
      ) : tab === "cis" ? (
        <CiLinksPanel kind="release" ownerId={release.id} canEdit={canEdit} user={user} showImpact />
      ) : tab === "changes" ? (
        <ChangesTab releaseId={release.id} canEdit={editable > 0 && !release.isDeleted} user={user} changePrefix={settings.changePrefix} />
      ) : tab === "requests" ? (
        <RequestsTab releaseId={release.id} user={user} />
      ) : tab === "problems" ? (
        <ProblemsTab releaseId={release.id} canEdit={editable > 0 && !release.isDeleted} user={user} problemPrefix={settings.problemPrefix} />
      ) : tab === "sub" ? (
        <SubReleasesTab releaseId={release.id} parentId={release.parentId} canEdit={editable > 0 && !release.isDeleted} user={user} releasePrefix={settings.releasePrefix} />
      ) : tab === "tasks" ? (
        <TasksTab owner={owner} canEdit={canEdit} technicians={options.technician} stageLabels={RELEASE_STAGE_LABEL} stage={null} />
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
              <p className="text-sm whitespace-pre-wrap text-slate-700">{release.description || "No description."}</p>
              {release.statusComment ? <p className="mt-3 text-sm text-slate-500">Latest comment: {release.statusComment}</p> : null}
            </Card>
            <Card className="p-5">
              <h2 className="mb-3 text-sm font-semibold">Closure</h2>
              <ActionForm action={saveReleaseClosure.bind(null, release.id)} hideSubmit={!canEdit} className="grid gap-3 sm:grid-cols-2">
                <Field label="Closure code" name="closureCodeId">
                  <Select name="closureCodeId" options={options.releaseClosureCode} placeholder="— None —" defaultValue={release.closureCodeId ?? ""} disabled={!canEdit} />
                </Field>
                <Field label="Closure comments" name="closureComments">
                  <Input name="closureComments" defaultValue={release.closureComments ?? ""} disabled={!canEdit} />
                </Field>
              </ActionForm>
              {release.completedAt ? <p className="mt-2 text-xs text-slate-500">Closed {formatDateTime(release.completedAt)}</p> : null}
            </Card>
          </div>
          <Card className="p-5">
            <dl className="grid gap-3">
              <div>
                <dt className="text-xs text-slate-500">Scheduled</dt>
                <dd className="text-sm">
                  {release.scheduledStart ? `${formatDateTime(release.scheduledStart)} – ${release.scheduledEnd ? formatDateTime(release.scheduledEnd) : "?"}` : "—"}
                </dd>
              </div>
              {RELEASE_ROLES.map((r) => (
                <div key={r.key}>
                  <dt className="text-xs text-slate-500">{r.label}</dt>
                  <dd className="text-sm">{(release[r.key] as { name: string } | null)?.name ?? "—"}</dd>
                </div>
              ))}
              <div>
                <dt className="text-xs text-slate-500">Group / site</dt>
                <dd className="text-sm">{[release.group?.name, release.site?.name].filter(Boolean).join(" / ") || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Services affected</dt>
                <dd className="text-sm">{release.servicesAffected ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Release type</dt>
                <dd className="text-sm">{release.type?.name ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Impact / urgency</dt>
                <dd className="text-sm">{[release.impact?.name, release.urgency?.name].filter(Boolean).join(" / ") || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Category</dt>
                <dd className="text-sm">{[release.category?.name, release.subCategory?.name, release.item?.name].filter(Boolean).join(" › ") || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Reason for change</dt>
                <dd className="text-sm">{release.reason?.name ?? "—"}</dd>
              </div>
            </dl>
          </Card>
        </div>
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
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Link href={`/releases/${parent.number}`} className="text-indigo-700 hover:underline">
              {releasePrefix}
              {parent.number} {parent.title}
            </Link>
            <Badge color={parent.status.color}>{parent.status.name}</Badge>
            {canEdit ? <ConfirmButton action={removeParentReleaseAction.bind(null, releaseId)} label="Remove" variant="ghost" /> : null}
          </p>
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
async function RequestsTab({ releaseId, user }: { releaseId: string; user: ScopedUser }) {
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
    <Table head={["Request", "Subject", "Status"]} empty="No requests are associated with this release. Add one from a request's Associations panel.">
      {links.map((l) => (
        <tr key={l.requestId}>
          <Td className="whitespace-nowrap">
            <Link href={`/requests/${l.request.number}`} className="text-indigo-700 hover:underline">
              {formatRef(l.request, settings)}
            </Link>
          </Td>
          <Td>{l.request.subject}</Td>
          <Td>
            <Badge color={l.request.status.color}>{l.request.status.name}</Badge>
          </Td>
        </tr>
      ))}
    </Table>
  );
}
