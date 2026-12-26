import { notFound } from "next/navigation";
import { ActionForm, FormMessages, OverwriteBox, SubmitButton } from "@/components/action-form";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";
import { formLayoutOf } from "@/lib/requests/form-layout";
import { FormRulesRunner } from "@/components/form-rules-runner";
import { FormFooter, FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formFieldProps, formFieldsFor, parseValues, templateOverrides } from "@/lib/requests/custom-fields";
import { formRulesForPage } from "@/lib/requests/form-rules-page";
import { parseFieldConfig } from "@/lib/requests/form-fields";
import { limitStatusChoices } from "@/lib/requests/life-cycle";
import { loadRequestOptions } from "@/lib/requests/options";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { updateRequestAction } from "../../form-actions";
import { RequestFields } from "../../request-fields";
import { AcknowledgeBox } from "@/components/acknowledge-box";
import { recordNumber } from "@/lib/record-number";
import { serviceSlaOptions } from "@/lib/requests/options";
import { toLocalInput } from "@/lib/local-time";
import { formatDateTime, viewerTimeZone } from "@/lib/time";

export default async function EditRequestPage({ params }: PageProps<"/requests/[number]/edit">) {
  const user = await requireUser();
  const number = recordNumber((await params).number) ?? 0;
  const scope = requestWhereFor(user, "edit");
  if (!scope || !Number.isInteger(number)) notFound();
  const found = await db.request.findFirst({ where: { AND: [scope, { number }] }, select: { id: true } });
  if (!found) notFound();
  // Taken before the request is read: a change landing in between counts as not seen (it only asks).
  const seen = await seenMark("Request", found.id);
  const request = await db.request.findFirst({
    where: { AND: [scope, { number }] },
    include: { requester: { select: { id: true, name: true, email: true } }, template: true },
  });
  if (!request) notFound();
  const [allOptions, settings, customDefs] = await Promise.all([
    loadRequestOptions(),
    getSetting("requests"),
    db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  const options = { ...allOptions, status: await limitStatusChoices(db, allOptions.status, request, user.id) };
  const ref = formatRef(request, settings);
  // When editing, the template only hides fields; nothing is pre-filled.
  const config = parseFieldConfig(request.template?.fieldConfig);
  const formRules = await formRulesForPage(request.kind, request.templateId, config, customDefs);
  const values = Object.fromEntries(Object.entries(request).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : (v as string | string[] | null)]));
  const back = `/requests/${number}`;
  // The request's dates, where the form layout puts them: three to set by hand, two only shown.
  const tz = viewerTimeZone();
  const completedAt = request.resolvedAt ?? request.closedAt;
  const dates = {
    createdAt: toLocalInput(request.createdAt, tz),
    resolutionDueAt: toLocalInput(request.resolutionDueAt, tz),
    responseDueAt: toLocalInput(request.responseDueAt, tz),
    firstRespondedAt: request.firstRespondedAt ? formatDateTime(request.firstRespondedAt, tz) : null,
    completedAt: completedAt ? formatDateTime(completedAt, tz) : null,
  };

  return (
    <FormScreen title={`Edit ${ref}`} subtitle={request.subject} back={back}>
      <ActionForm action={updateRequestAction.bind(null, request.id)} className="sd-form space-y-6" hideSubmit hideMessages>
        <RequestFields
          options={options}
          kind={request.kind}
          values={{ ...values, slaId: request.slaChosen ? request.slaId : null }}
          config={config}
          requester={request.requester}
          showAttachments={false}
          slaOptions={request.kind === "SERVICE_REQUEST" ? await serviceSlaOptions(request.siteId) : undefined}
          layout={formLayoutOf(request.template?.formLayout)}
          customFields={{ fields: formFieldProps(formFieldsFor(customDefs, "console", templateOverrides(config))), values: parseValues(request.customFields) }}
          dates={dates}
        />
        <FormRulesRunner rules={formRules.rules} base={formRules.base} />
        <AcknowledgeBox show={(await getSetting("closureRules")).request.confirmAcknowledgement} id="edit-ack" />
        {/* Phase 273: what this page has seen, so a save does not put back changes made after it. */}
        <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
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
