import { getSetting } from "@/lib/settings";
import { fileRulesText } from "@/lib/upload-limits";
import { assetWhereFor, oneAssetWhere } from "@/lib/assets/scope";
import { redirect } from "next/navigation";
import { ActionForm, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter, FormScreen } from "@/components/screens";
import { ButtonLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { oneRequestWhere } from "@/lib/requests/scope";
import { formLayoutOf } from "@/lib/requests/form-layout";
import { FormRulesRunner } from "@/components/form-rules-runner";
import { QuestionFields } from "@/components/question-fields";
import { SolutionSuggestions } from "@/components/solution-suggestions";
import { parseQuestions } from "@/lib/requests/catalog";
import { formFieldProps, formFieldsFor, templateOverrides } from "@/lib/requests/custom-fields";
import { formRulesForPage } from "@/lib/requests/form-rules-page";
import { parseDefaults, parseFieldConfig } from "@/lib/requests/form-fields";
import { loadRequestOptions } from "@/lib/requests/options";
import { createRequestAction } from "../form-actions";
import { RequestFields } from "../request-fields";
import { serviceSlaOptions } from "@/lib/requests/options";

export default async function NewRequestPage({ searchParams }: PageProps<"/requests/new">) {
  const user = await requireUser();
  if (!can(user, "requests", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const [options, templates, customDefs] = await Promise.all([
    loadRequestOptions(),
    db.requestTemplate.findMany({ where: { isActive: true }, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  // Raised from an asset's page: the asset's user is the requester and the asset is linked.
  const assetWhere = typeof sp.asset === "string" ? oneAssetWhere(user, "view", sp.asset) : null;
  const fromAsset = assetWhere ? await db.asset.findFirst({ where: assetWhere, select: { id: true, tag: true, name: true, isDeleted: true, user: { select: { id: true, name: true, email: true } } } }) : null;
  const asset = fromAsset && !fromAsset.isDeleted ? fromAsset : null;
  // The assets the person may link, as on the problem form.
  const assetScope = assetWhereFor(user, "view");
  const assetChoices = assetScope ? await db.asset.findMany({ where: assetScope, select: { id: true, tag: true, name: true }, orderBy: { tag: "asc" }, take: 1000 }) : [];
  const template =
    templates.find((t) => t.id === sp.template) ??
    templates.find((t) => t.isDefault && t.kind === "INCIDENT") ??
    templates[0] ??
    null;
  const defaults = parseDefaults(template?.defaults);
  // From Quick incident's "Add more details": what was typed there fills the full form.
  const carried = Object.fromEntries((["subject", "description", "siteId"] as const).flatMap((k) => (typeof sp[k] === "string" && sp[k] ? [[k, String(sp[k]).slice(0, k === "description" ? 50_000 : 250)]] : [])));
  const carriedRequester = typeof sp.requesterId === "string" ? await db.user.findFirst({ where: { id: sp.requesterId, isActive: true }, select: { id: true, name: true, email: true } }) : null;
  // Created from an incident (Actions > Create service request): linked under it once created.
  const fromWhere = typeof sp.from === "string" ? oneRequestWhere(user, "view", sp.from) : null;
  const fromRequest = fromWhere ? await db.request.findFirst({ where: fromWhere, select: { id: true, number: true, kind: true, subject: true } }) : null;
  const kind = template?.kind ?? "INCIDENT";
  const config = parseFieldConfig(template?.fieldConfig);
  const formRules = await formRulesForPage(kind, template?.id ?? null, config, customDefs);

  return (
    <FormScreen
      title={kind === "INCIDENT" ? "New incident" : "New service request"}
      back="/requests"
      template={{
        options: templates.map((t) => ({ id: t.id, name: t.name })),
        current: template?.id,
        keep: asset ? { asset: asset.id } : undefined,
        hint: template?.description || undefined,
      }}
    >
      <ActionForm action={createRequestAction.bind(null, template?.id ?? null, kind)} className="sd-form space-y-6" hideSubmit hideMessages>
        <RequestFields
          key={template?.id ?? "none"}
          options={options}
          kind={kind}
          values={{ ...defaults, ...(asset && !defaults.subject ? { subject: `Issue with ${asset.name} (${asset.tag})` } : {}), ...carried, statusId: defaults.statusId ?? options.status.find((s) => s.systemKey === "open")?.value }}
          config={config}
          requester={asset?.user ?? carriedRequester ?? null}
          showAttachments
          fileHint={fileRulesText(await getSetting("fileRules"))}
          assets={assetChoices.map((a) => ({ value: a.id, label: `${a.tag} · ${a.name}` }))}
          slaOptions={kind === "SERVICE_REQUEST" ? await serviceSlaOptions() : undefined}
          layout={formLayoutOf(template?.formLayout)}
          additional={
            asset || fromRequest ? (
              <div className="space-y-1 text-sm text-slate-600">
                {asset ? (
                  <p>
                    <input type="hidden" name="fromAssetId" value={asset.id} />
                    The asset {asset.tag} {asset.name} will be linked to the request.
                  </p>
                ) : null}
                {fromRequest ? (
                  <p>
                    <input type="hidden" name="fromRequestId" value={fromRequest.id} />
                    Created from {formatRef(fromRequest, await getSetting("requests"))} {fromRequest.subject}: the new request will be linked under it.
                  </p>
                ) : null}
              </div>
            ) : null
          }
          customFields={{ fields: formFieldProps(formFieldsFor(customDefs, "console", templateOverrides(config))) }}
        />
        <FormRulesRunner key={`rules-${template?.id ?? "none"}`} rules={formRules.rules} base={formRules.base} />
        <QuestionFields questions={parseQuestions(template?.questions)} />
        {kind === "INCIDENT" && (await getSetting("solutions")).suggestOnRequestForm ? <SolutionSuggestions inputId="subject" linkBase="/solutions" /> : null}
        <FormMessages />
        <FormFooter>
          <SubmitButton label="Create request" />
          <ButtonLink href="/requests" variant="secondary">
            Cancel
          </ButtonLink>
        </FormFooter>
      </ActionForm>
    </FormScreen>
  );
}
