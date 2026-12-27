import { moneyFormatter } from "@/lib/money";
import { notFound, redirect } from "next/navigation";
import { ActionForm, FormMessages, SubmitButton } from "@/components/action-form";
import { FormRulesRunner } from "@/components/form-rules-runner";
import { QuestionFields } from "@/components/question-fields";
import { FormFooter, FormScreen } from "@/components/screens";
import { SolutionSuggestions } from "@/components/solution-suggestions";
import { TemplateHelpCard } from "@/components/template-help-card";
import { ButtonLink } from "@/components/ui";
import { RequestFields } from "@/app/(console)/requests/request-fields";
import { placedCustomKeys, requesterEditable, requesterFieldConfig, requesterLayoutOf, requesterShown } from "@/lib/requests/form-layout";
import { loadRequesterOptions, suggestedPriorities } from "@/lib/requests/options";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { editorCandidatesWhere, loadPortalProfile, peopleInScope, visibleTemplates } from "@/lib/portal";
import { parseApprovalConfig, parseQuestions } from "@/lib/requests/catalog";
import { formFieldProps, formFieldsFor, portalFormDefs, templateOverrides } from "@/lib/requests/custom-fields";
import { eventIsOn } from "@/lib/requests/event-on";
import { formRulesForPage } from "@/lib/requests/form-rules-page";
import { parseDefaults, parseFieldConfig } from "@/lib/requests/form-fields";
import { helpCardOf } from "@/lib/requests/template-help";
import { getSetting } from "@/lib/settings";
import { fileRulesText } from "@/lib/upload-limits";
import { submitPortalRequest } from "../../actions";

