import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CriteriaEditor } from "@/components/criteria-editor";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { FormRuleActionsEditor, type RuleTarget } from "@/components/form-rule-actions-editor";
import { Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { criteriaForEditor } from "@/lib/requests/criteria";
import { UnreadableConditions } from "@/components/unreadable-conditions";
import { parseOptions } from "@/lib/requests/custom-fields";
import { TEMPLATE_FIELDS } from "@/lib/requests/form-fields";
import { formRuleActionsForEditor } from "@/lib/requests/form-rules";
import { withParentNames } from "@/lib/requests/category-choices";
import { loadRequestOptions } from "@/lib/requests/options";
import { withChosenValues } from "@/lib/requests/criteria-chosen";
import { deleteFormRule, saveFormRule } from "../actions";
import type { FormRuleModule } from "@/generated/prisma/client";
import { MODULE_CRITERIA_FIELDS, MODULE_LABEL, MODULE_RULE_FIELDS, type ModuleKey } from "@/lib/form-rule-modules";
import { loadChangeOptions } from "@/lib/changes/options";
import { loadProblemOptions } from "@/lib/problems/options";
import { loadReleaseOptions } from "@/lib/releases/options";

export default async function FormRuleEdit({ params, searchParams }: PageProps<"/admin/form-rules/[id]">) {
  await requireAdmin("admin.templates");
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  const [rule, options, templates, customFields] = await Promise.all([
    isNew ? null : db.formRule.findUnique({ where: { id } }),
    loadRequestOptions(),
    db.requestTemplate.findMany({ where: { isActive: true }, orderBy: [{ kind: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
  ]);
  if (!isNew && !rule) notFound();
  const mod: FormRuleModule = rule?.module ?? (["PROBLEM", "CHANGE", "RELEASE"] as const).find((m) => m === sp.module) ?? "REQUEST";
  if (mod !== "REQUEST") return <ModuleRuleEdit id={id} rule={rule} module={mod} options={options} />;
  // Phase 490: these lists stand alone, so a name used under several parents says which one it is.
  const lookup = { ...options, subCategory: withParentNames(options, "subCategory"), item: withParentNames(options, "item") } as unknown as Record<string, { value: string; label: string }[]>;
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
  // Phase 294: the stored actions one by one, whatever the conditions (toFormRule gives none when they do not read).
  const stored = formRuleActionsForEditor(rule?.actions);

  return (
    <div>
      <PageHeader back={{ href: "/admin/form-rules", label: "Form rules" }}
        title={isNew ? "New form rule" : rule!.name}
        actions={!isNew ? <ConfirmButton action={deleteFormRule.bind(null, id)} label="Delete" variant="danger" confirm="Delete this form rule?" /> : null}
      />
      <ActionForm action={saveFormRule.bind(null, isNew ? null : id)} className="max-w-4xl space-y-6">
        <input type="hidden" name="module" value="REQUEST" />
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
          <UnreadableConditions items={criteriaForEditor(rule?.conditions).unreadable} />
          <CriteriaEditor name="conditions" initial={criteriaForEditor(rule?.conditions).criteria} options={await withChosenValues(options, criteriaForEditor(rule?.conditions).criteria)} customFields={await criteriaCustomFields()} />
          <FieldError name="conditions" />
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold">Then</h2>
          <UnreadableConditions items={stored.unreadable} noun="action" effect="and they are left out when the rule runs" />
          <FormRuleActionsEditor name="actions" initial={stored.actions} targets={targets} startEmpty={!isNew} />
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

type RuleRow = Awaited<ReturnType<typeof db.formRule.findUnique>>;

/** The editor for problem, change and release form rules. */
async function ModuleRuleEdit({ id, rule, module: mod, options }: { id: string; rule: RuleRow; module: ModuleKey; options: Awaited<ReturnType<typeof loadRequestOptions>> }) {
  const isNew = id === "new";
  const [templates, recordFields, moduleOptions] = await Promise.all([
    mod === "PROBLEM"
      ? db.problemTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })
      : mod === "CHANGE"
        ? db.changeTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } })
        : db.releaseTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.recordField.findMany({ where: { module: mod, isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    mod === "PROBLEM" ? loadProblemOptions() : mod === "CHANGE" ? loadChangeOptions() : loadReleaseOptions(),
  ]);
  const lookup = moduleOptions as unknown as Record<string, { value: string; label: string }[]>;
  const targets: RuleTarget[] = [
    ...MODULE_RULE_FIELDS[mod].map((f) => ({ key: f.key, label: f.label, choices: f.source ? lookup[f.source] : undefined })),
    ...recordFields.map((f) => ({
      key: `cf.${f.key}`,
      label: `${f.label} (additional)`,
      choices: f.type === "SELECT" ? parseOptions(f.options).map((o) => ({ value: o.key, label: o.label })) : f.type === "CHECKBOX" ? [{ value: "true", label: "Ticked" }] : undefined,
    })),
  ];
  // Phase 294: the stored actions one by one, whatever the conditions (toFormRule gives none when they do not read).
  const stored = formRuleActionsForEditor(rule?.actions);
  return (
    <div>
      <PageHeader
        back={{ href: `/admin/form-rules?module=${mod}`, label: "Form rules" }}
        title={isNew ? `New ${MODULE_LABEL[mod].toLowerCase()} form rule` : rule!.name}
        actions={!isNew ? <ConfirmButton action={deleteFormRule.bind(null, id)} label="Delete" variant="danger" confirm="Delete this form rule?" /> : null}
      />
      <ActionForm action={saveFormRule.bind(null, isNew ? null : id)} className="max-w-4xl space-y-6">
        <input type="hidden" name="module" value={mod} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={rule?.name} maxLength={120} />
            <FieldError name="name" />
          </Field>
          <Field label="Order" name="sortOrder" hint="Lower numbers run first; a later rule wins for the same field.">
            <Input name="sortOrder" type="number" min={0} defaultValue={rule?.sortOrder ?? 0} className="w-28" />
          </Field>
          <Field label="Template" name="moduleTemplateId">
            <Select name="moduleTemplateId" placeholder="— Every template —" defaultValue={rule?.moduleTemplateId ?? ""} options={templates.map((t) => ({ value: t.id, label: t.name }))} />
            <FieldError name="moduleTemplateId" />
          </Field>
          <fieldset className="field">
            <legend className="field-label text-[0.8125rem] font-semibold text-sd-text">Execute on</legend>
            <div className="flex gap-4 text-[0.8667rem]">
              <Checkbox name="onCreate" label="New form" defaultChecked={rule?.onCreate ?? true} />
              <Checkbox name="onEdit" label="Edit form" defaultChecked={rule?.onEdit ?? true} />
            </div>
            <FieldError name="onCreate" />
          </fieldset>
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold">When</h2>
          <UnreadableConditions items={criteriaForEditor(rule?.conditions).unreadable} />
          <CriteriaEditor name="conditions" initial={criteriaForEditor(rule?.conditions).criteria} options={await withChosenValues(options, criteriaForEditor(rule?.conditions).criteria)} fields={MODULE_CRITERIA_FIELDS[mod]} />
          <FieldError name="conditions" />
        </div>
        <div>
          <h2 className="mb-2 text-sm font-semibold">Then</h2>
          <UnreadableConditions items={stored.unreadable} noun="action" effect="and they are left out when the rule runs" />
          <FormRuleActionsEditor name="actions" initial={stored.actions} targets={targets} startEmpty={!isNew} />
          <FieldError name="actions" />
          <p className="mt-2 text-xs text-slate-500">Fill-ins only fill empty fields. A hidden field is never mandatory.</p>
        </div>
        <Checkbox name="isActive" label="Active" defaultChecked={rule?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
