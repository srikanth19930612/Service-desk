import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CriteriaEditor } from "@/components/criteria-editor";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { RuleActionsEditor } from "@/components/rule-actions-editor";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { criteriaForEditor } from "@/lib/requests/criteria";
import { UnreadableConditions } from "@/components/unreadable-conditions";
import { loadRequestOptions } from "@/lib/requests/options";
import { withChosenValues, withListedValues } from "@/lib/requests/criteria-chosen";
import { chosenInRuleActions } from "@/lib/automation/action-chosen";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { ruleActionsForEditor } from "@/lib/requests/rules";
import { deleteRule, saveRule } from "../actions";

export default async function RuleEdit({ params }: PageProps<"/admin/business-rules/[id]">) {
  await requireAdmin("admin.automation");
  const { id } = await params;
  const isNew = id === "new";
  const rule = isNew ? null : await db.businessRule.findUnique({ where: { id } });
  if (!isNew && !rule) notFound();
  // Phase 293: the rule's own site and the values and custom actions its actions name stay listed
  // (marked) once switched off, so a save keeps them instead of widening the rule to all sites.
  const chosen = chosenInRuleActions(rule?.actions);
  const [requestOptions, customActions] = await Promise.all([
    loadRequestOptions(),
    db.customAction.findMany({ where: listedOrChosen({ isActive: true }, chosen.actionIds), orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
  ]);
  const options = await withListedValues(requestOptions, { ...chosen.fields, site: [...(chosen.fields.site ?? []), ...(rule?.siteId ? [rule.siteId] : [])] });
  // Phase 294: the stored actions one by one; those that no longer read are named above the editor.
  const stored = ruleActionsForEditor(rule?.actions);

  return (
    <div>
      <PageHeader back={{ href: "/admin/business-rules", label: "Business rules" }}
        title={isNew ? "New business rule" : rule!.name}
        actions={!isNew ? <ConfirmButton action={deleteRule.bind(null, id)} label="Delete" variant="danger" confirm="Delete this rule?" /> : null}
      />
      <ActionForm action={saveRule.bind(null, isNew ? null : id)} className="max-w-4xl space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={rule?.name} required />
            <FieldError name="name" />
          </Field>
          <Field label="Order" name="sortOrder" hint="Lower numbers run first.">
            <Input name="sortOrder" type="number" min={0} defaultValue={rule?.sortOrder ?? 0} className="w-28" />
          </Field>
          <Field label="Description" name="description">
            <Textarea name="description" rows={2} defaultValue={rule?.description ?? undefined} />
          </Field>
          <div className="grid gap-4">
            <Field label="Request kind" name="kind">
              <Select
                name="kind"
                options={[
                  { value: "INCIDENT", label: "Incidents" },
                  { value: "SERVICE_REQUEST", label: "Service requests" },
                ]}
                placeholder="— All requests —"
                defaultValue={rule?.kind ?? ""}
              />
            </Field>
            <Field label="Site" name="siteId">
              <Select name="siteId" options={options.site} placeholder="— All sites —" defaultValue={rule?.siteId ?? ""} />
            </Field>
          </div>
        </div>
        <div className="flex flex-wrap gap-6">
          <Checkbox name="onCreate" label="Run when a request is created" defaultChecked={rule?.onCreate ?? true} />
          <Checkbox name="onUpdate" label="Run when a request is edited" defaultChecked={rule?.onUpdate} />
          <Checkbox name="onDelete" label="Run when a request is deleted (emails, custom actions and abort only)" defaultChecked={rule?.onDelete} />
        </div>
        <FieldError name="onCreate" />
        <Field label="Run" name="executeDuring">
          <Select
            name="executeDuring"
            options={[
              { value: "ANY", label: "At any time" },
              { value: "WITHIN_HOURS", label: "Only within operational hours" },
              { value: "OUTSIDE_HOURS", label: "Only outside operational hours" },
            ]}
            defaultValue={rule?.executeDuring ?? "ANY"}
            className="max-w-xs"
          />
        </Field>

        <div>
          <h2 className="mb-2 font-medium">When the request matches</h2>
          <UnreadableConditions items={criteriaForEditor(rule?.criteria).unreadable} />
          <CriteriaEditor name="criteria" initial={criteriaForEditor(rule?.criteria).criteria} options={await withChosenValues(options, criteriaForEditor(rule?.criteria).criteria)} customFields={await criteriaCustomFields()} />
          <FieldError name="criteria" />
        </div>
        <div>
          <h2 className="mb-2 font-medium">Do this</h2>
          <UnreadableConditions items={stored.unreadable} noun="action" />
          <RuleActionsEditor name="actions" initial={stored.actions} options={{ ...options, customAction: customActions.map((c) => ({ value: c.id, label: choiceLabel(c.name, c.isActive) })) }} />
          <FieldError name="actions" />
        </div>
        <div className="space-y-2">
          <Checkbox name="overrideExisting" label="Overwrite values that are already filled in" defaultChecked={rule?.overrideExisting} />
          <Checkbox name="cascade" label="Keep running later rules after this one matches" defaultChecked={rule?.cascade} />
          <Checkbox name="isActive" label="Active" defaultChecked={rule?.isActive ?? true} />
        </div>
      </ActionForm>
    </div>
  );
}
