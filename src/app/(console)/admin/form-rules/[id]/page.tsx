import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CriteriaEditor } from "@/components/criteria-editor";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { FormRuleActionsEditor, type RuleTarget } from "@/components/form-rule-actions-editor";
import { Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseCriteria } from "@/lib/requests/criteria";
import { parseOptions } from "@/lib/requests/custom-fields";
import { TEMPLATE_FIELDS } from "@/lib/requests/form-fields";
import { toFormRule } from "@/lib/requests/form-rules";
import { loadRequestOptions } from "@/lib/requests/options";
import { deleteFormRule, saveFormRule } from "../actions";

export default async function FormRuleEdit({ params }: PageProps<"/admin/form-rules/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const isNew = id === "new";
  const [rule, options, templates, customFields] = await Promise.all([
    isNew ? null : db.formRule.findUnique({ where: { id } }),
    loadRequestOptions(),
    db.requestTemplate.findMany({ where: { isActive: true }, orderBy: [{ kind: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  if (!isNew && !rule) notFound();
  const lookup = options as unknown as Record<string, { value: string; label: string }[]>;
  const targets: RuleTarget[] = [
    ...TEMPLATE_FIELDS.map((f) => ({ key: f.key, label: f.label, choices: f.source ? lookup[f.source] : undefined })),
    ...customFields.map((f) => ({
      key: `cf.${f.key}`,
      label: `${f.label} (additional)`,
      choices:
        f.type === "SELECT"
          ? parseOptions(f.options).map((o) => ({ value: o.key, label: o.label }))
          : f.type === "CHECKBOX"
            ? [{ value: "true", label: "Ticked" }]
            : undefined,
    })),
  ];
  const parsed = rule ? toFormRule(rule) : null;

  return (
    <div>
      <Link href="/admin/form-rules" className="text-sm text-indigo-700 hover:underline">
        ← Form rules
      </Link>
      <PageHeader
        title={isNew ? "New form rule" : rule!.name}
        actions={!isNew ? <ConfirmButton action={deleteFormRule.bind(null, id)} label="Delete" variant="danger" confirm="Delete this form rule?" /> : null}
      />
      <ActionForm action={saveFormRule.bind(null, isNew ? null : id)} className="max-w-4xl space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={rule?.name} maxLength={120} />
            <FieldError name="name" />
          </Field>
          <Field label="Order" name="sortOrder" hint="Lower numbers run first; a later rule wins for the same field.">
            <Input name="sortOrder" type="number" min={0} defaultValue={rule?.sortOrder ?? 0} className="w-28" />
          </Field>
          <Field label="Request kind" name="scope">
            <Select
              name="scope"
              defaultValue={rule?.scope ?? "ALL"}
              options={[
                { value: "ALL", label: "All requests" },
                { value: "INCIDENT", label: "Incidents" },
                { value: "SERVICE_REQUEST", label: "Service requests" },
              ]}
            />
          </Field>
          <Field label="Template" name="templateId">
            <Select name="templateId" placeholder="— Every template —" defaultValue={rule?.templateId ?? ""} options={templates.map((t) => ({ value: t.id, label: t.name }))} />
            <FieldError name="templateId" />
          </Field>
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold">When</h2>
          <CriteriaEditor name="conditions" initial={parseCriteria(rule?.conditions) ?? { match: "all", conditions: [] }} options={options} customFields={await criteriaCustomFields()} />
          <FieldError name="conditions" />
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold">Then</h2>
          <FormRuleActionsEditor name="actions" initial={parsed?.actions ?? []} targets={targets} />
          <FieldError name="actions" />
          <p className="mt-2 text-xs text-slate-500">
            Fill-ins only fill empty fields, so they never overwrite a choice. A hidden field is never mandatory. In the portal, rules show, hide or require the description and
            the additional fields shown to requesters; fill-ins of other fields still happen when the request is saved.
          </p>
        </div>
        <Checkbox name="isActive" label="Active" defaultChecked={rule?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
