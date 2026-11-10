import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input } from "@/components/ui";
import { can, type CurrentUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { problemWhereFor } from "@/lib/problems/scope";
import { getSetting } from "@/lib/settings";
import { linkProblemFromRequest, unlinkProblemFromRequest } from "../../problems/actions";

/** Console only: the problem behind this request, and its workaround when it is a known error. */
export async function ProblemCard({ request, user, canEdit }: { request: { id: string; number: number; problemId: string | null }; user: CurrentUser; canEdit: boolean }) {
  const scope = problemWhereFor(user, "view");
  if (!scope) return null;
  const [problem, settings] = await Promise.all([
    request.problemId ? db.problem.findFirst({ where: { AND: [scope, { id: request.problemId }] } }) : null,
    getSetting("itsm"),
  ]);
  return (
    <Card className="p-4">
      <h2 className="mb-3 font-semibold">Problem</h2>
      {problem ? (
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/problems/${problem.number}`} className="font-medium text-indigo-700 hover:underline">
              {settings.problemPrefix}
              {problem.number} {problem.title}
            </Link>
            <Badge color={PROBLEM_STATUS_LABEL[problem.status].color}>{PROBLEM_STATUS_LABEL[problem.status].label}</Badge>
            {problem.knownError ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">Known error</span> : null}
            {canEdit ? <ConfirmButton action={unlinkProblemFromRequest.bind(null, request.id)} label="Unlink" variant="ghost" /> : null}
          </div>
          {problem.workaround ? (
            <div className="rounded-md bg-amber-50 p-3" data-testid="problem-workaround">
              <div className="mb-1 font-medium text-amber-900">Workaround</div>
              <p className="whitespace-pre-wrap text-amber-900">{problem.workaround}</p>
            </div>
          ) : null}
        </div>
      ) : request.problemId ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          Linked to a problem you cannot see (it may be in the trash).
          {canEdit ? <ConfirmButton action={unlinkProblemFromRequest.bind(null, request.id)} label="Unlink" variant="ghost" /> : null}
        </div>
      ) : canEdit ? (
        <div className="space-y-3">
          <ActionForm action={linkProblemFromRequest.bind(null, request.id)} submitLabel="Link to problem" className="flex flex-wrap items-end gap-3">
            <Field label="Problem number" name="problem">
              <Input name="problem" placeholder={`${settings.problemPrefix}1`} className="w-40" />
              <FieldError name="problem" />
            </Field>
          </ActionForm>
          {can(user, "problems", "create") ? (
            <Link href={`/problems/new?fromRequest=${request.number}`} className="inline-block text-sm text-indigo-700 hover:underline">
              Create a problem from this request
            </Link>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-slate-500">Not linked to a problem.</p>
      )}
    </Card>
  );
}

/** Console only: changes linked to this request. */
export async function ChangesCard({ request, user }: { request: { id: string; number: number }; user: CurrentUser }) {
  const scope = changeWhereFor(user, "view");
  if (!scope) return null;
  const [links, settings] = await Promise.all([
    db.changeRequestLink.findMany({
      where: { requestId: request.id, change: scope },
      include: { change: { include: { status: { select: { name: true, color: true } } } } },
      orderBy: { createdAt: "desc" },
    }),
    getSetting("itsm"),
  ]);
  return (
    <Card className="p-4">
      <h2 className="mb-3 font-semibold">Changes</h2>
      {links.length ? (
        <ul className="mb-3 space-y-1 text-sm">
          {links.map((l) => (
            <li key={l.changeId} className="flex flex-wrap items-center gap-2">
              <Link href={`/changes/${l.change.number}`} className="text-indigo-700 hover:underline">
                {settings.changePrefix}
                {l.change.number} {l.change.title}
              </Link>
              <Badge color={l.change.status.color}>{l.change.status.name}</Badge>
              <span className="text-xs text-slate-400">({l.relation === "INITIATED" ? "started by this request" : "caused this request"})</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-sm text-slate-500">No changes linked.</p>
      )}
      {can(user, "changes", "create") ? (
        <Link href={`/changes/new?fromRequest=${request.number}`} className="text-sm text-indigo-700 hover:underline">
          Raise a change for this request
        </Link>
      ) : null}
    </Card>
  );
}
