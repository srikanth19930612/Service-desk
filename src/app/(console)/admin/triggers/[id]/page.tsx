import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CriteriaEditor } from "@/components/criteria-editor";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { ACTION_KINDS, type ActionKind } from "@/lib/automation/actions";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { criteriaForEditor } from "@/lib/requests/criteria";
import { UnreadableConditions } from "@/components/unreadable-conditions";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { loadRequestOptions } from "@/lib/requests/options";
import { withChosenValues, withListedValues } from "@/lib/requests/criteria-chosen";
import { deleteTrigger, saveTrigger } from "../actions";

export default async function TriggerEdit({ params }: PageProps<"/admin/triggers/[id]">) {
  await requireAdmin("admin.automation");
  const { id } = await params;
  const isNew = id === "new";
  const [trigger, requestOptions] = await Promise.all([isNew ? null : db.trigger.findUnique({ where: { id } }), loadRequestOptions()]);
  // Phase 293: the trigger's own site stays listed (marked) once switched off, so a save keeps it.
  const options = await withListedValues(requestOptions, { site: trigger?.siteId ? [trigger.siteId] : [] });
  if (!isNew && !trigger) notFound();
  // Phase 284: the active actions, and those the trigger already runs (marked when switched off).
  const actions = await db.customAction.findMany({ where: listedOrChosen({ isActive: true }, trigger?.actionIds ?? []), orderBy: [{ kind: "asc" }, { name: "asc" }] });
  const chosen = new Set(trigger?.actionIds ?? []);

  return (
    <div>
      <PageHeader back={{ href: "/admin/triggers", label: "Triggers" }}
        title={isNew ? "New trigger" : trigger!.name}
        actions={!isNew ? <ConfirmButton action={deleteTrigger.bind(null, id)} label="Delete" variant="danger" confirm="Delete this trigger?" /> : null}
      />
      <ActionForm action={saveTrigger.bind(null, isNew ? null : id)} className="max-w-4xl space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={trigger?.name} required />
            <FieldError name="name" />
          </Field>
          <Field label="Order" name="sortOrder" hint="Lower numbers run first.">
            <Input name="sortOrder" type="number" min={0} defaultValue={trigger?.sortOrder ?? 0} className="w-28" />
          </Field>
          <Field label="Description" name="description">
            <Textarea name="description" rows={2} defaultValue={trigger?.description ?? undefined} />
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
                defaultValue={trigger?.kind ?? ""}
              />
            </Field>
            <Field label="Site" name="siteId">
              <Select name="siteId" options={options.site} placeholder="— All sites —" defaultValue={trigger?.siteId ?? ""} />
            </Field>
          </div>
        </div>
        <div className="flex flex-wrap gap-6">
          <Checkbox name="onCreate" label="When a request is created" defaultChecked={trigger?.onCreate ?? true} />
          <Checkbox name="onUpdate" label="When a request is edited" defaultChecked={trigger?.onUpdate} />
          <Checkbox name="onDelete" label="When a request is moved to the trash" defaultChecked={trigger?.onDelete} />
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
            defaultValue={trigger?.executeDuring ?? "ANY"}
            className="max-w-xs"
          />
        </Field>
        <div>
          <h2 className="mb-2 font-medium">When the request matches</h2>
          <p className="mb-2 text-sm text-slate-500">No conditions: every request.</p>
          <UnreadableConditions items={criteriaForEditor(trigger?.criteria).unreadable} />
          <CriteriaEditor name="criteria" initial={criteriaForEditor(trigger?.criteria).criteria} options={await withChosenValues(options, criteriaForEditor(trigger?.criteria).criteria)} customFields={await criteriaCustomFields()} />
          <FieldError name="criteria" />
        </div>
        <div>
          <h2 className="mb-2 font-medium">Run these actions</h2>
          {actions.length === 0 ? (
            <p className="text-sm text-slate-500">
              No custom actions yet.{" "}
              <Link href="/admin/custom-actions" className="text-indigo-700 hover:underline">
                Create one first.
              </Link>
            </p>
          ) : (
            <div className="grid gap-1 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-2">
              {actions.map((a) => (
                <label key={a.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="actionIds" value={a.id} defaultChecked={chosen.has(a.id)} />
                  {choiceLabel(a.name, a.isActive)} <span className="text-xs text-slate-500">{ACTION_KINDS[a.kind as ActionKind] ?? a.kind}</span>
                </label>
              ))}
            </div>
          )}
          <FieldError name="actionIds" />
        </div>
        <Checkbox name="isActive" label="Active" defaultChecked={trigger?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
