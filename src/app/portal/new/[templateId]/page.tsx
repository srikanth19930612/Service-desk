import { moneyFormatter } from "@/lib/money";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FieldError } from "@/components/action-form";
import { CustomFieldInputs } from "@/components/custom-field-inputs";
import { FormRulesRunner, RequiredMark } from "@/components/form-rules-runner";
import { QuestionFields } from "@/components/question-fields";
import { SolutionSuggestions } from "@/components/solution-suggestions";
import { Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadPortalProfile, peopleInScope, visibleTemplates } from "@/lib/portal";
import { parseApprovalConfig, parseQuestions } from "@/lib/requests/catalog";
import { formFieldsFor, templateOverrides } from "@/lib/requests/custom-fields";
import { formRulesForPage } from "@/lib/requests/form-rules-page";
import { parseDefaults, parseFieldConfig } from "@/lib/requests/form-fields";
import { getSetting } from "@/lib/settings";
import { submitPortalRequest } from "../../actions";

export default async function PortalNewRequest({ params }: PageProps<"/portal/new/[templateId]">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const { templateId } = await params;
  const profile = await loadPortalProfile(user.id);
  const template = (await visibleTemplates(profile)).find((t) => t.id === templateId);
  if (!template) notFound();
  const [portal, solutionSettings, customDefs] = await Promise.all([
    getSetting("portal"),
    getSetting("solutions"),
    db.customField.findMany({ where: { isActive: true, showInPortal: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  const solutionsInPortal = solutionSettings.portalSearch;
  const onBehalfScope = portal.allowOnBehalf ? peopleInScope(profile, portal.onBehalfScope) : null;
  const colleagues = onBehalfScope ? await db.user.findMany({ where: onBehalfScope, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }) : [];
  const defaults = parseDefaults(template.defaults);
  const config = parseFieldConfig(template.fieldConfig);
  const formRules = await formRulesForPage(template.kind, template.id, config, customDefs);
  const needsApproval = parseApprovalConfig(template.approvalConfig).length > 0;

  return (
    <div className="max-w-3xl">
      <Link href="/portal/catalog" className="text-sm text-indigo-700 hover:underline">
        ← Catalog
      </Link>
      <PageHeader title={template.name} description={template.description ?? undefined} />
      {needsApproval ? <p className="mb-4 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-800">This request needs approval before work starts. We will email you when it is approved.</p> : null}
      {portal.showCosts && template.cost ? (
        <p className="mb-4 text-sm text-slate-600">
          Cost: {money(template.cost)}
          {template.costNote ? ` · ${template.costNote}` : ""}
        </p>
      ) : null}
      <ActionForm action={submitPortalRequest.bind(null, template.id)} submitLabel="Submit request" className="space-y-5">
        {colleagues.length ? (
          <Field label="Request for" name="onBehalfOf">
            <Select name="onBehalfOf" options={[{ value: "", label: "Myself" }, ...colleagues.map((c) => ({ value: c.id, label: c.name }))]} defaultValue="" />
            <FieldError name="onBehalfOf" />
          </Field>
        ) : null}
        <Field label="Subject *" name="subject" hint="A short summary, e.g. “Laptop will not charge”.">
          <Input name="subject" defaultValue={defaults.subject ?? (template.kind === "SERVICE_REQUEST" ? template.name : "")} maxLength={250} required />
          <FieldError name="subject" />
        </Field>
        {template.kind === "INCIDENT" && solutionsInPortal && (await getSetting("solutions")).suggestOnRequestForm ? <SolutionSuggestions inputId="subject" linkBase="/portal/solutions" /> : null}
        <div data-rule-field="description">
          <Field
            label={
              <>
                Description
                <RequiredMark required={false} />
              </>
            }
            name="description"
            hint="What happened, what you expected, and anything you already tried."
          >
            <Textarea name="description" rows={6} defaultValue={defaults.description ?? ""} />
            <FieldError name="description" />
          </Field>
        </div>
        <CustomFieldInputs fields={formFieldsFor(customDefs, "portal", templateOverrides(config))} />
        <FormRulesRunner rules={formRules.rules} base={formRules.base} />
        <QuestionFields questions={parseQuestions(template.questions)} />
        <Field label="Attachments" name="files" hint="Screenshots or documents. Up to 10 files, 10 MB each.">
          <input id="files" name="files" type="file" multiple className="mt-1 block text-sm" />
          <FieldError name="files" />
        </Field>
      </ActionForm>
    </div>
  );
}
