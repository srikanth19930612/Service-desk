import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CustomFieldValues } from "@/components/custom-field-inputs";
import { AnswerList } from "@/components/question-fields";
import { TemplatePicker } from "@/components/template-picker";
import { Card, Field, Select, Textarea } from "@/components/ui";
import type { RequestOptions } from "@/lib/requests/options";
import { parseValues } from "@/lib/requests/custom-fields";
import type { FilledTemplate } from "@/lib/requests/response-templates";
import { db } from "@/lib/db";
import { searchSolutions, solutionRef, type SolutionViewer } from "@/lib/solutions/service";
import { applySolution, resolveRequest } from "../actions";
import type { RequestDetail } from "../detail-data";
import { AcknowledgeBox } from "@/components/acknowledge-box";
import { getSetting } from "@/lib/settings";

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm">{value || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

export async function DetailsTab({
  request,
  options,
  canEdit,
  canClose,
  solutionQuery,
  canWriteSolution,
  resolutionTemplates = [],
  solutionViewer,
}: {
  /** Who is looking: solutions shared with other groups are left out. */
  solutionViewer?: SolutionViewer;
  request: RequestDetail;
  options: RequestOptions;
  canEdit: boolean;
  canClose: boolean;
  solutionQuery: string;
  canWriteSolution: boolean;
  resolutionTemplates?: FilledTemplate[];
}) {
  const completed = request.status.statusType === "COMPLETED";
  const askAcknowledgement = (await getSetting("closureRules")).request.confirmAcknowledgement;
  const [found, linked, customDefs] = await Promise.all([
    solutionQuery ? searchSolutions({ q: solutionQuery, status: "APPROVED", limit: 5, viewer: solutionViewer }) : null,
    db.requestSolution.findMany({
      where: { requestId: request.id },
      include: { solution: { select: { number: true, title: true } } },
    }),
    db.customField.findMany({ orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  return (
    <div className="space-y-6">
      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-3">
          <Item label="Request type" value={request.requestType?.name} />
          <Item label="Template" value={request.template?.name} />
          <Item label="Mode" value={request.mode?.name} />
          <Item label="Level" value={request.level?.name} />
          <Item label="Impact" value={request.impact?.name} />
          <Item label="Urgency" value={request.urgency?.name} />
          <Item label="Category" value={request.category?.name} />
          <Item label="Sub category" value={request.subCategory?.name} />
          <Item label="Item" value={request.item?.name} />
          <Item label="Site" value={request.site?.name} />
          <Item label="Department" value={request.department?.name} />
          <Item label="Group" value={request.group?.name} />
          <Item label="Emails to notify" value={request.emailsToNotify.join(", ")} />
          <Item label="Closure code" value={request.closureCode?.name} />
          <Item label="Approval" value={request.approvalStatus.replace("_", " ").toLowerCase()} />
        </dl>
        {request.impactDetails ? (
          <div className="mt-4">
            <Item label="Impact details" value={<span className="whitespace-pre-wrap">{request.impactDetails}</span>} />
          </div>
        ) : null}
        {request.closureComments ? (
          <div className="mt-4">
            <Item label="Closure comments" value={<span className="whitespace-pre-wrap">{request.closureComments}</span>} />
          </div>
        ) : null}
      </Card>

      {Object.keys(parseValues(request.customFields)).length ? (
        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Additional fields</h2>
          <CustomFieldValues defs={customDefs} values={parseValues(request.customFields)} />
        </Card>
      ) : null}

      {Array.isArray(request.answers) && request.answers.length ? (
        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Requester answers</h2>
          <AnswerList answers={request.answers} />
        </Card>
      ) : null}

      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Resolution</h2>
        {canEdit && !completed ? (
          <ActionForm action={resolveRequest.bind(null, request.id)} submitLabel="Apply" className="space-y-3">
            <TemplatePicker target="resolution" templates={resolutionTemplates} label="Insert resolution template" />
            <Field label="Resolution" name="resolution">
              <Textarea name="resolution" rows={5} defaultValue={request.resolution ?? ""} />
              <FieldError name="resolution" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Action" name="target">
                <Select
                  name="target"
                  options={[
                    { value: "save", label: "Save resolution only" },
                    ...(canClose
                      ? [
                          { value: "resolved", label: "Mark resolved (requester can reopen)" },
                          { value: "closed", label: "Close" },
                        ]
                      : []),
                  ]}
                  defaultValue={canClose ? "resolved" : "save"}
                />
              </Field>
              {canClose ? (
                <Field label="Closure code" name="closureCodeId">
                  <Select name="closureCodeId" options={options.closureCode} placeholder="— None —" defaultValue={request.closureCodeId ?? ""} />
                  <FieldError name="closureCodeId" />
                </Field>
              ) : null}
            </div>
            {canClose ? (
              <Field label="Closure comments" name="closureComments">
                <Textarea name="closureComments" rows={2} defaultValue={request.closureComments ?? ""} />
              </Field>
            ) : null}
            {canClose ? <AcknowledgeBox show={askAcknowledgement} id="resolve-ack" /> : null}
            <FieldError name="statusId" />
            <FieldError name="categoryId" />
            <FieldError name="closureComments" />
          </ActionForm>
        ) : (
          <p className="text-sm whitespace-pre-wrap">{request.resolution || "No resolution yet."}</p>
        )}
        {canWriteSolution && request.resolution ? (
          <Link href={`/solutions/new?fromRequest=${request.number}`} className="mt-3 inline-block text-sm text-indigo-700 hover:underline">
            Save this resolution as a solution
          </Link>
        ) : null}
      </Card>

      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Knowledge base</h2>
        {linked.length ? (
          <ul className="mb-3 space-y-1 text-sm">
            {linked.map((l) => (
              <li key={l.solutionId}>
                <Link href={`/solutions/${l.solution.number}`} className="text-indigo-700 hover:underline">
                  {solutionRef(l.solution.number)} {l.solution.title}
                </Link>{" "}
                <span className="text-xs text-slate-400">({l.relation === "CREATED" ? "written from this request" : "used to resolve"})</span>
              </li>
            ))}
          </ul>
        ) : null}
        <form className="flex gap-2">
          <input type="hidden" name="tab" value="details" />
          <input
            name="sq"
            defaultValue={solutionQuery || request.subject}
            aria-label="Search solutions"
            className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          />
          <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search solutions</button>
        </form>
        {found ? (
          found.hits.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No published solutions match.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {found.hits.map((h) => (
                <li key={h.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0">
                    <Link href={`/solutions/${h.number}`} className="font-medium text-indigo-700 hover:underline">
                      {solutionRef(h.number)} {h.title}
                    </Link>
                    {h.isPublic ? null : <span className="ml-2 text-xs text-amber-700">Internal: not shown to the requester</span>}
                    <p className="line-clamp-2 text-slate-600">{h.snippet}</p>
                  </div>
                  {canEdit && !completed ? <ConfirmButton
                      action={applySolution.bind(null, request.id, h.id)}
                      label={h.isPublic ? "Use this" : "Link only"}
                      variant="secondary"
                    /> : null}
                </li>
              ))}
            </ul>
          )
        ) : null}
      </Card>
    </div>
  );
}
