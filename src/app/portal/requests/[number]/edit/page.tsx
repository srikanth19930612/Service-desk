// The requester edits an open request of their own (when the portal allows it for its kind):
// the template's requester view says which fields they see, which they may change and which
// only show; the request's dates show too, never to be set here.
import { notFound, redirect } from "next/navigation";
import { RequestFields } from "@/app/(console)/requests/request-fields";
import { ActionForm, FormMessages, OverwriteBox, SubmitButton } from "@/components/action-form";
import { portalSeenMark, seenMark, SEEN_FIELD } from "@/lib/edit-collisions";
import { FormRulesRunner } from "@/components/form-rules-runner";
import { FormFooter, FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { mayEditOwn, portalRequestWhere } from "@/lib/portal";
import { recordNumber } from "@/lib/record-number";
import { formFieldProps, formFieldsFor, parseValues, portalFormDefs, templateOverrides } from "@/lib/requests/custom-fields";
import { parseFieldConfig } from "@/lib/requests/form-fields";
import { placedCustomKeys, requesterEditable, requesterFieldConfig, requesterLayoutOf, requesterShown, storedByField } from "@/lib/requests/form-layout";
import { formRulesForPage } from "@/lib/requests/form-rules-page";
import { loadRequesterOptions, suggestedPriorities } from "@/lib/requests/options";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { fileRulesText } from "@/lib/upload-limits";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { QuestionFields } from "@/components/question-fields";
import { parseQuestions, type Answer } from "@/lib/requests/catalog";
import { portalEdit } from "../../../actions";

/** The request's fields the requester view can show, as the form reads them. */
const FIELDS = [
  "requestTypeId", "statusId", "modeId", "levelId", "impactId", "impactDetails", "urgencyId", "priorityId", "siteId", "categoryId", "subCategoryId", "itemId", "groupId", "technicianId", "subject", "description",
] as const;

export default async function PortalEditRequestPage({ params }: PageProps<"/portal/requests/[number]/edit">) {
  const user = await requireUser();
  const number = recordNumber((await params).number);
  if (!number) notFound();
  const found = await db.request.findFirst({ where: { AND: [portalRequestWhere(user.id), { number }] }, select: { id: true } });
  if (!found) notFound();
  // Phase 276: what this page has seen, taken before the request is read (a change landing in
  // between counts as not seen, so it only asks), as the console's edit page does.
  const seen = await seenMark("Request", found.id);
  const request = await db.request.findFirst({
    where: { AND: [portalRequestWhere(user.id), { number }] },
    include: { status: true, template: { select: { requesterLayout: true, fieldConfig: true, questions: true } }, attachments: { where: { commentId: null, slot: null }, select: { fileName: true } } },
  });
  if (!request) notFound();
  const back = `/portal/requests/${number}`;
  const [settings, portal, portalDefs] = await Promise.all([
    getSetting("requests"),
    getSetting("portal"),
    db.customField.findMany({ where: { isActive: true, showInPortal: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  // Only an open request, and only when the portal lets requesters edit this kind (the action checks the same).
  if (request.status.statusType === "COMPLETED" || !mayEditOwn(portal.editOwn, request.kind)) redirect(back);

  const layout = requesterLayoutOf(request.template?.requesterLayout);
  const config = requesterFieldConfig(parseFieldConfig(request.template?.fieldConfig), layout, storedByField(request, parseValues(request.customFields)));
  const customDefs = portalFormDefs(portalDefs, placedCustomKeys(layout));
  const current = Object.fromEntries(FIELDS.map((k) => [k, request[k]])) as Record<(typeof FIELDS)[number], string | null>;
  // A read-only field shows the request's own value; an editable one offers its list.
  const ids = Object.fromEntries(Object.entries(current).filter(([k, v]) => k.endsWith("Id") && v));
  const options = await loadRequesterOptions(requesterShown(layout), { editable: requesterEditable(layout), defaults: ids, siteFor: [user.id, request.requesterId] });
  const priorities = await suggestedPriorities(requesterEditable(layout), config);
  const formRules = await formRulesForPage(request.kind, request.templateId, config, customDefs);
  // The service's questions with the answers given, to change.
  const questions = parseQuestions(request.template?.questions);
  const answered = Object.fromEntries((Array.isArray(request.answers) ? (request.answers as Answer[]) : []).map((a) => [a.id, a.value]));
  const tz = viewerTimeZone();
  const when = (d: Date | null) => (d ? formatDateTime(d, tz) : null);
  const dates = {
    createdAt: when(request.createdAt) ?? "",
    resolutionDueAt: when(request.resolutionDueAt) ?? "",
    responseDueAt: when(request.responseDueAt) ?? "",
    firstRespondedAt: when(request.firstRespondedAt),
    completedAt: when(request.resolvedAt ?? request.closedAt),
  };

  return (
    <FormScreen title={`Edit ${formatRef(request, settings)}`} subtitle={request.subject} back={back}>
      <ActionForm action={portalEdit.bind(null, request.id)} className="sd-form space-y-6" hideSubmit hideMessages>
        <RequestFields
          options={options}
          values={{ ...current, descriptionHtml: request.descriptionHtml, emailsToNotify: request.emailsToNotify }}
          config={config}
          requester={null}
          showAttachments
          fileHint={fileRulesText(await getSetting("fileRules"))}
          layout={layout}
          readOnly={layout.readOnly}
          audience="portal"
          kind={request.kind}
          priorities={priorities}
          customFields={{ fields: formFieldProps(formFieldsFor(customDefs, "portal", templateOverrides(config))), values: parseValues(request.customFields) }}
          dates={dates}
          questions={<QuestionFields questions={questions} values={answered} />}
          additional={request.attachments.length ? <p className="text-[0.8667rem] text-sd-muted">Already attached: {request.attachments.map((a) => a.fileName).join(", ")}. Files added here join them.</p> : undefined}
        />
        <FormRulesRunner rules={formRules.rules} base={formRules.base} />
        {/* Phase 276: so a save does not put back changes made after this page was drawn. The box's
            link is the portal's own request page: a requester cannot open the console. */}
        {/* Phase 331: sealed, so the page source does not tell the requester when the request last changed. */}
        <input type="hidden" name={SEEN_FIELD} value={portalSeenMark(seen)} />
        <OverwriteBox href={back} />
        <FormMessages />
        <FormFooter>
          <SubmitButton label="Save changes" />
          <ButtonLink href={back} variant="secondary">
            Cancel
          </ButtonLink>
        </FormFooter>
      </ActionForm>
    </FormScreen>
  );
}
