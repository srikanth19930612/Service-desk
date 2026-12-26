import { Shield } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, ConfirmButton, FieldError, OverwriteBox } from "@/components/action-form";
import { AsDrawn } from "@/components/as-drawn";
import { SEEN_FIELD } from "@/lib/edit-collisions";
import { DetailRow, DetailSection } from "@/components/screens";
import { TemplatePicker } from "@/components/template-picker";
import { Card, Field, Select, Textarea } from "@/components/ui";
import type { RequestOptions } from "@/lib/requests/options";
import { formatCustomValue, parseValues } from "@/lib/requests/custom-fields";
import type { FilledTemplate } from "@/lib/requests/response-templates";
import { db } from "@/lib/db";
import { recordFieldDefs } from "@/lib/record-fields";
import { searchSolutions, solutionRef, type SolutionViewer } from "@/lib/solutions/service";
import { addRcaAction, applySolution, resolveRequest, updateResourcesAction } from "../actions";
import { QuestionFields } from "@/components/question-fields";
import { parseQuestions } from "@/lib/requests/catalog";
import type { RequestDetail } from "../detail-data";
import { AcknowledgeBox } from "@/components/acknowledge-box";
import { getSetting } from "@/lib/settings";
import { rcaMissing, RCA_SLOT } from "@/lib/requests/rca";
import { cookies } from "next/headers";
import { HideEmptyFields } from "@/components/hide-empty-fields";
import { HIDE_EMPTY_COOKIE } from "@/lib/hide-empty";
import { RichText } from "@/components/rich-text";
import { RichTextEditor } from "@/components/rich-text-editor";
import { editorHtml } from "@/lib/rich-text/text";
import { ResolutionExtras } from "./resolution-extras";
import { resolutionStatusChoices } from "@/lib/requests/resolution-status";