export default async function PortalNewRequest({ params, searchParams }: PageProps<"/portal/new/[templateId]">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const { templateId } = await params;
  const sp = await searchParams;
  // Reported from one of the requester's own assets (My assets, Report an issue). Anyone
  // else's asset, or an unknown id, is ignored.
  const assetId = typeof sp.asset === "string" ? sp.asset : "";
  const asset = assetId ? await db.asset.findFirst({ where: { id: assetId, userId: user.id, isDeleted: false }, select: { id: true, name: true, tag: true } }) : null;
  // "Select template" reloads with ?template=; the template's own page checks it may be used.
  if (typeof sp.template === "string" && sp.template && sp.template !== templateId) {
    redirect(`/portal/new/${encodeURIComponent(sp.template)}${asset ? `?asset=${encodeURIComponent(asset.id)}` : ""}`);
  }
  const profile = await loadPortalProfile(user.id);
  const visible = await visibleTemplates(profile);
  const template = visible.find((t) => t.id === templateId);
  if (!template) notFound();
  const [portal, solutionSettings, portalDefs] = await Promise.all([
    getSetting("portal"),
    getSetting("solutions"),
    db.customField.findMany({ where: { isActive: true, showInPortal: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  const onBehalfScope = portal.allowOnBehalf ? peopleInScope(profile, portal.onBehalfScope) : null;
  const colleagues = onBehalfScope ? await db.user.findMany({ where: onBehalfScope, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }) : [];
  // The template's Editor field: someone who fills in more details before the request goes ahead.
  const editorScope = template.editorField !== "off" ? editorCandidatesWhere(profile, portal.recipientScope) : null;
  const editors = editorScope ? await db.user.findMany({ where: editorScope, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }) : [];
  const defaults = parseDefaults(template.defaults);
  // The template's requester view: which fields requesters see, where, which only show and (Phase 490) which must be filled in.
  const layout = requesterLayoutOf(template.requesterLayout);
  const config = requesterFieldConfig(parseFieldConfig(template.fieldConfig), layout);
  const customDefs = portalFormDefs(portalDefs, placedCustomKeys(layout));
  const formRules = await formRulesForPage(template.kind, template.id, config, customDefs);
  const needsApproval = parseApprovalConfig(template.approvalConfig).length > 0;
  // Phase 443: a mail is promised only while the rule that sends it is on.
  const mailsDecision = needsApproval && (await eventIsOn("request.approval.decided.requester"));
  const shown = requesterShown(layout);
  const options = await loadRequesterOptions(shown, { editable: requesterEditable(layout), defaults, siteFor: [user.id] });
  // Only the shown fields' defaults go to the browser (the form is a client component).
  const shownDefaults = Object.fromEntries(Object.entries(defaults).filter(([k]) => (shown as readonly string[]).includes(k)));
  // Phase 490: the Site field starts at the requester's own site, unless the template names one or the request may be for a colleague.
  if (!defaults.siteId && !colleagues.length && profile.siteId && options.site.some((s) => s.value === profile.siteId)) shownDefaults.siteId = profile.siteId;
  const priorities = await suggestedPriorities(requesterEditable(layout), config);
  // The Assets field offers the requester's own assets (those in their name).
  const ownAssets = shown.includes("assets")
    ? await db.asset.findMany({ where: { userId: user.id, isDeleted: false }, select: { id: true, tag: true, name: true }, orderBy: { tag: "asc" }, take: 200 })
    : [];

  // The line under the header: what the service is, whether it needs approval and what it costs.
  const hintLines = [
    template.description,
    needsApproval ? `This request needs approval before work starts. ${mailsDecision ? "We will email you when it is decided." : "You can follow it under Requests."}` : null,
    portal.showCosts && template.cost ? `Cost: ${money(template.cost)}${template.costNote ? ` · ${template.costNote}` : ""}` : null,
  ].filter((line): line is string => Boolean(line));
  const helpCard = helpCardOf(template);
  const hint = hintLines.length ? (
    <>
      {hintLines.map((line, i) => (
        <span key={i} className="block">
          {line}
        </span>
      ))}
    </>
  ) : undefined;

  return (
    <FormScreen
      title={template.name}
      back="/portal/catalog"
      template={{ options: visible.map((t) => ({ id: t.id, name: t.name })), current: template.id, keep: asset ? { asset: asset.id } : undefined, hint }}
    >
      {/* Phase 361: the template's help card, above the form; keyed so another template's card starts open. */}
      {helpCard ? <TemplateHelpCard key={`help-${template.id}`} title={helpCard.title} body={helpCard.body} /> : null}
      <ActionForm key={template.id} action={submitPortalRequest.bind(null, template.id)} className="sd-form space-y-6" hideSubmit hideMessages>
        <RequestFields
          options={options}
          values={{ ...shownDefaults, subject: defaults.subject ?? (asset ? `Problem with ${asset.name}` : template.kind === "SERVICE_REQUEST" ? template.name : "") }}
          config={config}
          requester={null}
          showAttachments
          fileHint={fileRulesText(await getSetting("fileRules"))}
          assets={shown.includes("assets") ? ownAssets.map((a) => ({ value: a.id, label: `${a.tag} · ${a.name}` })) : undefined}
          fromAsset={asset ? { id: asset.id, name: asset.name, tag: asset.tag } : undefined}
          requestFor={colleagues.length ? { people: colleagues.map((c) => ({ value: c.id, label: c.name })) } : undefined}
          editor={template.editorField !== "off" ? { people: editors.map((e) => ({ value: e.id, label: e.name })), required: template.editorField === "required" } : undefined}
          layout={layout}
          readOnly={layout.readOnly}
          audience="portal"
          kind={template.kind}
          priorities={priorities}
          afterSubject={
            template.kind === "INCIDENT" && solutionSettings.portalSearch && solutionSettings.suggestOnRequestForm ? (
              <div className="sm:pl-[12.75rem]">
                <SolutionSuggestions inputId="subject" linkBase="/portal/solutions" />
              </div>
            ) : null
          }
          customFields={{ fields: formFieldProps(formFieldsFor(customDefs, "portal", templateOverrides(config))) }}
          questions={<QuestionFields questions={parseQuestions(template.questions)} />}
        />
        <FormRulesRunner rules={formRules.rules} base={formRules.base} />
        <FormMessages />
        <FormFooter>
          <SubmitButton label="Submit request" />
          <ButtonLink href="/portal/catalog" variant="secondary">
            Cancel
          </ButtonLink>
        </FormFooter>
      </ActionForm>
    </FormScreen>
  );
}
