import { ReminderForm, ReminderList } from "@/components/reminders";
import { myReminders } from "@/lib/reminders";
import { trackView } from "@/lib/recent";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Checkbox, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { CiLinksPanel } from "@/components/ci-links";
import { HistoryTab, NotesTab, TasksTab, TimeTab } from "@/components/work-tabs";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";
import { loadProblemOptions } from "@/lib/problems/options";
import { problemWhereFor } from "@/lib/problems/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor, type ScopedUser } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { linkRequestToProblem, pickUpProblem, restoreProblemAction, saveSection, trashProblemAction, unlinkRequestFromProblem } from "../actions";
import { RecordFieldValues } from "@/components/record-field-inputs";

const TABS = [
  ["details", "Details"],
  ["analysis", "Analysis"],
  ["solution", "Solution"],
  ["requests", "Requests"],
  ["cis", "CIs"],
  ["tasks", "Tasks"],
  ["notes", "Notes"],
  ["time", "Time spent"],
  ["history", "History"],
] as const;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm">{children || "—"}</dd>
    </div>
  );
}

export default async function ProblemPage({ params, searchParams }: PageProps<"/problems/[number]">) {
  const user = await requireUser();
  const number = Number((await params).number);
  const tab = String((await searchParams).tab ?? "details");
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
  } as const;
  let problem = await db.problem.findFirst({ where: { AND: [scope, { number }] }, include });
  // Trashed problems are visible to people who may restore them.
  const deleteScope = problemWhereFor(user, "delete");
  if (!problem && deleteScope) problem = await db.problem.findFirst({ where: { ...deleteScope, isDeleted: true, number }, include });
  if (!problem) notFound();
  await trackView(user.id, "Problem", problem.id);

  const editScope = problemWhereFor(user, "edit");
  const [settings, requestSettings, options, canEditRow, reminders] = await Promise.all([
    getSetting("itsm"),
    getSetting("requests"),
    loadProblemOptions(),
    editScope ? db.problem.count({ where: { AND: [editScope, { id: problem.id }] } }) : 0,
    myReminders(user.id, { problemId: problem.id, take: 20 }),
  ]);
  const canEdit = canEditRow > 0;
  const canClose = can(user, "problems", "close");
  const ref = `${settings.problemPrefix}${problem.number}`;
  const owner = { kind: "problem" as const, id: problem.id };
  const status = PROBLEM_STATUS_LABEL[problem.status];

  return (
    <div className="space-y-4">
      <Link href="/problems" className="text-sm text-indigo-700 hover:underline">
        ← Problems
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className="font-medium">{ref}</span>
            <Badge color={status.color}>{status.label}</Badge>
            {problem.priority ? <Badge color={problem.priority.color}>{problem.priority.name}</Badge> : null}
            {problem.knownError ? <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Known error</span> : null}
            {problem.isDeleted ? <Badge color="#dc2626">In trash</Badge> : null}
          </div>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">{problem.title}</h1>
          <p className="text-sm text-slate-500">
            Reported by {problem.reportedBy?.name ?? "unknown"} on {formatDateTime(problem.createdAt)}
            {problem.technician ? ` · assigned to ${problem.technician.name}` : " · unassigned"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {problem.isDeleted ? (
            <ConfirmButton action={restoreProblemAction.bind(null, problem.id)} label="Restore" />
          ) : (
            <>
              {canEdit ? (
                <ButtonLink href={`/problems/${number}/edit`} variant="secondary">
                  Edit
                </ButtonLink>
              ) : null}
              {canEdit && problem.technicianId !== user.id && can(user, "problems", "assign") ? (
                <ConfirmButton action={pickUpProblem.bind(null, problem.id)} label="Pick up" />
              ) : null}
              {deleteScope ? <ConfirmButton action={trashProblemAction.bind(null, problem.id)} label="Move to trash" variant="ghost" confirm="Move this problem to the trash?" /> : null}
              <Link href={`/print/problems/${number}`} target="_blank" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
                Print
              </Link>
              <details className="relative">
                <summary className="cursor-pointer list-none rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                  Reminders{reminders.length ? ` · ${reminders.length}` : ""}
                </summary>
                <div className="absolute right-0 z-20 mt-1 w-[min(20rem,calc(100vw-2rem))] space-y-3 rounded-md border border-slate-200 bg-white p-3 shadow-lg">
                  <ReminderForm problemId={problem.id} idPrefix="problem-reminder" defaultNote="Follow up" />
                  {reminders.length ? <ReminderList rows={reminders} settings={requestSettings} showRequest={false} /> : null}
                </div>
              </details>
            </>
          )}
        </div>
      </div>

      <RecordFieldValues module="PROBLEM" values={problem.customFields} />
      <nav className="flex flex-wrap gap-1 border-b border-slate-200 text-sm" aria-label="Problem sections">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/problems/${number}?tab=${key}`}
            className={`-mb-px border-b-2 px-3 py-2 ${tab === key ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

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
      ) : tab === "requests" ? (
        <RequestsTab problemId={problem.id} canEdit={canEdit} prefixes={requestSettings} userScope={user} />
      ) : tab === "cis" ? (
        <CiLinksPanel kind="problem" ownerId={problem.id} canEdit={canEdit} user={user} showImpact />
      ) : tab === "tasks" ? (
        <TasksTab owner={owner} canEdit={canEdit} technicians={options.technician} />
      ) : tab === "notes" ? (
        <NotesTab owner={owner} userId={user.id} canEdit={canEdit} />
      ) : tab === "time" ? (
        <TimeTab owner={owner} userId={user.id} canEdit={canEdit} types={options.worklogType} />
      ) : tab === "history" ? (
        <HistoryTab owner={owner} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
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
          <Card className="p-5">
            <dl className="grid gap-3">
              <Row label="Group">{problem.group?.name}</Row>
              <Row label="Technician">{problem.technician?.name}</Row>
              <Row label="Site">{problem.site?.name}</Row>
              <Row label="Impact">{problem.impact?.name}</Row>
              <Row label="Urgency">{problem.urgency?.name}</Row>
              <Row label="Category">{[problem.category?.name, problem.subCategory?.name, problem.item?.name].filter(Boolean).join(" › ")}</Row>
              <Row label="Services affected">{problem.servicesAffected}</Row>
              <Row label="Due by">{problem.dueAt ? formatDateTime(problem.dueAt) : null}</Row>
              <Row label="Resolved">{problem.resolvedAt ? formatDateTime(problem.resolvedAt) : null}</Row>
              <Row label="Closed">{problem.closedAt ? formatDateTime(problem.closedAt) : null}</Row>
              <Row label="Closure code">{problem.closureCode?.name}</Row>
            </dl>
          </Card>
        </div>
      )}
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