/** A row that takes both columns of a DetailSection (long text). */
function WideRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sm:col-span-2">
      <DetailRow label={label}>{children}</DetailRow>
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
  seen,
}: {
  /** The request's newest history entry when the page was drawn (Phase 328: the resources form sends it; Phase 397: the Resolution form too). */
  seen?: Date;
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
  const solutionSettings = await getSetting("solutions");
  const solPrefix = solutionSettings.prefix;
  const completed = request.status.statusType === "COMPLETED";
  const statusChoice = resolutionStatusChoices(options.status, request.statusId, canClose);
  const askAcknowledgement = (await getSetting("closureRules")).request.confirmAcknowledgement;
  const reports = request.attachments.filter((a) => a.slot === RCA_SLOT);
  const rcaWanted = await rcaMissing(db, request);
  const [found, linked, customDefs, userDefs] = await Promise.all([
    solutionQuery ? searchSolutions({ q: solutionQuery, status: solutionSettings.approvedOnlySuggestions ? "APPROVED" : undefined, limit: 5, viewer: solutionViewer }) : null,
    db.requestSolution.findMany({
      where: { requestId: request.id },
      include: { solution: { select: { number: true, title: true } } },
    }),
    db.customField.findMany({ orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    recordFieldDefs("USER"),
  ]);
  const requester = request.requester;
  // The requester's own additional fields (Setup > additional fields for users), when set.
  const userValues = parseValues(requester.customFields);
  const userFields = userDefs.map((d) => ({ d, text: formatCustomValue(d, userValues[d.key]) })).filter((x) => x.text);
  const values = parseValues(request.customFields);
  const customFields = customDefs.map((d) => ({ d, text: formatCustomValue(d, values[d.key]) })).filter((x) => x.text);
  const answers = Array.isArray(request.answers) ? (request.answers as { id: string; label: string; value: string }[]) : [];
  // A service request's resources (its template's questions) can be changed while it is open.
  const questions = request.kind === "SERVICE_REQUEST" ? parseQuestions(request.template?.questions) : [];
  const canChangeResources = canEdit && questions.length > 0 && request.status.statusType !== "COMPLETED" && !request.archivedAt;
  const hideEmpty = (await cookies()).get(HIDE_EMPTY_COOKIE)?.value === "1";

  return (
    <div className="space-y-6">
      <HideEmptyFields initial={hideEmpty}>
      <div className="space-y-4">
        <DetailSection title="Requester">
          <DetailRow label="Name">
            <span className="inline-flex items-center gap-1.5">
              {requester.name}
              {requester.isVip ? (
                <span className="inline-flex items-center gap-1 text-[0.8rem] font-medium text-sd-text">
                  <Shield className="h-3.5 w-3.5 fill-violet-600 text-violet-600" aria-hidden />
                  VIP
                </span>
              ) : null}
            </span>
          </DetailRow>
          <DetailRow label="Email">
            <a href={`mailto:${requester.email}`} className="text-indigo-700 hover:underline">
              {requester.email}
            </a>
          </DetailRow>
          <DetailRow label="Phone">{[requester.phone, requester.mobile].filter(Boolean).join(", ") || null}</DetailRow>
          <DetailRow label="Job title">{requester.jobTitle}</DetailRow>
          <DetailRow label="Department / site">{[requester.department?.name, requester.site?.name].filter(Boolean).join(" / ") || null}</DetailRow>
          {userFields.map(({ d, text }) => (
            <DetailRow key={d.key} label={d.label}>
              <span className="whitespace-pre-wrap">{text}</span>
            </DetailRow>
          ))}
          <div className="sm:col-span-2">
            <Link href={`/requests?view=all&q=${encodeURIComponent(requester.email)}`} className="text-[0.8667rem] text-indigo-700 hover:underline">
              Previous requests
            </Link>
          </div>
        </DetailSection>

        <DetailSection title="Details">
          <DetailRow label="Request type">{request.requestType?.name}</DetailRow>
          <DetailRow label="Template">{request.template?.name}</DetailRow>
          <DetailRow label="Category">{[request.category?.name, request.subCategory?.name, request.item?.name].filter(Boolean).join(" › ") || null}</DetailRow>
          <DetailRow label="Mode">{request.mode?.name}</DetailRow>
          <DetailRow label="Level">{request.level?.name}</DetailRow>
          <DetailRow label="Impact">{request.impact?.name}</DetailRow>
          <DetailRow label="Urgency">{request.urgency?.name}</DetailRow>
          <DetailRow label="Customer">{request.customer?.name}</DetailRow>
          {/* Phase 423: the service contract in force for the customer and site when the request was made. */}
          <DetailRow label="Service contract">
            {request.serviceContract ? (
              <Link href={`/service-contracts/${request.serviceContract.id}`} className="text-indigo-700 hover:underline" data-request-contract>
                SC-{request.serviceContract.number} {request.serviceContract.name}
              </Link>
            ) : null}
          </DetailRow>
          <DetailRow label="Site">{request.site?.name}</DetailRow>
          <DetailRow label="Department">{request.department?.name}</DetailRow>
          <DetailRow label="Group">{request.group?.name}</DetailRow>
          <DetailRow label="Emails to notify">{request.emailsToNotify.join(", ") || null}</DetailRow>
          {/* Raised by email: where the email went, which To and Cc conditions test. */}
          {request.emailTo.length ? <DetailRow label="Emailed to">{request.emailTo.join(", ")}</DetailRow> : null}
          {request.emailCc.length ? <DetailRow label="Email copied to">{request.emailCc.join(", ")}</DetailRow> : null}
          <DetailRow label="Closure code">{request.closureCode?.name}</DetailRow>
          <DetailRow label="Approval">{request.approvalStatus.replace("_", " ").toLowerCase()}</DetailRow>
          {request.impactDetails ? (
            <WideRow label="Impact details">
              <span className="whitespace-pre-wrap">{request.impactDetails}</span>
            </WideRow>
          ) : null}
          {request.closureComments ? (
            <WideRow label="Closure comments">
              <span className="whitespace-pre-wrap">{request.closureComments}</span>
            </WideRow>
          ) : null}
        </DetailSection>

        {customFields.length ? (
          <DetailSection title="Additional fields">
            {customFields.map(({ d, text }) => (
              <DetailRow key={d.key} label={d.label}>
                <span className="whitespace-pre-wrap">{text}</span>
              </DetailRow>
            ))}
          </DetailSection>
        ) : null}

        {answers.length ? (
          <DetailSection title="Requester answers">
            {answers.map((a) => (
              <DetailRow key={a.id} label={a.label}>
                <span className="whitespace-pre-wrap">{a.value}</span>
              </DetailRow>
            ))}
          </DetailSection>
        ) : null}
        {canChangeResources ? (
          <details data-item="resources" className="rounded border border-sd-border bg-white p-3">
            <summary className="cursor-pointer text-sm font-medium text-indigo-700">Edit resources</summary>
            <ActionForm action={updateResourcesAction.bind(null, request.id)} submitLabel="Save resources" className="mt-3 space-y-3">
              {/* Phase 328: what the page has seen, so a save does not put back an answer changed since. */}
              {seen ? <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} /> : null}
              <QuestionFields questions={questions} values={Object.fromEntries(answers.map((a) => [a.id, a.value]))} />
              <OverwriteBox href={`/requests/${request.number}`} />
            </ActionForm>
          </details>
        ) : null}
      </div>
      </HideEmptyFields>

      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Resolution</h2>
        {canEdit && !completed ? (
          <ActionForm action={resolveRequest.bind(null, request.id)} submitLabel="Apply" className="space-y-3">
            {/* Phase 397: what the page has seen, so a save does not replace what someone wrote since. */}
            <AsDrawn name={SEEN_FIELD} mark={seen?.toISOString() ?? ""}>
            <TemplatePicker target="resolution" templates={resolutionTemplates} label="Insert resolution template" />
            <Field label="Resolution" name="resolution">
              <RichTextEditor name="resolution" rows={5} initialHtml={editorHtml(request.resolution, request.resolutionHtml)} />
              <FieldError name="resolution" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              {/* Phase 249: the reference's Request Status, from the statuses the life cycle allows. */}
              <Field label="Request status" name="resolutionStatusId" hint="As now saves the resolution alone. Which completed statuses a requester's reply reopens is set in Request settings (Replies to completed requests).">
                <Select name="resolutionStatusId" options={statusChoice.options} defaultValue={statusChoice.defaultValue} />
                <FieldError name="resolutionStatusId" />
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
            {rcaWanted && canClose ? (
              <Field label="RCA report" name="rcaFile" id="resolution-rca" hint="Needed before this request can be closed. It can wait while the request is only resolved.">
                <input id="resolution-rca" type="file" name="rcaFile" className="block w-full text-sm" />
                <FieldError name="rcaFile" />
              </Field>
            ) : null}
            <FieldError name="statusId" />
            <FieldError name="categoryId" />
            <FieldError name="closureComments" />
            {/* Phase 248: the reference's attachments, worklog and "Save and Add To Solutions". */}
            <ResolutionExtras worklogTypes={options.worklogType} canWriteSolution={canWriteSolution} />
            <OverwriteBox href={`/requests/${request.number}?tab=details`} />
            </AsDrawn>
          </ActionForm>
        ) : (
          request.resolution ? <RichText html={request.resolutionHtml} text={request.resolution} className="text-sm" /> : <p className="text-sm">No resolution yet.</p>
        )}
        {canWriteSolution && request.resolution ? (
          <Link href={`/solutions/new?fromRequest=${request.number}`} className="mt-3 inline-block text-sm text-indigo-700 hover:underline">
            Save this resolution as a solution
          </Link>
        ) : null}
      </Card>

      {/* Phase 450: the report on the cause; the desk's own, never shown on the portal. */}
      {reports.length || rcaWanted ? (
        <Card className="p-4" data-rca>
          <h2 className="mb-1 font-semibold">RCA report</h2>
          <p className="mb-3 text-xs text-slate-500">{rcaWanted ? "This request cannot be closed until the report is uploaded. " : ""}Only the service desk sees it.</p>
          {reports.length ? (
            <ul className="mb-3 space-y-1 text-sm">
              {reports.map((a) => (
                <li key={a.id}>
                  <a href={`/attachments/${a.id}`} className="text-indigo-700 hover:underline">
                    {a.fileName}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {canEdit ? (
            <ActionForm action={addRcaAction.bind(null, request.id)} submitLabel={reports.length ? "Add another file" : "Upload report"} className="space-y-3">
              <Field label="File" name="rcaFile" id="rca-file">
                <input id="rca-file" type="file" name="rcaFile" className="block w-full text-sm" />
                <FieldError name="rcaFile" />
              </Field>
            </ActionForm>
          ) : null}
        </Card>
      ) : null}

      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Knowledge base</h2>
        {linked.length ? (
          <ul className="mb-3 space-y-1 text-sm">
            {linked.map((l) => (
              <li key={l.solutionId}>
                <Link href={`/solutions/${l.solution.number}`} className="text-indigo-700 hover:underline">
                  {solutionRef(l.solution.number, solPrefix)} {l.solution.title}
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
                      {solutionRef(h.number, solPrefix)} {h.title}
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
